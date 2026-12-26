import type { Selectable } from 'kysely'
import type { ArtifactCard } from '@openhut/common/artifacts.ts'
import type { Coder } from '@openhut/common/bots/bot.ts'
import type { ChatMessage, ToolCall, Work } from '@openhut/common/threads/thread.ts'
import type { Step } from '@openhut/common/threads/progress.ts'
import { durable } from '../../core/durable.ts'
import { sleep } from '../../server/bots/sleep.ts'
import { agentd } from '../../computers/runtime.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { chatFiles } from '../../server/threads/chat-files.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { inbox } from '../inbox/inbox.ts'
import { NOTE_CHARS, quoted, type Note, type Status } from './adapter.ts'
import { adapters, nameOf } from './adapters.ts'

const DIR = '$HOME/.openhut/coder'
const CHECK_MS = 10 * 60_000
const RESTARTS = 1
const SETTLE_MS = 10 * 60_000
const LOST_MS = 30 * 60_000
const READ_BYTES = 4 << 20
const ROOM = 50_000
export const GO_ON = 'Your session was cut off, most likely because the computer restarted. Check where things stand, then carry on with the task and finish it.'

export type Run = Selectable<Database['delegation']> & { coder: Coder }
type Ended = { reason?: string; status: 'paused' | 'done' | 'failed'; text: string }

const READER = `const fs=require("fs");const [file,pidFile,from]=process.argv.slice(1);let alive=false;try{const p=Number(fs.readFileSync(pidFile,"utf8"));try{process.kill(-p,0)}catch{process.kill(p,0)}alive=!fs.existsSync(file+".exit")}catch{}
let size=0;try{size=fs.statSync(file).size}catch{}const start=Number(from);const buf=Buffer.alloc(Math.max(0,Math.min(size-start,${READ_BYTES})));
if(buf.length){const fd=fs.openSync(file,"r");fs.readSync(fd,buf,0,buf.length,start);fs.closeSync(fd)}
const said=(c)=>typeof c==="string"?c:Array.isArray(c)?c.map((x)=>x.text||"").join("\\n"):"";
const brief=(raw)=>{try{const e=JSON.parse(raw);const c=e.message&&Array.isArray(e.message.content)?e.message.content:[];return JSON.stringify({type:"user",timestamp:e.timestamp,parent:e.parent_tool_use_id||null,results:c.filter((b)=>b.type==="tool_result").map((b)=>({id:b.tool_use_id,error:b.is_error===true,text:said(b.content).slice(0,${NOTE_CHARS})}))})}catch{return ""}};
let at=0,room=${ROOM};const out=[];for(;;){const end=buf.indexOf(10,at);if(end<0)break;const bytes=buf.subarray(at,end);
const user=bytes[0]===123&&bytes.subarray(0,40).toString().includes("\\"type\\":\\"user\\"");const line=user?brief(bytes.toString()):bytes[0]===123&&bytes.length<=${ROOM}?bytes.toString():"";
if(line){if(line.length>room)break;out.push(line);room-=line.length+1}at=end+1}
if(at===0&&buf.length===${READ_BYTES})at=buf.length;let died="";if(!alive&&size){const n=Math.min(size,600),b=Buffer.alloc(n),fd=fs.openSync(file,"r");fs.readSync(fd,b,0,n,size-n);fs.closeSync(fd);const t=b.toString().trim();if(!t.endsWith("}"))died=t}
console.log(JSON.stringify({alive,size,next:start+at,died}));if(out.length)console.log(out.join("\\n"))`

export const NEEDS_NODE = 'command -v node >/dev/null || { echo "This needs Node.js on the computer."; exit 1; }; '
export const WATCH = `const {spawn}=require("child_process"),fs=require("fs");const [id,log,line]=process.argv.slice(1);const {OPENHUT_GATEWAY:gw,OPENHUT_AGENT_TOKEN:token}=process.env;
const ping=(kind,tries=0)=>gw?fetch(gw+"/coder/"+id+"/"+kind,{method:"POST",headers:{authorization:"Agent "+token},signal:AbortSignal.timeout(10000)}).then((r)=>{if(!r.ok)throw 0}).catch(()=>{if(tries<5)return new Promise((ok)=>setTimeout(ok,2000*2**tries)).then(()=>ping(kind,tries+1))}):Promise.resolve();
const out=fs.openSync(log,"a");const cli=spawn("sh",["-c",line],{stdio:["ignore",out,out]});let soon;const watcher=fs.watch(log,()=>{soon??=setTimeout(()=>{soon=undefined;void ping("changed")},2000)});
const beat=setInterval(()=>void ping("alive"),60000);setTimeout(()=>clearInterval(beat),216e5).unref();
cli.on("exit",(code)=>{watcher.close();clearTimeout(soon);clearInterval(beat);fs.writeFileSync(log+".exit",String(code??1));void ping("ended")})`

