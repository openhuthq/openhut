import type { Selectable } from 'kysely'
import type { ArtifactCard } from '@openhut/common/artifacts.ts'
import type { Coder } from '@openhut/common/bots/bot.ts'
import type { ChatMessage, ToolCall, Work } from '@openhut/common/threads/thread.ts'
import type { Step } from '@openhut/common/threads/progress.ts'
import { sentAt } from '@openhut/common/threads/days.ts'
import { STEP } from '@openhut/common/threads/reply.ts'
import { durable } from '../../core/durable.ts'
import { sleep } from '../../server/bots/sleep.ts'
import { agentd } from '../../computers/runtime.ts'
import { bodyOf, db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { chatFiles } from '../../server/threads/chat-files.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { appStep, HIDDEN } from '../../server/threads/work.ts'
import { connectionService } from '../connections/connection-service.ts'
import { inbox } from '../inbox/inbox.ts'
import { main } from '../inbox/main.ts'
import { NOTE_CHARS, quoted, type Note, type Status } from './adapter.ts'
import { adapters, nameOf } from './adapters.ts'

const DIR = '$HOME/.openhut/coder'
const CHECK_MS = 10 * 60_000
const RESTARTS = 1
const TRIES_ALONE = 2
const SETTLE_MS = 10 * 60_000
const LOST_MS = 30 * 60_000
// The watcher counts the minutes in which nothing was written, so time the computer slept isn't silence.
const SILENT_MS = 2 * 60 * 60_000
const READ_BYTES = 4 << 20
const ROOM = 50_000
const STOPPED = 'Stopped.'
export const GO_ON = 'Your session was cut off, most likely because the computer restarted. Check where things stand, then carry on with the task and finish it.'

export type Run = Selectable<Database['delegation']> & { coder: Coder }
type Ended = { stuck?: boolean; reason?: string; status: 'paused' | 'done' | 'failed'; text: string }

const READER = `const fs=require("fs");const [file,pidFile,from]=process.argv.slice(1);let alive=false;try{const p=Number(fs.readFileSync(pidFile,"utf8"));try{process.kill(-p,0)}catch{process.kill(p,0)}alive=!fs.existsSync(file+".exit")}catch{}
let size=0,quiet=0;try{const s=fs.statSync(file);size=s.size;quiet=Date.now()-s.mtimeMs;quiet=Number(fs.readFileSync(file+".still","utf8"))*60000}catch{}const start=Number(from);const buf=Buffer.alloc(Math.max(0,Math.min(size-start,${READ_BYTES})));
if(buf.length){const fd=fs.openSync(file,"r");fs.readSync(fd,buf,0,buf.length,start);fs.closeSync(fd)}
const said=(c)=>typeof c==="string"?c:Array.isArray(c)?c.map((x)=>x.text||"").join("\\n"):"";
const brief=(raw)=>{try{const e=JSON.parse(raw);const c=e.message&&Array.isArray(e.message.content)?e.message.content:[];return JSON.stringify({type:"user",timestamp:e.timestamp,parent:e.parent_tool_use_id||null,results:c.filter((b)=>b.type==="tool_result").map((b)=>({id:b.tool_use_id,error:b.is_error===true,text:said(b.content).slice(0,${NOTE_CHARS})}))})}catch{return ""}};
let at=0,room=${ROOM};const out=[];for(;;){const end=buf.indexOf(10,at);if(end<0)break;const bytes=buf.subarray(at,end);
const user=bytes[0]===123&&bytes.subarray(0,40).toString().includes("\\"type\\":\\"user\\"");const line=user?brief(bytes.toString()):bytes[0]===123&&bytes.length<=${ROOM}?bytes.toString():"";
if(line){if(line.length>room)break;out.push(line);room-=line.length+1}at=end+1}
if(at===0&&buf.length===${READ_BYTES})at=buf.length;let died="";if(!alive&&size){const n=Math.min(size,600),b=Buffer.alloc(n),fd=fs.openSync(file,"r");fs.readSync(fd,b,0,n,size-n);fs.closeSync(fd);const t=b.toString().trim();if(!t.endsWith("}"))died=t}
console.log(JSON.stringify({alive,size,quiet,next:start+at,died}));if(out.length)console.log(out.join("\\n"))`

export const NEEDS_NODE = 'command -v node >/dev/null || { echo "This needs Node.js on the computer."; exit 1; }; '
export const WATCH = `const {spawn}=require("child_process"),fs=require("fs");const [id,log,line]=process.argv.slice(1);const {OPENHUT_GATEWAY:gw,OPENHUT_AGENT_TOKEN:token}=process.env;
const ping=(kind,tries=0)=>gw?fetch(gw+"/coder/"+id+"/"+kind,{method:"POST",headers:{authorization:"Agent "+token},signal:AbortSignal.timeout(10000)}).then((r)=>{if(!r.ok)throw 0}).catch(()=>{if(tries<5)return new Promise((ok)=>setTimeout(ok,2000*2**tries)).then(()=>ping(kind,tries+1))}):Promise.resolve();
const out=fs.openSync(log,"a");const cli=spawn("sh",["-c",line],{stdio:["ignore",out,out]});let soon;const watcher=fs.watch(log,()=>{soon??=setTimeout(()=>{soon=undefined;void ping("changed")},2000)});
let beats=0,still=0,at=0;const hush=()=>{try{const now=fs.statSync(log).mtimeMs;still=now===at?still+1:0;at=now;fs.writeFileSync(log+".still",String(still))}catch{}};hush();const beat=setInterval(()=>{hush();if(beats++<360)void ping("alive")},60000);
cli.on("exit",(code)=>{watcher.close();clearTimeout(soon);clearInterval(beat);fs.writeFileSync(log+".exit",String(code??1));void ping("ended")})`

export const folder = (cwd: string): string => cwd === '~' || cwd.startsWith('~/') ? `"$HOME"${quoted(cwd.slice(1))}` : quoted(cwd)

export const PROGRESS = { working: 'working', paused: 'blocked', failed: 'blocked', done: 'done' } as const

function launch({ row, prompt, resume, append = false, env = '' }: { row: Run; prompt: string; resume: boolean; append?: boolean; env?: string }) {
  const adapter = adapters[row.coder]
  const install = `command -v ${row.coder} >/dev/null 2>&1 || { npm i -g --prefix ~/.local ${adapter.npm} && s=~/.local/lib/node_modules/${adapter.npm}/install.cjs && { [ ! -f $s ] || node $s; }; }`
  const line = `export PATH="$HOME/.local/bin:$PATH"; ${install}; ${env}${adapter.line({ args: [...JSON.parse(row.flags) as string[], prompt], session: row.session, resume, threadId: row.thread_id })}`
  const file = `${DIR}/${row.thread_id}.jsonl`
  const start = `${append ? '' : `: > ${file}; `}rm -f ${file}.exit ${file}.still; command -v setsid >/dev/null && S=setsid || set -m; nohup $S node -e ${quoted(WATCH)} ${row.thread_id} ${file} ${quoted(line)} > /dev/null 2>&1 < /dev/null & echo $! > ${DIR}/${row.thread_id}.pid && echo ${quoted(row.reply_id ?? '')} > ${file}.attempt`
  return agentd.exec({ id: row.lead_id, timeoutMs: 30_000, command: `${NEEDS_NODE}mkdir -p ${DIR} && cd ${folder(row.cwd ?? '~')} && (${start})` })
}

// The command and everything it started share a process group.
export const killed = (pid: string): string => `p=$(cat ${pid} 2>/dev/null) && { kill -TERM -$p 2>/dev/null || kill -TERM $p 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 -$p 2>/dev/null || kill -0 $p 2>/dev/null || break; sleep 0.3; done; kill -KILL -$p 2>/dev/null || kill -KILL $p 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 -$p 2>/dev/null || kill -0 $p 2>/dev/null || break; sleep 0.1; done; }; true`

const kill = (row: Run) => agentd.exec({ id: row.lead_id, timeoutMs: 30_000, command: killed(`${DIR}/${row.thread_id}.pid`) }).catch(() => undefined)

export const runOf = async ({ threadId, botId }: { threadId: string; botId?: string }): Promise<Run | undefined> => {
  const query = db.selectFrom('delegation').selectAll().where('thread_id', '=', threadId).where('coder', 'is not', null)
  return (botId ? query.where('lead_id', '=', botId) : query).executeTakeFirst() as Promise<Run | undefined>
}

export const spent = ({ restarts, status }: Pick<Run, 'restarts' | 'status'>): boolean => restarts >= TRIES_ALONE && (status === 'paused' || status === 'failed')

const waitingOn = (ended: Ended): string | null => {
  if (ended.status === 'done') return null
  if (ended.reason) return ended.reason
  if (ended.status === 'paused') return ended.text || 'Work paused.'
  return ended.text || 'a message to try again'
}

const refresh = ({ thread_id, parent_id, lead_id }: Run): void => {
  for (const id of [thread_id, parent_id]) emit({ name: 'thread.updated', target: { type: 'thread', id, agentId: lead_id } })
}

async function progress({ row, status, waiting = null, plan }: { row: Run; status: keyof typeof PROGRESS | 'approval'; waiting?: string | null; plan?: Step[] }): Promise<void> {
  const threadId = row.thread_id
  const changed = await db.updateTable('thread').set({ progress_state: status === 'approval' ? 'needs_you' : PROGRESS[status], waiting_on: waiting, progress_at: new Date(), ...plan && { steps: JSON.stringify(plan) } })
    .where('id', '=', threadId)
    .where(eb => eb.exists(eb.selectFrom('delegation').select('thread_id').where('thread_id', '=', threadId).where('reply_id', '=', row.reply_id).where('status', '=', row.status)))
    .returning('id').executeTakeFirst()
  if (changed) refresh(row)
}

const textsOf = (message: ChatMessage | undefined): string[] => (message?.parts ?? []).flatMap((part) => part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])
const workOf = (message: ChatMessage | undefined): Work => structuredClone((message?.parts ?? []).find((part) => part.type === 'data-work')?.data as Work | undefined) ?? { calls: [], ms: 0 }

