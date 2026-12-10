import { randomUUID } from 'node:crypto'
import type { Selectable } from 'kysely'
import type { ArtifactCard } from '@openhut/common/artifacts.ts'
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
const RESTARTS = 1
const SETTLE_MS = 10 * 60_000
const LOST_MS = 30 * 60_000
const READ_BYTES = 4 << 20
const ROOM = 50_000
export const GO_ON = 'Your session was cut off, most likely because the computer restarted. Check where things stand, then carry on with the task and finish it.'

type Coder = CoderRun['coder']
type Row = Selectable<Database['coder_run']>
type State = CoderState & { made?: ArtifactCard[] }
export type Cli = { id: Coder; install: string; line: (x: { args: string[]; session: string; resume: boolean }) => string }

const clis = new Map<Coder, Cli>()
export const addCli = (cli: Cli): void => { clis.set(cli.id, cli) }

export function askOf(name: string): string {
  return `use_${name.toLowerCase().replace(/\W+/g, '_')}`
}

export const quoted = (value: string): string => `'${value.replaceAll('\'', '\'\\\'\'')}'`

const READER = `const fs=require("fs");const [file,pidFile,from]=process.argv.slice(1);let alive=false;try{process.kill(Number(fs.readFileSync(pidFile,"utf8")),0);alive=true}catch{}
let size=0;try{size=fs.statSync(file).size}catch{}const start=Number(from);const buf=Buffer.alloc(Math.max(0,Math.min(size-start,${READ_BYTES})));
if(buf.length){const fd=fs.openSync(file,"r");fs.readSync(fd,buf,0,buf.length,start);fs.closeSync(fd)}
let at=0,room=${ROOM};const out=[];for(;;){const end=buf.indexOf(10,at);if(end<0)break;const line=buf.subarray(at,end);
const skip=line[0]!==123||line.length>${ROOM}||line.subarray(0,40).toString().includes("\\"type\\":\\"user\\"");if(!skip){if(line.length>room)break;out.push(line.toString());room-=line.length+1}at=end+1}
if(at===0&&buf.length===${READ_BYTES})at=buf.length;console.log(JSON.stringify({alive,size,next:start+at}));if(out.length)console.log(out.join("\\n"))`

const stateOf = (row: Pick<Row, 'state'>): State => JSON.parse(row.state) as State

const runOfRow = (row: Row): CoderRun => {
  const working = row.status === 'working'
  const ms = (!working && row.finished_at ? new Date(row.finished_at).getTime() : Date.now()) - new Date(row.started_at).getTime()
  return { id: row.id, title: row.title, ms, ...stateOf(row), ...working && { status: 'working' } }
}

export const folder = (cwd: string): string => cwd === '~' || cwd.startsWith('~/') ? `"$HOME"${quoted(cwd.slice(1))}` : quoted(cwd)

const titleOf = (args: string[]): string => {
  const prompt = args.filter((arg) => !arg.startsWith('-') && arg !== 'exec').at(-1) ?? ''
  const line = prompt.trim().split('\n')[0] ?? ''
  return line.length > 80 ? `${line.slice(0, 77)}…` : line || 'Working'
}

function launch({ row, args, resume, append = false, env = '' }: { row: Pick<Row, 'agent_id' | 'id' | 'coder' | 'repo' | 'state'>; args: string[]; resume: boolean; append?: boolean; env?: string }) {
  const cli = clis.get(row.coder as Coder)
  if (!cli) throw new Error(`OpenHut doesn't know how to start ${row.coder}.`)
  const session = row.coder === 'claude' ? row.id : stateOf(row).session ?? ''
  const rest = args[0] === row.coder ? args.slice(1) : args
  const line = `export PATH="$HOME/.local/bin:$PATH"; ${cli.install}; ${env}${cli.line({ args: rest, session, resume })}`
  const start = `command -v setsid >/dev/null && S=setsid; nohup $S sh -c ${quoted(line)} ${append ? '>>' : '>'} ${DIR}/${row.id}.jsonl 2>&1 < /dev/null & echo $! > ${DIR}/${row.id}.pid`
  return agentd.exec({ id: row.agent_id, timeoutMs: 30_000, command: `mkdir -p ${DIR} && cd ${folder(row.repo)} && (${start})` })
}

async function started({ row, ran }: { row: Row; ran: { code: number; output: string } }): Promise<string | undefined> {
  if (ran.code === 0) return undefined
  const said = ran.output.trim().slice(-500) || 'its computer gave no answer'
  await end({ row, state: { ...stateOf(row), status: 'failed', text: `Didn't start: ${said}` }, wake: false })
  return `${coderName(row.coder as Coder)} didn't start: ${said}`
}

