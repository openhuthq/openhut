import type { Selectable } from 'kysely'
import { coderName, runOf, type CoderRun, type CoderState } from '@openhut/common/threads/coder.ts'
import { sleep } from '../../server/agents/sleep.ts'
import { agentd } from '../../server/platform/agentd.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { inbox } from '../inbox/inbox.ts'

const DIR = '$HOME/.openhut/coder'
const TICK_MS = 3000
const RESTARTS = 3
const LOST_MS = 30 * 60_000
const READ_BYTES = 4 << 20
const ROOM = 50_000
const GO_ON = 'Your session was cut off, most likely because the computer restarted. Check where things stand, then carry on with the task and finish it.'

type Coder = CoderRun['coder']
type Row = Selectable<Database['coder_run']>
export type Launch = (x: { brief: string; session?: string }) => string

const launchers = new Map<Coder, Launch>()
export const addLauncher = ({ coder, launch }: { coder: Coder; launch: Launch }): void => { launchers.set(coder, launch) }

const quoted = (value: string): string => `'${value.replaceAll('\'', '\'\\\'\'')}'`

const READER = `const fs=require("fs");const [file,pidFile,from]=process.argv.slice(1);let alive=false;try{process.kill(Number(fs.readFileSync(pidFile,"utf8")),0);alive=true}catch{}
let size=0;try{size=fs.statSync(file).size}catch{}const start=Number(from);const buf=Buffer.alloc(Math.max(0,Math.min(size-start,${READ_BYTES})));
if(buf.length){const fd=fs.openSync(file,"r");fs.readSync(fd,buf,0,buf.length,start);fs.closeSync(fd)}
let at=0,room=${ROOM};const out=[];for(;;){const end=buf.indexOf(10,at);if(end<0)break;const line=buf.subarray(at,end);
const skip=line[0]!==123||line.length>${ROOM}||line.subarray(0,40).toString().includes("\\"type\\":\\"user\\"");if(!skip){if(line.length>room)break;out.push(line.toString());room-=line.length+1}at=end+1}
if(at===0&&buf.length===${READ_BYTES})at=buf.length;console.log(JSON.stringify({alive,size,next:start+at}));if(out.length)console.log(out.join("\\n"))`

const runOfRow = (row: Row): CoderRun => {
  const ms = (row.finished_at ? new Date(row.finished_at).getTime() : Date.now()) - new Date(row.started_at).getTime()
  return { id: row.id, title: row.title, ms, ...JSON.parse(row.state) as CoderState }
}

function launch({ row, brief, session, append }: { row: Pick<Row, 'agent_id' | 'id' | 'coder' | 'repo'>; brief: string; session?: string; append: boolean }) {
  const command = launchers.get(row.coder as Coder)
  if (!command) throw new Error(`No way to start ${row.coder} is known.`)
  const file = `${DIR}/${row.id}${append ? '.more' : ''}.md`
  const line = command({ brief: `"$(cat ${file})"`, session })
  return agentd.exec({ id: row.agent_id, timeoutMs: 30_000, command: `mkdir -p ${DIR} && printf %s ${Buffer.from(brief).toString('base64')} | base64 -d > ${file} && cd ${quoted(row.repo)} && (nohup sh -c ${quoted(line)} ${append ? '>>' : '>'} ${DIR}/${row.id}.jsonl 2>&1 < /dev/null & echo $! > ${DIR}/${row.id}.pid)` })
}

export async function startRun({ agentId, threadId, coder, launch: command, brief, repo, title, resume }: { agentId: string; threadId: string; coder: Coder; launch: Launch; brief: string; repo: string; title: string; resume?: string }): Promise<string> {
  addLauncher({ coder, launch: command })
  const earlier = resume ? await db.selectFrom('coder_run').select('state').where('id', '=', resume).where('agent_id', '=', agentId).executeTakeFirst() : undefined
  const session = earlier && (JSON.parse(earlier.state) as CoderState).session
  if (resume && !session) return `Run ${resume} has no session to continue. Start a new run.`
  const id = `cr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const state = runOf({ coder, log: '' })
  const messageId = await threadService.card({ threadId, agentId, part: { type: 'data-coder', id, data: { id, title, ms: 0, ...state } } })
  await db.insertInto('coder_run').values({ id, agent_id: agentId, thread_id: threadId, message_id: messageId, coder, title, repo, state: JSON.stringify(state) }).execute()
  const row = await db.selectFrom('coder_run').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
  const started = await sleep.awake(agentId).then(() => launch({ row, brief, session, append: false })).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  if (started.code !== 0) {
    const said = started.output.trim().slice(-500) || 'its computer gave no answer'
    await end({ row, state: { ...state, status: 'failed', text: `Didn't start: ${said}` }, wake: false })
    return `${coderName(coder)} didn't start: ${said}`
  }
  return `${coderName(coder)} is working on "${title}" as run ${id}, in the background with no time limit. The chat shows its card as it goes, and you'll get a message here when it finishes. Don't wait for it, poll it or run ${coder === 'claude' ? 'claude' : 'codex'} yourself: tell the person it's started, then carry on with anything else or end your turn.`
}