// A run uses the team's apps with the same tools a bot does, so its steps read the same: named after the app, without the lookups before it.
export async function named({ botId, notes }: { botId: string; notes: Note[] }): Promise<Note[]> {
  const shown = notes.filter((note) => note.type !== 'call' || !note.call.gateway || !HIDDEN.has(note.call.tool))
  if (!shown.some((note) => note.type === 'call' && note.call.gateway)) return shown
  const tools = await connectionService.tools({ bot: { id: botId, owner_id: '' } }).catch(() => [])
  return shown.map((note) => {
    if (note.type !== 'call' || !note.call.gateway) return note
    const { tool, label, past, input } = note.call
    return { ...note, call: { ...appStep({ name: tool, tools }), input, ...label === past && { label, past } } }
  })
}

const KEPT = new Set(['text', 'data-work', STEP])

// Words and steps keep their order the way a bot's own reply does: a STEP ends the words before each new step. Each is placed by when it reached
// the chat, not by the coder's own clock, so nothing lands above words already on screen.
export function applied({ message, notes }: { message: ChatMessage | undefined; notes: Note[] }): { parts: ChatMessage['parts']; work: Work } {
  const work = workOf(message)
  const shown = { type: 'data-work', id: 'work', data: work }
  const parts: ChatMessage['parts'] = (message?.parts ?? []).filter(({ type }) => KEPT.has(type)).map((part) => part.type === 'data-work' ? shown : part)
  const show = () => { if (!parts.includes(shown)) parts.push(shown) }
  for (const note of notes) {
    if (note.type === 'text') parts.push({ type: 'text', text: note.text, providerMetadata: { openhut: { at: Date.now() } } })
    if (note.type === 'error') {
      work.error = note.text
      show()
    }
    if (note.type === 'call' && !work.calls.some((call) => call.id === note.id)) {
      if (parts.at(-1)?.type === 'text') parts.push({ type: STEP, data: { after: work.calls.at(-1)?.id } })
      show()
      work.calls.push({ id: note.id || `call-${work.calls.length}`, app: null, ms: 0, status: 'running', at: Date.now(), ...note.call })
    }
    if (note.type !== 'result') continue
    const call = work.calls.find((each) => each.id === note.id)
    if (!call) continue
    call.status = note.failed ? 'failed' : 'done'
    if (call.at) call.ms = Date.now() - call.at
    call.output = note.text || undefined
    if (note.failed && note.text) call.error = note.text.split('\n').find((line) => line.trim())?.slice(0, 300)
  }
  return { parts, work }
}