export async function startRun({ agentId, threadId, coder, args, cwd }: { agentId: string; threadId: string; coder: Coder; args: string[]; cwd: string }): Promise<string> {
  const id = coder === 'claude' ? randomUUID() : `dl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const title = titleOf(args)
  const state = runOf({ coder, log: '' })
  const messageId = await threadService.card({ threadId, agentId, part: { type: 'data-coder', id, data: { id, title, ms: 0, ...state } } })
  await db.insertInto('coder_run').values({ id, agent_id: agentId, thread_id: threadId, message_id: messageId, coder, title, repo: cwd, state: JSON.stringify(state) }).execute()
  const row = await db.selectFrom('coder_run').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
  const ran = await sleep.awake(agentId).then(() => launch({ row, args, resume: false })).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  return await started({ row, ran }) ?? `${coderName(coder)} is working as run ${id}. Its card is in the chat and updates by itself, and you'll get a message here when it finishes. Don't wait, sleep or poll: tell the person it's started and end your turn.`
}

export async function continueRun({ row, args, threadId, env }: { row: Row; args: string[]; threadId?: string; env?: string }): Promise<string> {
  if (row.status === 'working') return `Run ${row.id} is still working. Stop it first or wait for its message.`
  await kill(row)
  const state = stateOf(row)
  if (row.coder === 'codex' && !state.session) return `Run ${row.id} has no session to continue. Start a new one.`
  const where = threadId ?? row.thread_id
  const fresh: State = { ...runOf({ coder: row.coder as Coder, log: '', from: { ...state, status: 'working', text: '' } }), made: state.made }
  const ran = await sleep.awake(row.agent_id).then(() => launch({ row, args, resume: true, env })).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  const messageId = await threadService.card({ threadId: where, agentId: row.agent_id, part: { type: 'data-coder', id: row.id, data: { id: row.id, title: row.title, ms: 0, ...fresh } } })
  if (messageId !== row.message_id) await threadService.dropCard({ threadId: row.thread_id, id: row.message_id }).catch(() => undefined)
  await db.updateTable('coder_run').set({ status: 'working', state: JSON.stringify(fresh), thread_id: where, message_id: messageId, restarts: 0, read_to: 0, finished_at: null, answered_at: new Date() }).where('id', '=', row.id).execute()
  const next = await db.selectFrom('coder_run').selectAll().where('id', '=', row.id).executeTakeFirstOrThrow()
  return await started({ row: next, ran }) ?? `${coderName(row.coder as Coder)} carries on in run ${row.id}, on the same card. You'll get a message here when it finishes.`
}

export async function stopRun({ row }: { row: Row }): Promise<string> {
  if (row.status !== 'working') return `Run ${row.id} isn't running.`
  await db.updateTable('coder_run').set({ status: 'paused' }).where('id', '=', row.id).execute()
  await kill(row)
  await end({ row: { ...row, status: 'paused' }, state: { ...stateOf(row), status: 'paused', text: 'Stopped.' }, wake: false })
  return `Stopped run ${row.id}. Its session is kept: pass id ${row.id} with new args to carry on.`
}

const kill = (row: Row) => agentd.exec({ id: row.agent_id, timeoutMs: 30_000, command: `p=$(cat ${DIR}/${row.id}.pid 2>/dev/null) && { kill -TERM -- -$p 2>/dev/null || kill -TERM $p 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 $p 2>/dev/null || break; sleep 0.3; done; kill -KILL -- -$p 2>/dev/null || kill -KILL $p 2>/dev/null; }; true` }).catch(() => undefined)

export const runRow = ({ agentId, id }: { agentId?: string; id: string }) => {
  const query = db.selectFrom('coder_run').selectAll().where('id', '=', id)
  return (agentId ? query.where('agent_id', '=', agentId) : query).executeTakeFirst()
}

export async function statusOf({ row }: { row: Row }): Promise<string> {
  return `${summary(runOfRow(row))}${row.status === 'working' ? '\nStill working. You get a message here when it finishes.' : ''}`
}

export async function addMade({ agentId, id, card }: { agentId: string; id: string; card: ArtifactCard }): Promise<boolean> {
  const row = await runRow({ agentId, id })
  if (!row) return false
  const state = stateOf(row)
  const made = [...(state.made ?? []).filter((each) => each.id !== card.id), card]
  const next = { ...row, state: JSON.stringify({ ...state, made }) }
  await db.updateTable('coder_run').set({ state: next.state }).where('id', '=', id).execute()
  await show(next)
  return true
}