export const folder = (cwd: string): string => cwd === '~' || cwd.startsWith('~/') ? `"$HOME"${quoted(cwd.slice(1))}` : quoted(cwd)

export const PROGRESS = { working: 'working', paused: 'blocked', failed: 'blocked', done: 'done' } as const

function launch({ row, prompt, resume, append = false, env = '' }: { row: Run; prompt: string; resume: boolean; append?: boolean; env?: string }) {
  const adapter = adapters[row.coder]
  const install = `command -v ${row.coder} >/dev/null 2>&1 || { npm i -g --prefix ~/.local ${adapter.npm} && s=~/.local/lib/node_modules/${adapter.npm}/install.cjs && { [ ! -f $s ] || node $s; }; }`
  const line = `export PATH="$HOME/.local/bin:$PATH"; ${install}; ${env}${adapter.line({ args: [...JSON.parse(row.flags) as string[], prompt], session: row.session, resume, threadId: row.thread_id })}`
  const file = `${DIR}/${row.thread_id}.jsonl`
  const start = `${append ? '' : `: > ${file}; `}rm -f ${file}.exit; command -v setsid >/dev/null && S=setsid || set -m; nohup $S node -e ${quoted(WATCH)} ${row.thread_id} ${file} ${quoted(line)} > /dev/null 2>&1 < /dev/null & echo $! > ${DIR}/${row.thread_id}.pid`
  return agentd.exec({ id: row.lead_id, timeoutMs: 30_000, command: `${NEEDS_NODE}mkdir -p ${DIR} && cd ${folder(row.cwd ?? '~')} && (${start})` })
}

const kill = (row: Run) => agentd.exec({ id: row.lead_id, timeoutMs: 30_000, command: `p=$(cat ${DIR}/${row.thread_id}.pid 2>/dev/null) && { kill -TERM -$p 2>/dev/null || kill -TERM $p 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 -$p 2>/dev/null || kill -0 $p 2>/dev/null || break; sleep 0.3; done; kill -KILL -$p 2>/dev/null || kill -KILL $p 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 -$p 2>/dev/null || kill -0 $p 2>/dev/null || break; sleep 0.1; done; }; true` }).catch(() => undefined)

export const runOf = async ({ threadId, botId }: { threadId: string; botId?: string }): Promise<Run | undefined> => {
  const query = db.selectFrom('delegation').selectAll().where('thread_id', '=', threadId).where('coder', 'is not', null)
  return (botId ? query.where('lead_id', '=', botId) : query).executeTakeFirst() as Promise<Run | undefined>
}

const waitingOn = (ended: Ended): string | null => {
  if (ended.status === 'done') return null
  if (ended.reason) return ended.reason
  if (ended.status === 'paused') return ended.text || 'Work paused.'
  return ended.text || 'a message to try again'
}

async function progress({ threadId, status, waiting = null, plan }: { threadId: string; status: keyof typeof PROGRESS | 'approval'; waiting?: string | null; plan?: Step[] }): Promise<void> {
  const row = await db.updateTable('thread').set({ progress_state: status === 'approval' ? 'needs_you' : PROGRESS[status], waiting_on: waiting, progress_at: new Date(), ...plan && { steps: JSON.stringify(plan) } }).where('id', '=', threadId).returning('agent_id').executeTakeFirst()
  if (row) emit({ name: 'thread.updated', target: { type: 'thread', id: threadId, agentId: row.agent_id } })
}

const textsOf = (message: ChatMessage | undefined): string[] => (message?.parts ?? []).flatMap((part) => part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])
const workOf = (message: ChatMessage | undefined): Work => structuredClone((message?.parts ?? []).find((part) => part.type === 'data-work')?.data as Work | undefined) ?? { calls: [], ms: 0 }