const openAsks = async (row: Run): Promise<{ id: string; title: string }[]> =>
  (await db.selectFrom('ask').select(['id', 'title', 'origin']).where('agent_id', '=', row.lead_id).where('status', '=', 'open').execute())
    .filter((ask) => (JSON.parse(ask.origin) as { chat_id?: string }).chat_id === row.thread_id)

export function updated({ coder, message, notes, working, asks = [] }: { coder: Coder; message: ChatMessage; notes: Note[]; working: boolean; asks?: string[] }): ChatMessage {
  const { parts, work } = applied({ message, notes })
  if (!working) {
    const status = work.error === STOPPED ? 'stopped' : 'done'
    work.calls = work.calls.map((call): ToolCall => call.status === 'running' ? { ...call, status } : call)
    work.ms ||= Math.max(0, Date.now() - sentAt(message.id))
  }
  if (asks.length) parts.push({ type: 'data-asks', data: asks })
  return { id: message.id, role: 'assistant', parts, metadata: { coder, ...working ? { working: true } : !parts.some(({ type }) => type === 'data-work') && { ms: work.ms } } }
}

async function closeReply({ row, text, asks = [], stoppedBy, answered }: { row: Run; text: string; asks?: string[]; stoppedBy?: string; answered?: string }) {
  if (!row.reply_id) return
  const previous = await threadService.message({ threadId: row.thread_id, messageId: row.reply_id })
  if (!previous) return
  const ended = updated({ coder: row.coder, message: previous, asks, notes: text ? [{ type: 'error', text }] : [], working: false })
  const files = await keepFiles({ row, text: textsOf(ended).join('\n'), at: row.reply_id })
  const message = { ...ended, metadata: { ...ended.metadata as object, ...stoppedBy && { stoppedBy }, ...answered && { answered }, ...files?.missing && { missing: files.missing } } }
  await threadService.save({ threadId: row.thread_id, message })
  return message
}