async function follow(row: Row): Promise<void> {
  await sleep.awake(row.agent_id)
  const ran = await agentd.exec({ id: row.agent_id, timeoutMs: 30_000, command: `node -e ${quoted(READER)} ${DIR}/${row.id}.jsonl ${DIR}/${row.id}.pid ${row.read_to}` }).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  const [head = '', ...lines] = ran.output.split('\n')
  const read = ran.code === 0 && head.startsWith('{') ? JSON.parse(head) as { alive: boolean; size: number; next: number } : undefined
  if (!read) {
    if (Date.now() - new Date(row.answered_at).getTime() > LOST_MS) await end({ row, state: { ...stateOf(row), status: 'paused', text: 'Its computer stopped answering for 30 minutes. Resume carries on in the same session.' } })
    return
  }
  const before = stateOf(row)
  let state: State = { ...runOf({ coder: row.coder as Coder, log: lines.join('\n'), from: before }), made: before.made }
  let restarts = row.restarts
  if (state.status === 'working' && !read.alive && read.next >= read.size) {
    const still = await db.selectFrom('coder_run').select('status').where('id', '=', row.id).executeTakeFirst()
    if (still?.status !== 'working') return
    const again = restarts < RESTARTS && (row.coder === 'claude' || state.session) ? await launch({ row, args: [row.coder, GO_ON], resume: true, append: true, env: 'CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1 ' }).catch(() => undefined) : undefined
    if (again?.code === 0) restarts++
    else state = { ...state, status: 'paused', text: state.text || 'Its computer restarted while it worked. Resume carries on in the same session.' }
  }
  const quiet = read.next > row.read_to || !row.finished_at ? new Date() : new Date(row.finished_at)
  const settling = state.status !== 'working' && read.alive && Date.now() - quiet.getTime() < SETTLE_MS
  const changed = JSON.stringify(state) !== row.state
  const saved = await db.updateTable('coder_run').set({ read_to: read.next, state: JSON.stringify(state), restarts, answered_at: new Date(), finished_at: settling ? quiet : null }).where('id', '=', row.id).where('status', '=', 'working').executeTakeFirst()
  if (!Number(saved.numUpdatedRows)) return
  const next = { ...row, state: JSON.stringify(state), restarts, read_to: read.next, finished_at: settling ? quiet : null }
  if (state.status !== 'working' && !settling) return end({ row: next, state })
  if (changed || minuteOf({ row, at: new Date(row.answered_at) }) !== minuteOf({ row, at: new Date() })) await show(next).catch(() => undefined)
}

const minuteOf = ({ row, at }: { row: Pick<Row, 'started_at'>; at: Date }): number => Math.floor((at.getTime() - new Date(row.started_at).getTime()) / 60_000)

function show(row: Row): Promise<string> {
  return threadService.card({ threadId: row.thread_id, agentId: row.agent_id, id: row.message_id, part: { type: 'data-coder', id: row.id, data: runOfRow(row) } })
}

async function end({ row, state, wake = true }: { row: Row; state: State; wake?: boolean }): Promise<void> {
  const finished = new Date()
  const next = { ...row, status: state.status, state: JSON.stringify(state), finished_at: finished }
  if (wake) {
    const run = runOfRow(next)
    const text = state.status === 'paused'
      ? `${summary(run)}\nIt was cut off. To carry on, call delegate with id ${row.id} and args like ["${row.coder}", "${GO_ON}"].`
      : `${summary(run)}\nRead the diff before you call it done, then tell the person the result here. If it made a page, publish it with run: "${row.id}" so it shows on its card.`
    await inbox.receive({ agentId: row.agent_id, where: row.thread_id, said: [{ ref: `coder:${row.id}:${row.read_to}`, at: finished, author: coderName(run.coder), text, meta: { wake: true, silent: true } }] })
  }
  await db.updateTable('coder_run').set({ status: state.status, state: next.state, finished_at: finished }).where('id', '=', row.id).execute()
  await show(next).catch(() => undefined)
}

function summary(run: CoderRun): string {
  const files = run.files.map((file) => `${file.path} +${file.added} -${file.removed}`).join(', ')
  return [`${coderName(run.coder)} run ${run.id} ("${run.title}"): ${run.status}.`, run.text && `It said: ${run.text}`, files && `Files: ${files}.`].filter(Boolean).join('\n')
}

let following = false
let ticking = false
export const coderRuns = {
  async round(): Promise<void> {
    const rows = await db.selectFrom('coder_run').selectAll().where('status', '=', 'working').execute()
    for (const row of rows) await follow(row).catch((err: unknown) => log.warn({ event: 'coder.follow_failed', agent: row.agent_id, run: row.id, error: messageOf(err) }))
  },

  start(): void {
    if (ticking) return
    ticking = true
    setInterval(() => {
      if (following) return
      following = true
      void orgScope.each(() => coderRuns.round()).catch((err: unknown) => log.warn({ event: 'coder.round_failed', error: messageOf(err) })).finally(() => { following = false })
    }, TICK_MS).unref()
  },
}