export function replyOf({ id, coder, texts, work, working }: { id: string; coder: Coder; texts: string[]; work: Work; working: boolean }): ChatMessage {
  const last = work.calls.length ? texts.at(-1) : undefined
  const before = last === undefined ? texts : texts.slice(0, -1)
  const parts = [...before.map((text) => ({ type: 'text', text })), ...work.calls.length || work.error ? [{ type: 'data-work', id: 'work', data: work }] : [], ...last === undefined ? [] : [{ type: 'text', text: last }]]
  return { id, role: 'assistant', parts, metadata: { coder, ...working && { working: true } } }
}

export function applied({ message, notes }: { message: ChatMessage | undefined; notes: Note[] }): { texts: string[]; work: Work } {
  const texts = textsOf(message)
  const work = workOf(message)
  for (const note of notes) {
    if (note.type === 'text') texts.push(note.text)
    if (note.type === 'error') work.error = note.text
    if (note.type === 'call' && !work.calls.some((call) => call.id === note.id)) work.calls.push({ id: note.id || `call-${work.calls.length}`, app: null, ms: 0, status: 'running', at: note.at, ...note.call })
    if (note.type !== 'result') continue
    const call = work.calls.find((each) => each.id === note.id)
    if (!call) continue
    call.status = note.failed ? 'failed' : 'done'
    if (call.at && note.at) call.ms = Math.max(0, note.at - call.at)
    call.output = note.text || undefined
    if (note.failed && note.text) call.error = note.text.split('\n').find((line) => line.trim())?.slice(0, 300)
  }
  return { texts, work }
}

const openAsks = async (row: Run): Promise<{ id: string; title: string }[]> =>
  (await db.selectFrom('ask').select(['id', 'title', 'origin']).where('agent_id', '=', row.lead_id).where('status', '=', 'open').execute())
    .filter((ask) => (JSON.parse(ask.origin) as { chat_id?: string }).chat_id === row.thread_id)

async function reply({ row, notes, working, asks = [] }: { row: Run; notes: Note[]; working: boolean; asks?: string[] }): Promise<ChatMessage | undefined> {
  if (!row.reply_id) return undefined
  const message = await threadService.message({ threadId: row.thread_id, messageId: row.reply_id })
  const { texts, work } = applied({ message, notes })
  if (!working) work.calls = work.calls.map((call): ToolCall => call.status === 'running' ? { ...call, status: 'done' } : call)
  const next = replyOf({ id: row.reply_id, coder: row.coder, texts, work, working })
  if (asks.length) next.parts.push({ type: 'data-asks', data: asks })
  await threadService.save({ threadId: row.thread_id, message: next })
  return next
}

function keepFiles({ row, text, at }: { row: Run; text: string; at: string }): void {
  void chatFiles.keep({ botId: row.lead_id, threadId: row.thread_id, messageId: `${row.thread_id}/${at}`, text })
    .catch((err: unknown) => log.warn({ event: 'coder.files_not_kept', run: row.thread_id, error: messageOf(err) }))
}

async function carryOn({ row, prompt }: { row: Run; prompt: string }): Promise<void> {
  const replyId = threadService.newMessageId()
  const claimed = await db.updateTable('delegation').set({ status: 'working', outcome: null, reply_id: replyId, read_to: 0, restarts: 0, finished_at: null, answered_at: new Date() })
    .where('thread_id', '=', row.thread_id).where('status', '!=', 'working').executeTakeFirst()
  if (!Number(claimed.numUpdatedRows)) return
  await kill(row)
  await threadService.save({ threadId: row.thread_id, message: replyOf({ id: replyId, coder: row.coder, texts: [], work: { calls: [], ms: 0 }, working: true }) })
  await progress({ threadId: row.thread_id, status: 'working' })
  const session = row.session || adapters[row.coder].newSession?.() || ''
  if (session !== row.session) await db.updateTable('delegation').set({ session }).where('thread_id', '=', row.thread_id).execute()
  const next = { ...row, status: 'working' as const, reply_id: replyId, read_to: 0, session }
  try {
    await sleep.awake(row.lead_id, row.thread_id)
  } catch (err) {
    return end({ row: next, ended: { status: 'failed', reason: 'The workspace didn’t start.', text: `Didn't start: ${messageOf(err).slice(-500)}` }, wake: false })
  }
  const ran = await launch({ row: next, prompt, resume: !!row.reply_id && !!row.session }).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  if (ran.code !== 0) return end({ row: next, ended: { status: 'failed', text: `Didn't start: ${ran.output.trim().slice(-500) || 'its computer gave no answer'}` }, wake: false })
  await checked.send(row.thread_id, { threadId: row.thread_id }, { afterMs: CHECK_MS })
  keepFiles({ row: next, text: prompt, at: `brief-${Date.now()}` })
}