function keepFiles({ row, text, at }: { row: Run; text: string; at: string }) {
  return chatFiles.keep({ botId: row.lead_id, threadId: row.thread_id, messageId: at, text })
    .catch((err: unknown) => { log.warn({ event: 'coder.files_not_kept', run: row.thread_id, error: messageOf(err) }); return undefined })
}

async function carryOn({ row, prompt, person }: { row: Run; prompt: string; person: boolean }): Promise<void> {
  const replyId = threadService.newMessageId()
  const session = row.session || adapters[row.coder].newSession?.() || ''
  const again = !!row.reply_id && (row.status === 'paused' || row.status === 'failed')
  const restarts = person ? 0 : row.restarts + Number(again)
  const started = await db.transaction().execute(async tx => {
    const claim = await tx.updateTable('delegation').set({ status: 'working', outcome: null, reply_id: replyId, session, read_to: -1, restarts, finished_at: null, answered_at: new Date() })
      .where('thread_id', '=', row.thread_id).where('status', '=', row.status).where('reply_id', 'is not distinct from', row.reply_id).executeTakeFirst()
    if (!Number(claim.numUpdatedRows)) return false
    const message: ChatMessage = { id: replyId, role: 'assistant', parts: [], metadata: { coder: row.coder, working: true } }
    await tx.insertInto('message').values({ id: replyId, thread_id: row.thread_id, body: JSON.stringify(message) }).execute()
    return true
  })
  if (!started) return
  threadService.reread(row.thread_id)
  const next = { ...row, status: 'working' as const, reply_id: replyId, read_to: -1, session, restarts }
  await progress({ row: next, status: 'working', ...!again && { plan: [] } })
  try {
    await sleep.awake(row.lead_id, row.thread_id)
  } catch (err) {
    return end({ row: next, ended: { status: 'failed', reason: 'Its computer didn’t start.', text: `Didn't start: ${messageOf(err).slice(-500)}` } })
  }
  await kill(row)
  if (!await db.selectFrom('delegation').select('thread_id').where('thread_id', '=', row.thread_id)
    .where('reply_id', '=', replyId).where('status', '=', 'working').executeTakeFirst()) return
  const ran = await launch({ row: next, prompt, resume: !!row.reply_id && !!row.session }).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  if (ran.code !== 0) return end({ row: next, ended: { status: 'failed', text: `Didn't start: ${ran.output.trim().slice(-500) || 'its computer gave no answer'}` } })
  await checked.send(row.thread_id, { threadId: row.thread_id }, { afterMs: CHECK_MS })
  void keepFiles({ row: next, text: prompt, at: `${row.thread_id}/brief-${Date.now()}` })
}