export async function statusOf({ agentId, id }: { agentId: string; id: string }): Promise<string> {
  const row = await db.selectFrom('coder_run').selectAll().where('id', '=', id).where('agent_id', '=', agentId).executeTakeFirst()
  if (!row) return `There's no run ${id}.`
  return `${summary(runOfRow(row))}${row.status === 'working' ? '\nStill working. You get a message here when it finishes.' : ''}`
}

async function follow(row: Row): Promise<void> {
  await sleep.awake(row.agent_id)
  const ran = await agentd.exec({ id: row.agent_id, timeoutMs: 30_000, command: `node -e ${quoted(READER)} ${DIR}/${row.id}.jsonl ${DIR}/${row.id}.pid ${row.read_to}` }).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  const [head = '', ...lines] = ran.output.split('\n')
  const read = ran.code === 0 && head.startsWith('{') ? JSON.parse(head) as { alive: boolean; size: number; next: number } : undefined
  if (!read) {
    if (Date.now() - new Date(row.answered_at).getTime() > LOST_MS) await end({ row, state: { ...JSON.parse(row.state) as CoderState, status: 'failed', text: 'Its computer stopped answering for 30 minutes.' } })
    return
  }
  let state = runOf({ coder: row.coder as Coder, log: lines.join('\n'), from: JSON.parse(row.state) as CoderState })
  let restarts = row.restarts
  if (state.status === 'working' && !read.alive && read.next >= read.size) {
    const again = restarts < RESTARTS && state.session ? await launch({ row, brief: GO_ON, session: state.session, append: true }).catch(() => undefined) : undefined
    if (again?.code === 0) restarts++
    else state = { ...state, status: 'failed', text: state.text || 'It stopped before it finished.' }
  }
  const changed = JSON.stringify(state) !== row.state
  await db.updateTable('coder_run').set({ read_to: read.next, state: JSON.stringify(state), restarts, answered_at: new Date() }).where('id', '=', row.id).execute()
  const next = { ...row, state: JSON.stringify(state), restarts }
  if (state.status !== 'working') return end({ row: next, state })
  if (changed || minuteOf({ row, at: new Date(row.answered_at) }) !== minuteOf({ row, at: new Date() })) await show(next).catch(() => undefined)
}

const minuteOf = ({ row, at }: { row: Pick<Row, 'started_at'>; at: Date }): number => Math.floor((at.getTime() - new Date(row.started_at).getTime()) / 60_000)

function show(row: Row): Promise<string> {
  const run = runOfRow(row)
  return threadService.card({ threadId: row.thread_id, agentId: row.agent_id, id: row.message_id, part: { type: 'data-coder', id: row.id, data: run } })
}

async function end({ row, state, wake = true }: { row: Row; state: CoderState; wake?: boolean }): Promise<void> {
  const finished = new Date()
  await db.updateTable('coder_run').set({ status: state.status, state: JSON.stringify(state), finished_at: finished }).where('id', '=', row.id).execute()
  const run = runOfRow({ ...row, state: JSON.stringify(state), finished_at: finished })
  await show({ ...row, state: JSON.stringify(state), finished_at: finished }).catch(() => undefined)
  if (!wake) return
  const text = `${summary(run)}\nRead the diff before you call it done, then tell the person the result here. If it made a page, publish it so it shows in the chat.`
  await inbox.receive({ agentId: row.agent_id, where: row.thread_id, said: [{ ref: `coder:${row.id}`, at: finished, author: coderName(run.coder), text, meta: { wake: true, silent: true } }] })
}

function summary(run: CoderRun): string {
  const files = run.files.map((file) => `${file.path} +${file.added} -${file.removed}`).join(', ')
  return [`${coderName(run.coder)} run ${run.id} ("${run.title}"): ${run.status}.`, run.text && `It said: ${run.text}`, files && `Files: ${files}.`, run.session && run.status !== 'working' && `Follow up with resume: "${run.id}".`].filter(Boolean).join('\n')
}

let following = false
let started = false
export const coderRuns = {
  async round(): Promise<void> {
    const rows = await db.selectFrom('coder_run').selectAll().where('status', '=', 'working').execute()
    for (const row of rows) await follow(row).catch((err: unknown) => log.warn({ event: 'coder.follow_failed', agent: row.agent_id, run: row.id, error: messageOf(err) }))
  },

  start(): void {
    if (started) return
    started = true
    setInterval(() => {
      if (following) return
      following = true
      void orgScope.each(() => coderRuns.round()).catch((err: unknown) => log.warn({ event: 'coder.round_failed', error: messageOf(err) })).finally(() => { following = false })
    }, TICK_MS).unref()
  },
}