async function answer(row: Run): Promise<boolean> {
  if (row.status === 'working') return true
  const waiting = await threadService.unanswered({ threadId: row.thread_id, botId: row.lead_id })
  const prompt = waiting.map((each) => textsOf(each.message).join('\n')).filter((text) => text.trim()).join('\n\n')
  if (!prompt) return false
  await carryOn({ row, prompt })
  return true
}

async function follow(row: Run): Promise<void> {
  await sleep.awake(row.lead_id)
  const ran = await agentd.exec({ id: row.lead_id, timeoutMs: 30_000, command: `node -e ${quoted(READER)} ${DIR}/${row.thread_id}.jsonl ${DIR}/${row.thread_id}.pid ${row.read_to}` }).catch((err: unknown) => ({ code: -1, output: messageOf(err) }))
  const [head = '', ...lines] = ran.output.split('\n')
  const read = ran.code === 0 && head.startsWith('{') ? JSON.parse(head) as { alive: boolean; size: number; next: number; died?: string } : undefined
  if (!read) {
    if (Date.now() - new Date(row.answered_at).getTime() > LOST_MS) await end({ row, ended: { status: 'paused', text: 'Its computer stopped answering for 30 minutes. Send a message to carry on in the same session.' } })
    return
  }
  const parsed = adapters[row.coder].read(lines.join('\n'))
  const was: Status = row.outcome ?? 'working'
  const status: Status = parsed.status ?? was
  const session = parsed.session ?? row.session
  let restarts = row.restarts
  let ended: Ended | undefined
  if (status === 'working' && !read.alive && read.next >= read.size) {
    const again = !read.died && restarts < RESTARTS && session ? await launch({ row: { ...row, session }, prompt: GO_ON, resume: true, append: true, env: adapters[row.coder].resumeEnv }).catch(() => undefined) : undefined
    if (again?.code === 0) restarts++
    else ended = read.died ? { status: 'failed', text: read.died.includes('already has an active writer') ? `${nameOf(row.coder)} is still finishing its last turn in this thread. Try again in a moment.` : `It stopped with an error: ${read.died}` } : { status: 'paused', text: 'Its computer restarted while it worked. Send a message to carry on in the same session.' }
  }
  const quiet = read.next > row.read_to || !row.finished_at ? new Date() : new Date(row.finished_at)
  const settling = status !== 'working' && read.alive && Date.now() - quiet.getTime() < SETTLE_MS
  const outcome = status === 'working' ? null : status
  const saved = await db.updateTable('delegation').set({ read_to: read.next, session, outcome, restarts, answered_at: new Date(), finished_at: settling ? quiet : null })
    .where('thread_id', '=', row.thread_id).where('status', '=', 'working').executeTakeFirst()
  if (!Number(saved.numUpdatedRows)) return
  const next: Run = { ...row, read_to: read.next, session, outcome, restarts }
  const done = ended ?? (status !== 'working' && !settling ? { status, text: '' } : undefined)
  await reply({ row: next, notes: parsed.notes, working: !done })
  if (parsed.plan) await progress({ threadId: row.thread_id, status: 'working', plan: parsed.plan })
  if (done) return end({ row: next, ended: done })
  if (read.next > row.read_to && read.next < read.size) await followed.send(row.thread_id, { threadId: row.thread_id })
}