const byPerson = ({ metadata }: ChatMessage): boolean => {
  const { personId, asked } = (metadata ?? {}) as { personId?: string; asked?: { person?: boolean } }
  return !!personId || asked?.person === true
}

async function answer(row: Run): Promise<boolean> {
  const waiting = await threadService.unanswered({ threadId: row.thread_id, botId: row.lead_id })
  const prompt = waiting.map((each) => textsOf(each.message).join('\n')).filter((text) => text.trim()).join('\n\n')
  if (!prompt) return false
  const person = waiting.some(({ message }) => byPerson(message))
  if (person || !spent(row)) await carryOn({ row, prompt, person })
  return true
}

async function follow(row: Run): Promise<void> {
  // Until the first read, a delayed ping can still see the previous attempt's files.
  const file = `${DIR}/${row.thread_id}.jsonl`
  const ready = row.read_to < 0 ? `[ "$(cat ${file}.attempt 2>/dev/null)" = ${quoted(row.reply_id ?? '')} ] && ` : ''
  const ran = await sleep.awake(row.lead_id).then(() => agentd.exec({ id: row.lead_id, timeoutMs: 30_000, command: `${ready}node -e ${quoted(READER)} ${file} ${DIR}/${row.thread_id}.pid ${Math.max(0, row.read_to)}` })).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  const [head = '', ...lines] = ran.output.split('\n')
  const read = ran.code === 0 && head.startsWith('{') ? JSON.parse(head) as { alive: boolean; size: number; quiet: number; next: number; died?: string } : undefined
  if (!read) {
    log.warn({ event: 'coder.not_read', run: row.thread_id, error: ran.output.slice(-300) })
    if (Date.now() - new Date(row.answered_at).getTime() > LOST_MS) await end({ row, ended: { status: 'paused', text: 'Its computer stopped answering for 30 minutes.', stuck: true } })
    return
  }
  const parsed = adapters[row.coder].read(lines.join('\n'))
  const notes = await named({ botId: row.lead_id, notes: parsed.notes })
  const was: Status = row.outcome ?? 'working'
  const status: Status = parsed.status ?? was
  const session = parsed.session ?? row.session
  let restarts = row.restarts
  let ended: Ended | undefined
  if (status === 'working' && !read.alive && read.next >= read.size) {
    const retry = !read.died && restarts < RESTARTS && session
    if (retry) {
      const reserved = await db.updateTable('delegation').set({ restarts: ++restarts })
        .where('thread_id', '=', row.thread_id).where('reply_id', '=', row.reply_id).where('status', '=', 'working')
        .where('read_to', '=', row.read_to).where('restarts', '=', row.restarts).returning('thread_id').executeTakeFirst()
      if (!reserved) return
    }
    const again = retry ? await launch({ row: { ...row, session }, prompt: GO_ON, resume: true, append: true, env: adapters[row.coder].resumeEnv }).catch(() => undefined) : undefined
    if (again?.code !== 0) ended = read.died ? { status: 'failed', text: read.died.includes('already has an active writer') ? `${nameOf(row.coder)} is still finishing its last turn in this thread. Try again in a moment.` : `It stopped with an error: ${read.died}` } : { status: 'paused', text: 'Its computer restarted while it worked.' }
  }
  const stuck = status === 'working' && read.alive && read.next >= read.size && read.quiet > SILENT_MS
  if (stuck) {
    await kill(row)
    ended = { status: 'paused', text: 'It did nothing for 2 hours, so OpenHut stopped it.', stuck }
  }
  const quiet = read.next > row.read_to || !row.finished_at ? new Date() : new Date(row.finished_at)
  const more = read.next > row.read_to && read.next < read.size
  const settling = status !== 'working' && (more || read.alive && Date.now() - quiet.getTime() < SETTLE_MS)
  const outcome = status === 'working' ? null : status
  const done = ended ?? (status !== 'working' && !settling ? { status, text: '' } : undefined)
  // Retrying a poll must see both the previous text and the matching log position.
  const saved = await db.transaction().execute(async tx => {
    const claimed = await tx.updateTable('delegation').set({ read_to: read.next, session, outcome, restarts, answered_at: new Date(), finished_at: settling ? quiet : null })
      .where('thread_id', '=', row.thread_id).where('status', '=', 'working').where('reply_id', '=', row.reply_id).where('read_to', '=', row.read_to).executeTakeFirst()
    if (!Number(claimed.numUpdatedRows) || !row.reply_id) return false
    const previous = await tx.selectFrom('message').select('body').where('thread_id', '=', row.thread_id).where('id', '=', row.reply_id).executeTakeFirstOrThrow()
    const next = updated({ coder: row.coder, message: JSON.parse(previous.body) as ChatMessage, notes, working: !done })
    await tx.updateTable('message').set({ body: bodyOf(next) }).where('id', '=', row.reply_id).execute()
    return true
  })
  if (!saved) return
  threadService.reread(row.thread_id)
  if (parsed.plan) await progress({ row, status: 'working', plan: parsed.plan })
  else emit({ name: 'thread.updated', target: { type: 'thread', id: row.thread_id, agentId: row.lead_id } })
  if (done) return end({ row: { ...row, read_to: read.next, session, outcome, restarts }, ended: done })
  if (more) await followed.send(row.thread_id, { threadId: row.thread_id })
}

function nextFor({ row, status, held }: { row: Run; status: Ended['status']; held: string }): string {
  if (held) return `It isn't finished: it waits for an approval (${held}). It carries on by itself once that is answered, and you get another message then. Tell the person in one line what it waits for.`
  if (spent({ ...row, status })) return 'It tried twice more on its own and stopped again, so OpenHut won\'t start it again by itself. Tell the person in one or two lines what keeps failing and ask if it should try again. Don\'t start another run for it before they answer.'
  if (status === 'paused') return `It was cut off. To carry on, call delegate with id ${row.thread_id} and a message like "${GO_ON}".`
  if (status === 'failed') return 'Explain the failure and the next step. Do not claim the task succeeded.'
  return `Read the diff and verify the checks before you call it done, then tell the person the result here. If it made a page, publish it with run: "${row.thread_id}" so it shows in the parent chat.`
}

async function end({ row, ended }: { row: Run; ended: Ended }): Promise<void> {
  if (!row.reply_id) return
  const asks = await openAsks(row)
  const message = await closeReply({ row, text: ended.text, asks: asks.map(ask => ask.id) })
  // What was sent while it was stuck or its computer was away is what it goes on with.
  if ((ended.status === 'done' || ended.stuck) && await answer(row)) return
  const held = ended.status === 'done' ? asks.map(ask => ask.title).join('; ') : ''
  const status = held ? 'paused' : ended.status
  const said = textsOf(message).at(-1)
  const error = ended.text || workOf(message).error
  const title = (await threadService.whereOf(row.thread_id)).title
  const summary = [
    `${nameOf(row.coder)} in thread ${row.thread_id} ("${title}"): ${held ? 'waiting' : status}.`,
    said && `It said: ${said}`,
    status !== 'done' && error,
    nextFor({ row, status, held }),
  ].filter(Boolean).join('\n')
  await progress({ row, status: held ? 'approval' : status, waiting: held ? `an approval: ${held}` : waitingOn({ ...ended, text: error ?? '' }) })
  const botId = row.lead_id
  if (await main.owns(botId, row.parent_id)) {
    if (!await main.receive({ kind: 'worker', botId, worker: row.thread_id, attempt: row.reply_id, status, summary })) return
  } else {
    await inbox.receive({ botId, where: row.parent_id, said: [{ ref: `coder:${row.reply_id}`, at: new Date(), author: nameOf(row.coder), text: summary, meta: { wake: true, silent: true } }] })
    if (!await finish(row, status)) return
  }
  refresh(row)
}