function nextFor({ row, status, held }: { row: Run; status: Ended['status']; held: string }): string {
  if (held) return `It isn't finished: it waits for an approval (${held}). It carries on by itself once that is answered, and you get another message then. Tell the person in one line what it waits for.`
  if (status === 'paused') return `It was cut off. To carry on, call delegate with id ${row.thread_id} and a message like "${GO_ON}".`
  return `Read the diff before you call it done (its checks already ran: don't run them again), then tell the person the result here. If it made a page, publish it with run: "${row.thread_id}" so it shows in its thread.`
}

async function end({ row, ended, wake = true }: { row: Run; ended: Ended; wake?: boolean }): Promise<void> {
  const asks = await openAsks(row)
  const message = await reply({ row, asks: asks.map((ask) => ask.id), notes: ended.text ? [{ type: 'error', text: ended.text }] : [], working: false })
  const said = textsOf(message).at(-1) ?? ''
  const waiting = await threadService.unanswered({ threadId: row.thread_id, botId: row.lead_id })
  if (ended.status === 'done' && waiting.length) {
    await db.updateTable('delegation').set({ status: 'paused' }).where('thread_id', '=', row.thread_id).execute()
    if (await answer({ ...row, status: 'paused' })) return
  }
  const held = ended.status === 'done' ? asks.map((ask) => ask.title).join('; ') : ''
  const title = (await threadService.whereOf(row.thread_id)).title
  const summary = [`${nameOf(row.coder)} in thread ${row.thread_id} ("${title}"): ${held ? 'waiting' : ended.status}.`, said && `It said: ${said}`, ended.text && ended.status !== 'done' && ended.text].filter(Boolean).join('\n')
  if (wake) {
    await inbox.receive({ botId: row.lead_id, where: row.parent_id, said: [{ ref: `coder:${row.thread_id}:${row.read_to}:${ended.status}`, at: new Date(), author: nameOf(row.coder), text: `${summary}\n${nextFor({ row, status: ended.status, held })}`, meta: { wake: true, silent: true } }] })
  }
  await db.updateTable('delegation').set({ status: ended.status, outcome: null, finished_at: new Date() }).where('thread_id', '=', row.thread_id).execute()
  await progress({ threadId: row.thread_id, status: held ? 'approval' : ended.status, waiting: held ? `an approval: ${held}` : waitingOn(ended) })
  keepFiles({ row, text: said, at: `end-${Date.now()}` })
}

const followed = durable<{ threadId: string }>('coder-follow', 'latest', async ({ threadId }) => { await followRun(threadId) })
const checked = durable<{ threadId: string }>('coder-check', 'latest', async ({ threadId }) => {
  if (await followRun(threadId)) await checked.send(threadId, { threadId }, { afterMs: CHECK_MS })
})

async function followRun(threadId: string): Promise<boolean> {
  const row = await runOf({ threadId })
  if (row?.status !== 'working') return false
  await follow(row)
  return true
}

export const runs = {
  async start({ botId, parentId, coder, brief, title, cwd, flags }: { botId: string; parentId: string; coder: Coder; brief: string; title: string; cwd: string; flags: string[] }): Promise<string> {
    if (await runOf({ threadId: parentId })) throw new Error('A worker cannot start another worker.')
    const threadId = await threadService.openRun({ botId, parentId, title })
    await db.insertInto('delegation').values({ thread_id: threadId, parent_id: parentId, lead_id: botId, coder, cwd, flags: JSON.stringify(flags), status: 'paused' }).execute()
    return threadId
  },

  async answer(threadId: string): Promise<boolean> {
    const row = await runOf({ threadId })
    if (!row) return false
    await answer(row)
    return true
  },

  async stop(row: Run): Promise<string> {
    if (row.status !== 'working') return `${nameOf(row.coder)} isn't running in ${row.thread_id}.`
    await db.updateTable('delegation').set({ status: 'paused' }).where('thread_id', '=', row.thread_id).execute()
    await kill(row)
    await end({ row: { ...row, status: 'paused' }, ended: { status: 'paused', text: 'Stopped.' }, wake: false })
    return `Stopped ${nameOf(row.coder)} in ${row.thread_id}. Its session is kept: send it a message with id to carry on.`
  },

  async made({ botId, threadId, card }: { botId: string; threadId: string; card: ArtifactCard }): Promise<boolean> {
    if (!await runOf({ threadId, botId })) return false
    await threadService.card({ threadId, botId, part: { type: 'data-artifact', id: card.id, data: card } })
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