async function finish(row: Run, status: Ended['status']): Promise<boolean> {
  const result = await db.updateTable('delegation').set({ status, outcome: null, finished_at: new Date() })
    .where('thread_id', '=', row.thread_id).where('reply_id', '=', row.reply_id).where('status', '=', 'working').executeTakeFirst()
  return !!Number(result.numUpdatedRows)
}

const followed = durable<{ threadId: string }>('coder-follow', 'latest', async ({ threadId }) => { await followRun(threadId) })
const checked = durable<{ threadId: string }>('coder-check', 'latest', async ({ threadId }) => {
  // The next check has to come even when this one broke, or the run never ends.
  const goesOn = await followRun(threadId).catch((err: unknown) => {
    log.warn({ event: 'coder.follow_failed', run: threadId, error: messageOf(err) })
    return true
  })
  if (goesOn) await checked.send(threadId, { threadId }, { afterMs: CHECK_MS })
})

async function followRun(threadId: string): Promise<boolean> {
  const row = await runOf({ threadId })
  if (row?.status !== 'working') return false
  await follow(row)
  return true
}

export const runs = {
  async start({ botId, parentId, coder, title, cwd, flags, privateDraft }: { privateDraft?: boolean; botId: string; parentId: string; coder: Coder; title: string; cwd: string; flags: string[] }): Promise<string> {
    if (await runOf({ threadId: parentId })) throw new Error('A worker cannot start another worker.')
    const threadId = await threadService.openRun({ botId, parentId, title })
    await db.insertInto('delegation').values({ thread_id: threadId, parent_id: parentId, lead_id: botId, coder, cwd, flags: JSON.stringify(flags), private_draft: !!privateDraft, status: 'paused' }).execute()
    return threadId
  },

  async answer(threadId: string): Promise<boolean> {
    const row = await runOf({ threadId })
    if (!row) return false
    if (row.status !== 'working') await answer(row)
    return true
  },

  async stop({ row, by }: { row: Run; by?: string }): Promise<string> {
    if (row.status !== 'working' || !row.reply_id || !await finish(row, 'paused')) return `${nameOf(row.coder)} isn't running in ${row.thread_id}.`
    // What was sent before the stop is stopped too. Only something written after it starts the run again.
    const waiting = await threadService.unanswered({ threadId: row.thread_id, botId: row.lead_id })
    await kill(row)
    await closeReply({ row, text: STOPPED, stoppedBy: by, answered: waiting.at(-1)?.id })
    await progress({ row: { ...row, status: 'paused' }, status: 'paused' })
    return `Stopped ${nameOf(row.coder)} in ${row.thread_id}. Its session is kept: send it a message with id to carry on.`
  },

  async made({ botId, threadId, card }: { botId: string; threadId: string; card: ArtifactCard }): Promise<boolean> {
    const run = await runOf({ threadId, botId })
    if (!run) return false
    await threadService.card({ threadId, botId, part: { type: 'data-artifact', id: card.id, data: card } })
    for (const id of new Set([run.parent_id, botId])) emit({ name: 'thread.updated', target: { type: 'thread', id, agentId: botId } })
    return true
  },

  async ping({ botId, threadId }: { botId: string; threadId: string }): Promise<boolean> {
    if (!await runOf({ threadId, botId })) return false
    await followed.send(threadId, { threadId })
    return true
  },

  async round(): Promise<void> {
    for (const row of await db.selectFrom('delegation').select('thread_id').where('status', '=', 'working').execute()) await followRun(row.thread_id).catch((err: unknown) => log.warn({ event: 'coder.follow_failed', run: row.thread_id, error: messageOf(err) }))
  },

  async boot(): Promise<void> {
    for (const row of await db.selectFrom('delegation').select('thread_id').where('status', '=', 'working').execute()) await checked.send(row.thread_id, { threadId: row.thread_id })
  },
}
