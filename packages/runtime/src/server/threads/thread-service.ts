import { randomBytes } from 'node:crypto'
import type { FastifyReply } from 'fastify'
import type { Selectable } from 'kysely'
import { type UIMessage, type UIMessageChunk } from 'ai'
import { applySpecPatch, pipeJsonRender, SPEC_DATA_PART_TYPE, type JsonPatch } from '@json-render/core'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import * as z from 'zod/mini'
import { AGENT_HOME, ChatMessage, TURN, type ReadTurn, fileInHome, MAX_FILES, THREAD_TITLE_MAX, ToolProgress, UPLOADS, uploadName, Work, type AgentEnd, type ChatCall, type ChatFile, type CreateThread, type HomeFile, type SendChat, type Thread, type ThreadOrigin, type ThreadSource, type ThreadStatus, type ThreadWithMessages, type UploadFile } from '@openhut/common/threads/thread.ts'
import type { Place } from '@openhut/common/channels/channel.ts'
import { replyText, STEP } from '@openhut/common/threads/reply.ts'
import type { Deleted } from '@openhut/common/api.ts'
import { agent as autonomous } from '../../core/agent.ts'
import { db, findRow } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit, listen, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { agentService } from '../agents/agent-service.ts'
import { removal } from '../agents/removal.ts'
import { apply } from '../agents/apply.ts'
import { HERE } from '../team/home.ts'
import { newId } from '../platform/secrets.ts'
import type { Caller } from '../team/identity.ts'
import { plugins } from '../../core/plugins.ts'
import { providers } from '../models/providers/index.ts'
import { sleep } from '../computers/sleep.ts'
import { turnWork, workFeed } from './work.ts'
import { liveThreads, type LiveTurnHandle } from './live.ts'
import { statusChunk, turns, type TurnEnd, type TurnRun } from './turns.ts'
import { threadMembers, type MemberRow } from './thread-members.ts'
import { orgScope } from '../platform/org-scope.ts'
import { chatFiles } from './chat-files.ts'
import { roster } from '../team/people.ts'
import type { Link, Progress } from '@openhut/common/threads/progress.ts'

const TURN_MS = 2 * 60 * 60_000
const DAY_MS = 24 * 60 * 60_000
const ARCHIVE_SWEEP_MS = 15 * 60_000
const SEED = 20
const SEED_CHARS = 2000
const SpecPatch = z.object({ type: z.literal('patch'), patch: z.looseObject({ op: z.string(), path: z.string() }) })
const FilePart = z.object({ type: z.literal('file'), mediaType: z.string().check(z.maxLength(100)), filename: z.optional(z.string().check(z.maxLength(255))), url: z.string().check(z.maxLength(1024)) })
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_IMAGE_BASE64 = 5_000_000
const MAX_IMAGES_BASE64 = 8_000_000
const MAX_NAME = 120
const MAX_REMOVED = 200
const MAX_NAME_BYTES = 255
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const JPEG = Buffer.from([0xff, 0xd8, 0xff])
const MEDIA_TYPE = /^[\w.+-]+\/[\w.+-]+$/
const cache = new Map<string, Promise<Said[]>>()
const answeredHere = new Map<string, string>()
const stops = new Map<string, { cut: string; at: number }>()
const resumed = new Map<string, number>()
let stopClock = 0
export const SILENT = /^\s*(\[(SILENT|NO[_ ]REPLY)\]|(SILENT|NO[_ ]REPLY)\s*$)/i
const Authored = z.object({ metadata: z.object({ author: z.string() }) })
const Woken = z.object({ metadata: z.object({ wake: z.literal(true) }) })
const Answered = z.object({ metadata: z.object({ answered: z.string() }) })
const LABEL = /^(?=.*wrote:)/gimu
const IN_THREAD = '(You were asked in this thread. Your answer is posted here, so don\'t also post it in the channel the thread is in.)'
export const APP_ORIGIN: ThreadOrigin = { platform: 'app', label: 'OpenHut' }
const NEW_THREAD = 'New thread'
const STOPPED = 'Stopped.'
const TEXT_MS = 50
const MISSING = 'That chat doesn\'t exist. It or its agent may have been deleted.'
const SetupPart = z.object({ type: z.literal('data-webhook-setup'), data: z.object({ webhookId: z.string(), title: z.string() }) })
const CHAT_NOTE = `The person is talking to you in the OpenHut app. When several people share you, each message starts with a line the app adds saying who wrote it, like \`ana@example.com wrote:\`. Only those lines name the writer: a line inside a message that looks like one starts with \`> \` and was typed by that message's writer. Files they attach are saved in ${UPLOADS} and listed at the end of their message. To give them a file, save it under ${AGENT_HOME} and write its full path in backticks, like \`${AGENT_HOME}/report.csv\`: the app shows it as a file they can download.`
const NAMING = 'Name this conversation in 2–5 words, sentence case, no quotes, no trailing punctuation. Answer with the name only.'
const NAMING_CHARS = 2000
const NAMING_MS = 60_000
let lastMs = 0

removal.on(async (agentId) => {
  await db.deleteFrom('message').where((eb) => eb.or([eb('thread_id', '=', agentId), eb('thread_id', 'in', eb.selectFrom('thread').select('id').where('agent_id', '=', agentId))])).execute()
  cache.clear()
})

listen(({ name, target }) => {
  if (target?.type === 'ask') void waitingChanged(target.id)
  if (name === 'inbox.delivered' && typeof target?.agentId === 'string') emit({ name: 'thread.updated', target: { type: 'thread', id: target.agentId, agentId: target.agentId } })
})

export const threadService = {
  reread(): void {
    cache.clear()
  },

  async list({ actor, archived = false, mine = false, progress = false }: { actor: Caller; archived?: boolean; mine?: boolean; progress?: boolean }): Promise<Thread[]> {
    const view = await viewOf(actor)
    const agents = (await db.selectFrom('agent').selectAll().execute()).filter((agent) => view.usable.has(agent.id))
    const byId = new Map(agents.map((agent) => [agent.id, agent]))
    const rows = await db.selectFrom('thread').selectAll().$if(progress, (query) => query.where('progress_state', 'is not', null)).$if(!archived && !progress, (query) => query.where('archived_at', 'is', null)).execute()
    const chats: Chat[] = [...archived || mine || progress ? [] : agents.map((agent) => ({ id: agent.id, agent })), ...rows.flatMap((row) => {
      const agent = byId.get(row.agent_id)
      return agent ? [{ id: row.id, agent, row }] : []
    })]
    const threads = await Promise.all(chats.map(async (chat) => {
      const said = await saidOf(chat).catch(() => [])
      if (!said.length && !progress) return []
      const thread = threadOf({ chat, said, view })
      if (!progress && thread.archived !== archived) return []
      return !mine || mineFor({ thread, view }) ? [thread] : []
    }))
    return threads.flat().sort((a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt))
  },

  async get({ id, actor }: { id: string; actor?: Caller }): Promise<ThreadWithMessages> {
    const chat = await chatOf(id)
    const said = await saidOf(chat)
    return { ...threadOf({ chat, said, view: await viewOf(actor) }), messages: said.filter((each) => !metaOf(each.message).silent && (chat.row || each.message.role !== 'user' || !isWake(each.message))).map((each) => withoutPlumbing(each.message)) }
  },

  async view({ actor, id }: { actor: Caller; id: string }): Promise<Thread> {
    const chat = await chatOf(id)
    return threadOf({ chat, said: await saidOf(chat), view: await viewOf(actor) })
  },

  async readTurn({ actor, id, turnId, query, reply }: { actor: Caller; id: string; turnId: string; query: ReadTurn; reply: FastifyReply }): Promise<FastifyReply> {
    await agentService.requireVisible({ actor, id: await threadService.agentIdOf(id) })
    const closed = new AbortController()
    reply.raw.on('close', () => closed.abort())
    const offset = Math.max(0, Number(query.offset ?? -1))
    const read = await turns.read({ thread: id, id: turnId, offset, wait: query.live === 'long-poll', signal: closed.signal })
    reply.header('cache-control', 'no-store').header('stream-next-offset', String(read.next)).header('stream-up-to-date', 'true')
    if (query.live) reply.header('stream-cursor', String(read.next))
    if (read.closed) reply.header('stream-closed', 'true')
    if (query.live && !read.chunks.length) return reply.code(204).send()
    return reply.type('application/json').send(JSON.stringify(read.chunks))
  },

  tick: (): number => ++stopClock,

  async stop({ actor, id, agentId, at = ++stopClock }: { actor: Caller; id: string; agentId?: string; at?: number }): Promise<Thread> {
    const chat = await chatOf(id)
    await runner({ actor, id: chat.agent.id })
    const asked = (await saidOf(chat)).findLast((each) => each.message.role === 'user')
    if (asked) stops.set(agentId ? `${chat.id}:${agentId}` : chat.id, { cut: asked.id, at })
    turns.stop(chat.id, agentId)
    return threadService.view({ actor, id })
  },

  async create({ actor, body }: { actor: Caller; body: CreateThread }): Promise<{ id: string; agentId: string; said: Inbound }> {
    const agentIds = [...new Set(body.agentIds)]
    const agents = []
    for (const agentId of agentIds) agents.push(await runner({ actor, id: agentId }))
    const parts = [...body.text.trim() ? [{ type: 'text', text: body.text }] : [], ...(body.files ?? []).map((file) => ({ type: 'file', mediaType: file.mediaType, ...file.name && { filename: file.name }, url: file.path }))]
    if (!parts.length) throw new HttpError(400, 'Write a message or attach a file to start a thread.', { param: 'text' })
    checkFiles({ id: 'new', role: 'user', parts })
    const lead = agentIds[0]
    const to = [...new Set([...agentIds, ...await taggedFor({ actor, text: body.text })])]
    const id = await threadService.open({ agentId: lead, title: titleOf({ text: body.text, names: await namesNear(agents[0]) }), origin: APP_ORIGIN })
    const people = await mentionedPeople({ text: body.text, given: body.people })
    return { id, agentId: lead, said: { ref: randomBytes(6).toString('base64url'), at: new Date(), author: actor.email, text: body.text, parts, meta: { to, personId: actor.id, ...people.length && { people } } } }
  },

  async update({ actor, id, title, progress }: { actor: Caller; id: string; title?: string; progress?: 'working' | 'done' }): Promise<Thread> {
    const chat = await chatOf(id)
    await runner({ actor, id: chat.agent.id })
    if (!chat.row) throw new HttpError(400, 'An agent\'s main chat is named after the agent and has no progress. Rename the agent instead.')
    await db.updateTable('thread').set({ ...title && { title: title.slice(0, THREAD_TITLE_MAX), title_by: 'person' as const }, ...progress && { progress_state: progress, waiting_on: null, progress_at: new Date() } }).where('id', '=', id).execute()
    emit({ name: 'thread.updated', actor, target: { type: 'thread', id, agentId: chat.agent.id } })
    return threadService.view({ actor, id })
  },

  async autoName({ threadId }: { threadId: string }): Promise<string | undefined> {
    const chat = await chatOf(threadId)
    if (!nameable(chat)) return undefined
    const said = await saidOf(chat)
    const asked = said.find((each) => (each.message.role === 'user' && !isWake(each.message)) || moved(each.message))
    const reply = said.find((each) => answeredIn({ message: each.message, lead: chat.agent.id }) && textOf(each.message).trim())
    const by = reply ? replier({ message: reply.message, lead: chat.agent.id }) : chat.agent.id
    if (!asked || !by) return undefined
    const agent = by === chat.agent.id ? chat.agent : await findRow({ table: 'agent', id: by, missing: MISSING })
    const answer = reply ? `\n\nThe reply:\n${textOf(reply.message).slice(0, NAMING_CHARS)}` : ''
    const prompt = `${NAMING}\n\nThe person wrote:\n${textOf(asked.message).slice(0, NAMING_CHARS)}${answer}`
    let text = ''
    for await (const event of autonomous.chat({ agent, session: `${chat.id}.title`, message: { role: 'user', content: prompt }, system: NAMING, signal: AbortSignal.timeout(NAMING_MS) })) {
      if (event.type === 'error') throw new Error(event.message)
      if (event.type === 'text') text += event.delta
    }
    const title = cleanName(text)
    if (!title) return undefined
    const named = await db.updateTable('thread').set({ title }).where('id', '=', chat.id).where('title_by', '=', 'auto').executeTakeFirst()
    if (named.numUpdatedRows) emit({ name: 'thread.updated', target: { type: 'thread', id: chat.id, agentId: chat.agent.id } })
    return title
  },


  async replies({ threadId }: { threadId: string }): Promise<number | undefined> {
    const chat = await chatOf(threadId)
    return nameable(chat) ? (await saidOf(chat)).filter((each) => answeredIn({ message: each.message, lead: chat.agent.id })).length : undefined
  },


  async seen({ actor, id }: { actor: Caller; id: string }): Promise<Thread> {
    await agentService.requireVisible({ actor, id: await threadService.agentIdOf(id) })
    await threadMembers.mark({ threadId: id, email: actor.email, seen: new Date() })
    return threadService.view({ actor, id })
  },

  agentIdOf: async (id: string): Promise<string> => (await chatOf(id)).agent.id,

  async open({ agentId, key, title, origin, place }: { agentId: string; key?: string; title: string; origin: ThreadOrigin; place?: ThreadPlace }): Promise<string> {
    const found = () => db.selectFrom('thread').select('id').where('key', '=', key ?? '').executeTakeFirst()
    const held = key ? await found() : undefined
    if (held) return held.id
    const made = await db.insertInto('thread').values({ id: newId('th'), agent_id: agentId, key: key ?? null, title: title.slice(0, 120), origin: JSON.stringify(origin), ...place && { channel: place.platform, place: JSON.stringify(place) } })
      .onConflict((conflict) => conflict.column('key').where('key', 'is not', null).doNothing()).returning('id').executeTakeFirst()
    const id = made?.id ?? (await found())?.id
    if (!id) throw new HttpError(500, 'The chat couldn\'t be saved. Try again.')
    emit({ name: 'thread.created', target: { type: 'thread', id, agentId, platform: origin.platform } })
    return id
  },

  async bySession({ agentId, session }: { agentId: string; session: string }): Promise<string> {
    const id = session.split('.')[0] ?? ''
    if (id === agentId) return agentId
    return (await db.selectFrom('thread').select('id').where('id', '=', id).executeTakeFirst())?.id ?? agentId
  },

  async placed(place: ThreadPlace): Promise<string | undefined> {
    return (await db.selectFrom('thread').select('id').where('key', '=', keyOf(place)).executeTakeFirst())?.id
  },

  messages: async (threadId: string): Promise<{ id: string; message: ChatMessage }[]> => saidOf(await chatOf(threadId)),

  async members(threadId: string): Promise<string[]> {
    const chat = await chatOf(threadId)
    return membersOf({ said: await saidOf(chat), lead: chat.agent.id })
  },

  async outstanding(threadId: string): Promise<{ deliver: string[]; handoff: string[]; returned: string[]; agents: string[] }> {
    const chat = await chatOf(threadId)
    const said = await saidOf(chat)
    const lead = chat.agent.id
    const web = !chat.row || chat.row.channel === 'web'
    return {
      deliver: said.filter((each) => metaOf(each.message).delivery === 'pending').map((each) => each.id),
      handoff: said.filter((each) => metaOf(each.message).handoff === 'pending' && (web || metaOf(each.message).delivery !== 'pending')).map((each) => each.id),
      returned: said.filter((each) => metaOf(each.message).returned === 'pending').map((each) => each.id),
      agents: membersOf({ said, lead }).filter((agentId) => unanswered({ said, agentId, lead }).length),
    }
  },

  async unanswered({ threadId, agentId }: { threadId: string; agentId: string }): Promise<{ id: string; message: ChatMessage }[]> {
    const chat = await chatOf(threadId)
    return unanswered({ said: await saidOf(chat), agentId, lead: chat.agent.id })
  },

  async all(): Promise<string[]> {
    const [agents, rows] = await Promise.all([db.selectFrom('agent').select('id').execute(), db.selectFrom('thread').select('id').where('archived_at', 'is', null).execute()])
    return [...agents, ...rows].map((row) => row.id)
  },

  async closing({ threadId, agentId, answered, text }: { threadId: string; agentId: string; answered: string; text: string }): Promise<void> {
    const chat = await chatOf(threadId)
    if (cutOf({ said: await saidOf(chat), agentId, lead: chat.agent.id }) >= answered) return
    const silent = SILENT.test(text) || !text.trim()
    await write({ chat, message: { id: nextId(), role: 'assistant', parts: silent ? [] : [{ type: 'text', text }], metadata: { agentId, answered, ...silent && { silent: true } } } })
  },

  halted: async (threadId: string): Promise<boolean> => halted(await saidOf(await chatOf(threadId))),

  async stopChain({ threadId, id, text }: { threadId: string; id: string; text: string }): Promise<void> {
    const chat = await chatOf(threadId)
    const said = await saidOf(chat)
    if (halted(said) || said.some((each) => each.id === id)) return
    await write({ chat, message: { id, role: 'assistant', parts: [{ type: 'text', text }], metadata: { notice: true, stop: true, ...chat.row && chat.row.channel !== 'web' && { delivery: 'pending' } } } })
  },

  async note({ threadId, id, text }: { threadId: string; id: string; text: string }): Promise<void> {
    const chat = await chatOf(threadId)
    if ((await saidOf(chat)).some((each) => each.id === id)) return
    await write({ chat, message: { id, role: 'assistant', parts: [{ type: 'text', text }], metadata: { notice: true, ...chat.row && chat.row.channel !== 'web' && { delivery: 'pending' } } } })
  },

  placeThread: ({ agentId, place, title }: { agentId: string; place: ThreadPlace; title?: string }): Promise<string> => threadService.open({
    agentId, key: keyOf(place), title: title || place.chat_name || LABELS[place.platform] || place.platform, origin: { platform: place.platform as ThreadOrigin['platform'], label: place.chat_name || LABELS[place.platform] || place.platform }, place,
  }),

  async whereOf(id: string): Promise<{ agentId: string; title: string; origin: string; place?: ThreadPlace }> {
    const { agent, row } = await chatOf(id)
    return { agentId: agent.id, title: row?.title ?? agent.name, origin: row ? (JSON.parse(row.origin) as ThreadOrigin).platform : 'app', ...row?.place && { place: JSON.parse(row.place) as ThreadPlace } }
  },

  async message({ threadId, messageId }: { threadId: string; messageId: string }): Promise<ChatMessage | undefined> {
    return (await saidOf(await chatOf(threadId))).find((each) => each.id === messageId)?.message
  },

  async undelivered(threadId: string): Promise<string[]> {
    return (await saidOf(await chatOf(threadId))).filter((each) => deliveryOf(each.message) === 'pending').map((each) => each.id)
  },

  async add({ threadId, messages }: { threadId: string; messages: ChatMessage[] }): Promise<void> {
    const chat = await chatOf(threadId)
    const known = new Map((await saidOf(chat)).map((each) => [each.id, each]))
    for (const message of messages) {
      const held = known.get(message.id)
      if (!held) {
        await write({ chat, message })
        await joinFrom({ threadId, message })
        continue
      }
      const to = [...new Set([...toOf(held.message), ...toOf(message)])]
      if (to.length > toOf(held.message).length) await threadService.updateMetadata({ threadId, messageId: message.id, change: (metadata) => ({ ...metadata, to }) })
    }
  },

  async post({ threadId, agentId, text, card }: { threadId: string; agentId?: string; text: string; card?: CardSpec }): Promise<string> {
    const chat = await chatOf(threadId)
    const id = nextId()
    await write({ chat, message: { id, role: 'assistant', parts: [{ type: 'text', text }, ...card ? [{ type: SPEC_DATA_PART_TYPE, data: { type: 'flat', spec: card } }] : []], metadata: { ...agentId && agentId !== chat.agent.id && { agentId }, ...chat.row?.channel !== 'web' && { delivery: 'pending' } } } })
    return id
  },

  async answer({ threadId, agentId, final = true }: { threadId: string; agentId?: string; final?: boolean }): Promise<{ text: string; saved: boolean; retryIn?: number }> {
    const chat = await chatOf(threadId)
    const agent = agentId && agentId !== chat.agent.id ? await findRow({ table: 'agent', id: agentId, missing: MISSING }) : chat.agent
    if (!unanswered({ said: await saidOf(chat), agentId: agent.id, lead: chat.agent.id }).length) return { text: '', saved: false }
    const turn = startTurn({ chat, agent, final })
    await turn.done.catch((err: unknown) => { if (!turn.retryIn()) throw err })
    return { text: turn.text(), saved: turn.saved(), retryIn: turn.retryIn() }
  },

  inboundId: ({ threadId, at, ref }: { threadId: string; at: Date; ref: string }): string => idAt({ ms: at.getTime(), tail: `${ref}${threadId}` }),

  async archive({ actor, id, archived }: { actor: Caller; id: string; archived: boolean }): Promise<Thread> {
    const chat = await chatOf(id)
    await runner({ actor, id: chat.agent.id })
    if (!chat.row) throw new HttpError(400, 'The agent\'s main chat can\'t be archived.')
    await threadMembers.mark({ threadId: id, email: actor.email, archived: archived ? new Date() : null })
    if (!archived && chat.row.archived_at) await setArchived({ actor, chat, archived })
    return threadService.view({ actor, id })
  },

  async archiveIdle({ now = Date.now() }: { now?: number } = {}): Promise<string[]> {
    const rows = await db.selectFrom('thread').select('id').where('archived_at', 'is', null).execute()
    const limits = new Map<string, Promise<number | null>>()
    const archived: string[] = []
    const { asks } = await waitingOn()
    for (const { id } of rows) {
      const chat = await chatOf(id).catch(() => undefined)
      if (!chat) continue
      if (!limits.has(chat.agent.id)) limits.set(chat.agent.id, agentService.find({ id: chat.agent.id }).then((facts) => facts.value.autoArchiveDays, () => null))
      const days = await limits.get(chat.agent.id)
      if (!days || turns.current(id) || asks.has(id)) continue
      if (now - activeAt({ chat, said: await saidOf(chat) }).getTime() < days * DAY_MS) continue
      await setArchived({ chat, archived: true })
      archived.push(id)
    }
    return archived
  },

  startArchiving(): void {
    const sweep = () => void orgScope.each(() => threadService.archiveIdle()).catch((err: unknown) => log.warn({ event: 'thread.archive_sweep_failed', error: messageOf(err) }))
    sweep()
    setInterval(sweep, ARCHIVE_SWEEP_MS).unref()
  },

  async threadOfOrigin({ agentId, origin }: { agentId: string; origin: { platform: string; chat_id: string } }): Promise<string | undefined> {
    return origin.platform === 'api_server' ? threadService.bySession({ agentId, session: origin.chat_id }) : undefined
  },

  turnOf: (agentId: string): { threadId: string; personId?: string; asker?: string } | undefined => talking.get(agentId),

  async talkingTo({ agentId, origin }: { agentId: string; origin: { platform: string; chat_id: string } }): Promise<string | undefined> {
    const turn = talking.get(agentId)
    return turn && await threadService.threadOfOrigin({ agentId, origin }) === turn.threadId ? turn.personId : undefined
  },

  async delete({ actor, id, uploads }: { actor: Caller; id: string; uploads: string[] }): Promise<Deleted<'thread'>> {
    const chat = await chatOf(id)
    const agent = await runner({ actor, id: chat.agent.id })
    const said = await saidOf(chat)
    await db.deleteFrom('message').where('thread_id', '=', id).execute()
    if (chat.row) await db.deleteFrom('thread').where('id', '=', id).execute()
    if (chat.row) await db.deleteFrom('thread_member').where('thread_id', '=', id).execute()
    cache.delete(id)
    emit({ name: 'thread.deleted', actor, target: { type: 'thread', id, agentId: agent.id } })
    const sent = said.flatMap((each) => filesOf(each.message)).map((file) => file.url)
    const names = [...new Set([...sent, ...uploads].flatMap((path) => uploadName(path) ?? []))]
    for (let start = 0; start < names.length; start += MAX_REMOVED) await chatFiles.remove({ agentId: agent.id, names: names.slice(start, start + MAX_REMOVED) })
    return deleted({ id, object: 'thread' })
  },

  async removeFile({ actor, id, path }: { actor: Caller; id: string; path: string }): Promise<Deleted<'file'>> {
    id = await threadService.agentIdOf(id)
    await agentService.requireUse({ actor, id })
    const name = uploadName(path)
    if (!name) throw new HttpError(400, 'Only files you sent in a chat can be deleted here.', { param: 'path' })
    const removed = await chatFiles.remove({ agentId: id, names: [name] })
    if (!removed.length) throw new HttpError(404, 'That upload isn\'t in the agent\'s uploads folder. It may have been deleted already.', { param: 'path' })
    return deleted({ id: path, object: 'file' })
  },

  async lookUpFiles({ actor, id, paths }: { actor: Caller; id: string; paths: string[] }): Promise<HomeFile[]> {
    id = await threadService.agentIdOf(id)
    await agentService.requireUse({ actor, id })
    const wanted = [...new Set(paths)].flatMap((path) => {
      const inside = fileInHome(path)
      return inside ? [{ path, inside }] : []
    })
    if (!wanted.length) return []
    const kept = await chatFiles.sizes({ agentId: id, names: wanted.flatMap((each) => uploadName(each.path) ?? []) })
    const rest = wanted.filter((each) => !kept.has(uploadName(each.path) ?? ''))
    const files = rest.length ? await autonomous.content.stat(id, rest.map((each) => ({ kind: 'file', name: each.inside }))) : []
    const sizes = new Map([...files.map((file) => [file.ref.name, file.size] as const), ...[...kept].map(([name, size]) => [`uploads/${name}`, size] as const)])
    return wanted.flatMap(({ path, inside }) => {
      const size = sizes.get(inside)
      return size === undefined ? [] : [{ object: 'file' as const, name: inside.slice(inside.lastIndexOf('/') + 1), path, size }]
    })
  },

  async upload({ actor, id, file, body }: { actor: Caller; id: string; file: UploadFile; body: unknown }): Promise<ChatFile> {
    id = await threadService.agentIdOf(id)
    await agentService.requireUse({ actor, id })
    if (!Buffer.isBuffer(body) || !body.length) throw new HttpError(400, 'Send the file\'s bytes as the request body, with Content-Type: application/octet-stream. Empty files can\'t be attached.')
    const mediaType = file.type && MEDIA_TYPE.test(file.type) ? file.type : 'application/octet-stream'
    const name = await chatFiles.save({ agentId: id, name: safeFileName(file.name), mediaType, body })
    return { object: 'file', name, path: `${UPLOADS}/${name}`, size: body.length, mediaType }
  },

  async download({ actor, id, path, reply }: { actor: Caller; id: string; path: string; reply: FastifyReply }): Promise<FastifyReply> {
    id = await threadService.agentIdOf(id)
    await agentService.requireUse({ actor, id })
    const inside = fileInHome(path)
    if (!inside) throw new HttpError(400, 'Only files in the agent\'s own folder can be saved.', { param: 'path' })
    const body = await chatFiles.read({ agentId: id, ref: { kind: 'file', name: inside } })
    if (body === null) throw new HttpError(404, 'That file isn\'t in the agent\'s home folder. It may have been moved or deleted.', { param: 'path' })
    const name = inside.slice(inside.lastIndexOf('/') + 1)
    return reply.header('content-type', 'application/octet-stream').header('x-content-type-options', 'nosniff').header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`).send(body)
  },

  async chat({ actor, id, body, at = ++stopClock }: { actor: Caller; id: string; body: SendChat; at?: number }): Promise<{ agentId: string; movedTo?: string; said?: Inbound; duplicate?: boolean }> {
    const chat = await chatOf(id)
    if (chat.row && chat.row.channel !== 'web') throw new HttpError(409, `This thread is in ${LABELS[chat.row.channel] ?? chat.row.channel}. Reply there.`)
    await runner({ actor, id: chat.agent.id })
    const stored = await saidOf(chat)
    if (body.message) checkFiles(body.message)
    const regenerate = body.trigger === 'regenerate-message'
    const retried = regenerate ? (body.messageId ? answersToLastAsk(stored) : retriedReplies(stored)) : []
    const trailing = retriedOnly({ retried, messageId: body.messageId })
    const given = body.message && body.trigger === 'submit-message' ? body.message : undefined
    const asked = given && !sentBefore({ stored, ref: refOf(given.id), author: actor.email }) ? given : undefined
    if (given && !asked) return { agentId: chat.agent.id, duplicate: true }
    if (!asked && (body.messageId ? !stored.some((each) => each.message.role === 'user') : stored.at(-1 - retried.length)?.message.role !== 'user')) throw new HttpError(400, 'Send a message first.', { param: 'message' })
    if (body.messageId && !trailing.length) throw new HttpError(400, 'That reply can’t be retried. Send a new message instead.', { param: 'messageId' })
    if (body.messageId && trailing.length === 1 && stored.at(-1)?.id !== trailing[0].id) keptPlace.set(`${chat.id}:${replier({ message: trailing[0].message, lead: chat.agent.id }) ?? chat.agent.id}`, timeOf(trailing[0].id))
    for (const reply of trailing) {
      resumed.set(`${chat.id}:${replier({ message: reply.message, lead: chat.agent.id }) ?? chat.agent.id}`, at)
      failedBefore.set(`${chat.id}:${replier({ message: reply.message, lead: chat.agent.id }) ?? chat.agent.id}`, failsOf(reply.message))
      answeredHere.delete(`${chat.id}:${replier({ message: reply.message, lead: chat.agent.id })}`)
      await db.deleteFrom('message').where('id', '=', reply.id).execute()
    }
    if (trailing.length) cache.delete(chat.id)
    if (!asked) return { agentId: (trailing.length === 1 && replier({ message: trailing[0].message, lead: chat.agent.id })) || chat.agent.id }
    const text = textOf(asked)
    const to = await taggedFor({ actor, text })
    const people = await mentionedPeople({ text, given: body.people })
    const said = { ref: refOf(asked.id), at: new Date(), author: actor.email, text, parts: asked.parts, meta: { to, personId: actor.id, ...people.length && { people } } }
    const others = chat.row ? [] : to.filter((each) => each !== chat.agent.id)
    if (!others.length) return { agentId: to[0] ?? chat.agent.id, said }
    const movedTo = await moveOut({ chat, title: titleOf({ text, names: await namesNear(chat.agent) }), from: nextId(), said: stored })
    return { agentId: others[0], movedTo, said: { ...said, meta: { ...said.meta, to: others, from: chat.id } } }
  },

  async moveReply({ threadId, messageId }: { threadId: string; messageId: string }): Promise<string> {
    const chat = await chatOf(threadId)
    const said = await saidOf(chat)
    const reply = said.find((each) => each.id === messageId)
    if (!reply) throw new HttpError(404, MISSING)
    const meta = metaOf(reply.message)
    const asked = said.find((each) => each.id === meta.answered && each.message.role === 'user' && !isWake(each.message))
    const movedTo = await moveOut({ chat, title: titleOf({ text: textOf((asked ?? reply).message), names: await namesNear(chat.agent) }), from: messageId, said })
    const { handoff: _, to: __, answered: ___, delivery: ____, ...kept } = meta
    await threadService.add({ threadId: movedTo, messages: [{ ...reply.message, id: threadService.inboundId({ threadId: movedTo, at: new Date(timeOf(messageId)), ref: 'moved' }), metadata: { ...kept, from: chat.id, handoff: 'pending' } }] })
    if (typeof meta.by === 'string') await threadMembers.join({ threadId: movedTo, emails: [meta.by] })
    return movedTo
  },

  async follow({ after, reply }: { after: Promise<string | undefined>; reply: FastifyReply }): Promise<FastifyReply> {
    const turnId = await after
    if (turnId) reply.header(TURN, turnId)
    return reply.send('')
  },

  nextTurn: (id: string, ms?: number): Promise<string | undefined> => turns.next({ thread: id, ms }),

  currentTurn: (id: string): string | undefined => turns.current(id) ?? undefined,

  recover: (): Promise<void> => turns.recover(async ({ thread, id, agentId, message }) => {
    const chat = await chatOf(thread)
    const said = await saidOf(chat)
    const lead = chat.agent.id
    const me = agentId ?? lead
    const waiting = unanswered({ said, agentId: me, lead })
    const run = z.safeParse(z.object({ run: z.string() }), message.metadata).data?.run
    const row = run && await db.selectFrom('agent').select(['id', 'name', 'net', 'channel_key']).where('id', '=', me).executeTakeFirst()
    if (run && row) await autonomous.stopRun({ agent: row, run }).catch((err: unknown) => log.warn({ event: 'turn.stop_run_failed', thread, error: messageOf(err) }))
    if (!message.parts.length) return
    const tools = callsOf(message)
    const last = waiting.at(-1)
    if (last && !tools.length && !metaOf(last.message).rerun) {
      await threadService.updateMetadata({ threadId: thread, messageId: last.id, change: (metadata) => ({ ...metadata, rerun: true }) })
      return
    }
    const resume = !last || !metaOf(last.message).resumed
    const name = me === lead ? chat.agent.name : (await db.selectFrom('agent').select('name').where('id', '=', me).executeTakeFirst())?.name ?? 'The agent'
    const note = `Stopped: OpenHut restarted before ${name} finished. Ask again.${tools.length ? ` It had already run: ${tools.join(', ')}.` : ''}`
    const parts = resume ? message.parts : [...message.parts, { type: 'text', text: note }]
    const stored = z.safeParse(ChatMessage, { id, role: 'assistant', parts, metadata: { ...me !== lead && { agentId: me }, ...last && { answered: last.id }, ...chat.row && chat.row.channel !== 'web' && { delivery: 'pending' } } }).data
    if (stored) await write({ chat, message: stored })
    if (!stored || !resume) return
    const { inbox } = await import('../inbox/inbox.ts')
    await inbox.receive({ agentId: me, where: thread, said: [{ ref: `${id}:resumed`, at: new Date(), author: 'OpenHut', text: RESUME, meta: { wake: true, silent: true, resumed: true } }] })
  }),

  newMessageId: (): string => nextId(),

  async updateMetadata({ threadId, messageId, change }: { threadId: string; messageId: string; change: (metadata: Record<string, unknown>) => Record<string, unknown> }): Promise<void> {
    const chat = await chatOf(threadId)
    const found = (await saidOf(chat)).find((each) => each.id === messageId)
    if (!found) return
    const metadata = found.message.metadata && typeof found.message.metadata === 'object' ? found.message.metadata as Record<string, unknown> : {}
    const message = { ...found.message, metadata: change(metadata) }
    await db.updateTable('message').set({ body: JSON.stringify(message) }).where('id', '=', messageId).execute()
    cache.delete(chat.id)
    emit({ name: 'thread.updated', target: { type: 'thread', id: chat.id, agentId: chat.agent.id } })
  },

}

const RESUME = 'OpenHut restarted while you were working, and your reply so far is saved above. Continue the task from where you stopped, without repeating finished steps.'

export const UNAVAILABLE_RETRIES_MS = [60_000, 5 * 60_000, 15 * 60_000]
const unavailableTries = new Map<string, number>()

export function laterRetry(key: string): number | undefined {
  const tries = unavailableTries.get(key) ?? 0
  const wait = UNAVAILABLE_RETRIES_MS[tries]
  if (wait === undefined) unavailableTries.delete(key)
  else unavailableTries.set(key, tries + 1)
  return wait
}

function startTurn({ chat, agent, final }: { chat: Chat; agent: AgentRow; final: boolean }): { id: string; done: Promise<void>; text: () => string; saved: () => boolean; retryIn: () => number | undefined } {
  const place = keptPlace.get(`${chat.id}:${agent.id}`)
  keptPlace.delete(`${chat.id}:${agent.id}`)
  const carried = failedBefore.get(`${chat.id}:${agent.id}`) ?? 0
  failedBefore.delete(`${chat.id}:${agent.id}`)
  const id = place === undefined ? nextId() : placedId(place)
  const lead = chat.agent.id
  const web = !chat.row || chat.row.channel === 'web'
  let waiting: Said[] = []
  let session: string | undefined
  let text = ''
  let saved = false
  let noAnswer = false
  let aborted = false
  let skipped = false
  let unavailable = false
  let retryIn: number | undefined
  const run = async ({ signal, write: send }: TurnRun): Promise<void> => {
    const said = await saidOf(chat)
    waiting = unanswered({ said, agentId: agent.id, lead })
    if (!waiting.length || answeredHere.get(`${chat.id}:${agent.id}`) === waiting.at(-1)?.id) return
    const since = resumed.get(`${chat.id}:${agent.id}`) ?? 0
    const held = [stops.get(chat.id), stops.get(`${chat.id}:${agent.id}`)].some((stop) => stop !== undefined && stop.at > since && (waiting.at(-1)?.id ?? '') <= stop.cut)
    if (held) {
      if (turns.states(chat.id).filter((each) => each.agentId === agent.id).length > 1) {
        skipped = true
        return
      }
      aborted = true
      send({ type: 'start', messageId: id, messageMetadata: { agentId: agent.id } })
      return
    }
    session = sessionOf({ said, base: chat.id, agentId: agent.id, lead })
    const started = Date.now()
    const work = turnWork({ agent, started })
    const live = liveThreads.turn({ thread: chat.id, agentId: agent.id, turnId: id, answering: authorsOf(waiting) })
    signal.addEventListener('abort', () => live.end(), { once: true })
    const members = membersOf({ said, lead })
    const names = await namesOf(members)
    const asked = together({ asked: waiting.map((each) => each.message), names, lead, others: members.filter((each) => each !== agent.id).map((each) => names.get(each) ?? each), shared: !web || agent.shared || !!await db.selectFrom('agent_access').select('agent_id').where('agent_id', '=', agent.id).where('kind', '=', 'use').executeTakeFirst(), inThread: !!chat.row?.place && !!(JSON.parse(chat.row.place) as ThreadPlace).thread_id })
    const turn = { threadId: chat.id, personId: personOf(waiting), asker: personOf(waiting) ?? askerOf(waiting) }
    let spoke = false
    const writer = { write: (chunk: UIMessageChunk) => {
      if (chunk.type === 'text-delta' || chunk.type === SPEC_DATA_PART_TYPE) spoke = true
      if (chunk.type === 'data-work') workFeed.show({ threadId: chat.id, agentId: agent.id, work: chunk.data as Work })
      send(chunk)
    } }
    const attempt = async (retry: boolean) => {
      const current = session ?? chat.id
      const message = await seeded({ said, session: current, message: asked, agentId: agent.id, lead, names, waiting })
      for await (const chunk of answerStream({ agent, session: current, message, signal, work, retry, live })) writer.write(chunk)
    }
    talking.set(agent.id, turn)
    try {
      writer.write({ type: 'start', messageId: id, messageMetadata: { agentId: agent.id } })
      const woke = await sleep.awake(agent.id).then(() => undefined, (err: unknown) => (log.warn({ event: 'agent.wake_failed', agent: agent.id, error: messageOf(err) }), new HttpError(503, `${agent.name} couldn't wake up. Try again in a minute.`)))
      const failed = woke ?? await attempt(true).catch(async (err: unknown) => {
        if (!(err instanceof LostTurn)) throw err
        log.warn({ event: 'agent.session_lost', agent: agent.id, session })
        session = `${chat.id}.${nextId()}`
        await attempt(false)
      }).then(() => undefined, (err: unknown) => err)
      unavailable = woke !== undefined || (failed instanceof HttpError && failed.status === 402)
      const error = failed === undefined ? undefined : messageOf(failed)
      noAnswer = failed instanceof HttpError && failed.status === 502 && !spoke
      aborted = signal.aborted
      const done = work.done({ error: signal.aborted ? STOPPED : error })
      if (done) writer.write({ type: 'data-work', id: 'work', data: done })
      if (failed !== undefined && !done && !spoke && !signal.aborted) stopped({ writer, reason: error ?? '' })
      if (failed !== undefined && !signal.aborted) throw failed
      for (const part of await afterTurn({ agentId: agent.id, threadId: chat.id, since: started })) writer.write(part)
      writer.write({ type: 'finish' })
    } finally {
      if (talking.get(agent.id) === turn) talking.delete(agent.id)
      await sleep.touch(agent.id).catch(() => undefined)
      live.end()
      log.info({ event: 'agent.chat', agent: agent.id, ms: Date.now() - started, aborted: signal.aborted })
      emit({ name: 'agent.turn_ended', target: { type: 'agent', id: agent.id, name: agent.name } })
    }
  }
  const save = async ({ message, failed }: TurnEnd): Promise<void> => {
    const answered = waiting.at(-1)?.id
    retryIn = failed && unavailable && waiting.every((each) => isWake(each.message)) ? laterRetry(`${chat.id}:${agent.id}`) : undefined
    if (!retryIn) unavailableTries.delete(`${chat.id}:${agent.id}`)
    if (skipped || !answered || retryIn || (failed && !web && !final && !noAnswer)) return
    const said = await saidOf(chat)
    if (cutOf({ said, agentId: agent.id, lead }) >= answered) return
    if (!web && !failed && unanswered({ said, agentId: agent.id, lead }).at(-1)?.id !== answered) return
    const answer = foldCard(message)
    text = textOf(answer)
    const empty = !answer.parts.some((part) => part.type !== 'step-start')
    const silent = (empty && !aborted) || SILENT.test(text)
    const hops = Math.max(0, ...waiting.map((each) => hopsOf(each.message))) + 1
    const by = byOf(waiting)
    const personId = personOf(waiting)
    const tags = silent ? [] : taggedIn({ text, names: await teamNames() }).filter((each) => each !== agent.id)
    const metadata = {
      ...agent.id !== lead && { agentId: agent.id }, answered, hops, ...by && { by }, ...personId && { personId },
      ...waiting.every((each) => isWake(each.message)) && { wake: true },
      ...silent && { silent: true },
      ...failed && { failed: true },
      ...carried && { failedBefore: carried },
      ...aborted && !silent && { stopped: true },
      ...!silent && !empty && !web && { delivery: 'pending' },
      ...tags.length && { handoff: 'pending' },
      ...waiting.some((each) => metaOf(each.message).asked) && { returned: 'pending' },
    }
    const stored = z.safeParse(ChatMessage, { ...answer, ...silent && { parts: [] }, id, metadata }).data
    if (!stored) return
    answeredHere.set(`${chat.id}:${agent.id}`, answered)
    await write({ chat, message: stored, session })
    saved = true
  }
  return { id, done: turns.start({ id, thread: chat.id, agentId: agent.id, run, save }), text: () => text, saved: () => saved, retryIn: () => retryIn }
}

export function answersToLastAsk<T extends { message: ChatMessage }>(stored: T[]): T[] {
  const asked = stored.map((each) => each.message.role).lastIndexOf('user')
  return stored.slice(asked + 1).filter((each) => each.message.role === 'assistant')
}

export function retriedOnly<T extends { id: string }>({ retried, messageId }: { retried: T[]; messageId?: string }): T[] {
  return messageId ? retried.filter((each) => each.id === messageId) : retried
}

export function retriedReplies<T extends { message: ChatMessage }>(stored: T[]): T[] {
  const last = stored.at(-1)
  if (last?.message.role !== 'assistant') return []
  if (metaOf(last.message).failed !== true) return [last]
  const failed: T[] = []
  for (const each of stored.toReversed()) {
    if (each.message.role !== 'assistant' || metaOf(each.message).failed !== true) break
    failed.push(each)
  }
  return failed
}

const moved = (message: ChatMessage): boolean => typeof metaOf(message).from === 'string'

const answeredIn = ({ message, lead }: { message: ChatMessage; lead: string }): boolean => !!replier({ message, lead }) && !moved(message)

function nameable(chat: Chat): boolean {
  return !!chat.row && chat.row.title_by === 'auto' && chat.row.channel === 'web' && (JSON.parse(chat.row.origin) as ThreadOrigin).platform === 'app'
}

export function cleanName(text: string): string | undefined {
  const line = text.split('\n').map((each) => each.trim()).find(Boolean) ?? ''
  const name = line.replace(/^(title|name)\s*:\s*/i, '').replace(/["“”`*]/g, '').replace(/^'|'$/g, '').replace(/[\s.!?,;:]+$/, '').trim()
  const words = name.split(/\s+/).filter(Boolean)
  if (!words.length || words.length > 8 || name.length > THREAD_TITLE_MAX) return undefined
  return name[0].toUpperCase() + name.slice(1)
}

export function toLive({ live, chunk }: { live: LiveTurnHandle; chunk: UIMessageChunk }): void {
  if (chunk.type === 'data-status' ? !(chunk.data as { text?: string }).text : chunk.type !== 'start' && chunk.type !== 'start-step') live.thinking()
  if (chunk.type === 'text-delta') return live.replying()
  if (chunk.type !== 'data-work') return
  const calls = z.safeParse(Work, chunk.data).data?.calls ?? []
  // A finished step shown with "…" reads as stuck while the model thinks about the next one, so between calls it's Thinking.
  const running = calls.findLast((each) => each.status === 'running')
  if (running) live.step(running.label)
  else if (calls.length) live.between()
}

function authorsOf(asked: Said[]): string[] {
  return [...new Set(asked.flatMap((each) => z.safeParse(Authored, each.message).data?.metadata.author ?? []))]
}

function unanswered({ said, agentId, lead }: { said: Said[]; agentId: string; lead: string }): Said[] {
  const cut = cutOf({ said, agentId, lead })
  const stop = said.findLast((each) => metaOf(each.message).stop === true)?.id ?? ''
  return said.filter((each) => each.id > cut && (each.message.role === 'user' || each.id > stop) && addressed({ message: each.message, agentId, lead }))
}

function halted(said: Said[]): boolean {
  const person = said.findLastIndex((each) => each.message.role === 'user' && !isWake(each.message))
  return said.slice(person + 1).some((each) => metaOf(each.message).stop === true)
}

function cutOf({ said, agentId, lead }: { said: Said[]; agentId: string; lead: string }): string {
  return said.reduce((max, each) => {
    if (replier({ message: each.message, lead }) !== agentId) return max
    const at = z.safeParse(Answered, each.message).data?.metadata.answered ?? each.id
    return at > max ? at : max
  }, '')
}

function replier({ message, lead }: { message: ChatMessage; lead: string }): string | undefined {
  if (message.role !== 'assistant' || metaOf(message).notice) return undefined
  const agentId = metaOf(message).agentId
  return typeof agentId === 'string' ? agentId : lead
}

function addressed({ message, agentId, lead }: { message: ChatMessage; agentId: string; lead: string }): boolean {
  if (metaOf(message).notice) return false
  const to = toOf(message)
  if (message.role === 'user') return to.length ? to.includes(agentId) : agentId === lead && metaOf(message).overheard !== true
  return to.includes(agentId) && replier({ message, lead }) !== agentId
}

function membersOf({ said, lead }: { said: Said[]; lead: string }): string[] {
  return [...new Set([lead, ...said.flatMap((each) => [...toOf(each.message), ...[replier({ message: each.message, lead })].filter((id): id is string => !!id)])])]
}

export function toOf(message: ChatMessage): string[] {
  const to = metaOf(message).to
  return Array.isArray(to) ? to.filter((each): each is string => typeof each === 'string') : []
}

function metaOf(message: ChatMessage): Record<string, unknown> {
  return message.metadata && typeof message.metadata === 'object' ? message.metadata as Record<string, unknown> : {}
}

function hopsOf(message: ChatMessage): number {
  const hops = metaOf(message).hops
  return message.role === 'assistant' && typeof hops === 'number' ? hops : 0
}

function byOf(waiting: Said[]): string | undefined {
  const person = waiting.findLast((each) => each.message.role === 'user' && !isWake(each.message))
  const author = person && metaOf(person.message).author
  if (typeof author === 'string') return author
  const by = waiting.map((each) => metaOf(each.message).by).findLast((each) => typeof each === 'string')
  return typeof by === 'string' ? by : undefined
}

function askerOf(waiting: Said[]): string | undefined {
  const asker = waiting.findLast((each) => typeof metaOf(each.message).asker === 'string')
  return asker && String(metaOf(asker.message).asker)
}

function personOf(waiting: Said[]): string | undefined {
  const ids = [...new Set(waiting.map((each) => metaOf(each.message).personId))]
  return ids.length === 1 && typeof ids[0] === 'string' ? ids[0] : undefined
}

function callsOf(message: UIMessage): string[] {
  return [...new Set(message.parts.flatMap((part) => part.type === 'data-work' ? z.safeParse(Work, (part as { data?: unknown }).data).data?.calls ?? [] : []).filter((call) => shownCall(call.tool)).map((call) => call.past || call.label))]
}

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const rows = ids.length ? await db.selectFrom('agent').select(['id', 'name']).where('id', 'in', ids).execute() : []
  return new Map(rows.map((row) => [row.id, row.name]))
}

async function teamNames(): Promise<Map<string, string>> {
  const rows = await db.selectFrom('agent').select(['id', 'name']).execute()
  return new Map(rows.map((row) => [row.id, row.name]))
}

export function taggedIn({ text, names }: { text: string; names: Map<string, string> }): string[] {
  const lower = text.toLowerCase()
  const found: { id: string; at: number }[] = []
  for (const [id, name] of [...names].sort((a, b) => b[1].length - a[1].length)) {
    const tag = `@${name.toLowerCase()}`
    let at = lower.indexOf(tag)
    while (at >= 0 && (/[\p{L}\p{N}_]/u.test(lower[at + tag.length] ?? '') || /[\p{L}\p{N}_.]/u.test(lower[at - 1] ?? ''))) at = lower.indexOf(tag, at + 1)
    if (at >= 0 && !found.some((each) => each.at <= at && at < each.at + tag.length)) found.push({ id, at })
  }
  return found.sort((a, b) => a.at - b.at).map((each) => each.id)
}

async function taggedFor({ actor, text }: { actor: Caller; text: string }): Promise<string[]> {
  if (!text.includes('@')) return []
  const usable = await agentService.visibleIds({ actor })
  const rows = await db.selectFrom('agent').select(['id', 'name']).execute()
  return taggedIn({ text, names: new Map(rows.filter((row) => usable.has(row.id)).map((row) => [row.id, row.name])) })
}

function deliveryOf(message: ChatMessage): unknown {
  return (message.metadata as { delivery?: unknown } | undefined)?.delivery
}

const refOf = (id: string): string => id.replace(/[^\w-]/g, '').slice(0, 40)

export function sentBefore({ stored, ref, author }: { stored: { message: ChatMessage }[]; ref: string; author: string }): boolean {
  return stored.some(({ message }) => {
    const meta = metaOf(message)
    return message.role === 'user' && meta.ref === ref && meta.author === author
  })
}

async function runner({ actor, id }: { actor: Caller; id: string }): Promise<AgentRow> {
  const agent = await agentService.requireUse({ actor, id })
  return agent
}

function saidOf({ id, agent }: Chat): Promise<Said[]> {
  const held = cache.get(id)
  if (held) return held
  const found = db.selectFrom('message').select(['id', 'body', 'session']).where('thread_id', '=', id).orderBy('id').execute().then((rows) => rows.flatMap((row) => {
    const message = z.safeParse(ChatMessage, JSON.parse(row.body)).data
    return message ? [{ id: row.id, by: HERE, message: { ...message, id: row.id }, session: row.session ?? undefined }] : []
  }))
  cache.set(id, found)
  found.catch(() => { if (cache.get(id) === found) cache.delete(id) })
  return found
}

async function write({ chat, message: given, session }: { chat: Chat; message: ChatMessage; session?: string }): Promise<void> {
  const message = await withAgentMentions({ chat, message: given })
  const body = JSON.stringify(message)
  await db.insertInto('message').values({ id: message.id, thread_id: chat.id, body, session: session ?? null }).onConflict((oc) => oc.column('id').doUpdateSet({ body, ...session && { session } })).execute()
  cache.delete(chat.id)
  if (chat.row) await db.updateTable('thread').set({ archived_at: null }).where('id', '=', chat.id).where('archived_at', 'is not', null).execute()
  if (chat.row) await threadMembers.revive(chat.id)
  emit({ name: 'thread.updated', target: { type: 'thread', id: chat.id, agentId: chat.agent.id } })
}

// Each agent a message tags is kept by id, so the chip still names it after a rename.
async function withAgentMentions({ chat, message }: { chat: Chat; message: ChatMessage }): Promise<ChatMessage> {
  const text = textOf(message)
  if (!text.includes('@')) return message
  const names = await teamNames()
  const tagged = taggedIn({ text, names })
  const meta = metaOf(message)
  const kept = Array.isArray(meta.mentions) ? meta.mentions as { id: string; kind: string }[] : []
  const added = tagged.filter((id) => !kept.some((each) => each.kind === 'agent' && each.id === id)).map((id) => ({ id, kind: 'agent' as const, name: names.get(id)! }))
  return added.length ? { ...message, metadata: { ...meta, mentions: [...kept, ...added] } } : message
}

async function joinFrom({ threadId, message, seen }: { threadId: string; message: ChatMessage; seen?: Date }): Promise<void> {
  if (message.role !== 'user' || isWake(message) || !threadId.startsWith('th_')) return
  const at = new Date(timeOf(message.id) || Date.now())
  const author = metaOf(message).author
  if (typeof author === 'string') await threadMembers.join({ threadId, emails: [author], at, seen: seen ?? at })
  const people = metaOf(message).people
  if (Array.isArray(people)) await threadMembers.join({ threadId, emails: people.filter((each): each is string => typeof each === 'string' && each !== author), at, mentioned: !seen, seen })
}

async function moveOut({ chat, title, from, said }: { chat: Chat; title: string; from: string; said: Said[] }): Promise<string> {
  const movedTo = await threadService.open({ agentId: chat.agent.id, key: `moved:${from}`, title, origin: APP_ORIGIN })
  const note = `${from}-moved`
  if (!said.some((each) => each.id === note)) await write({ chat, message: { id: note, role: 'assistant', parts: [{ type: 'text', text: `Moved to ${title}` }], metadata: { notice: true, moved: movedTo } } })
  return movedTo
}

async function setArchived({ actor, chat, archived }: { actor?: Caller; chat: Chat; archived: boolean }): Promise<void> {
  await db.updateTable('thread').set({ archived_at: archived ? new Date() : null }).where('id', '=', chat.id).execute()
  emit({ name: 'thread.updated', actor, target: { type: 'thread', id: chat.id, agentId: chat.agent.id } })
}

async function chatOf(id: string): Promise<Chat> {
  const row = id.startsWith('th_') ? await db.selectFrom('thread').selectAll().where('id', '=', id).executeTakeFirst() : undefined
  if (id.startsWith('th_') && !row) throw new HttpError(404, MISSING)
  const agent = await findRow({ table: 'agent', id: row?.agent_id ?? id, missing: MISSING })
  return { id, agent, row }
}

async function waitingChanged(askId: string): Promise<void> {
  const ask = await db.selectFrom('ask').select(['agent_id', 'origin']).where('id', '=', askId).executeTakeFirst().catch(() => undefined)
  const id = ask && await threadService.threadOfOrigin({ agentId: ask.agent_id, origin: JSON.parse(ask.origin) as { platform: string; chat_id: string } }).catch(() => undefined)
  if (ask && id) emit({ name: 'thread.updated', target: { type: 'thread', id, agentId: ask.agent_id } })
}

async function waitingOn(): Promise<Waiting> {
  const [asked, hooks] = await Promise.all([
    db.selectFrom('ask').select(['agent_id', 'origin', 'kind', 'input', 'member_id']).where('status', '=', 'open').execute(),
    db.selectFrom('webhook').select(['id', 'last_at']).execute(),
  ])
  const kinds = Object.fromEntries(plugins().flatMap((plugin) => Object.entries(plugin.asks ?? {})))
  const asks: Waiting['asks'] = new Map()
  for (const ask of asked) {
    const id = await threadService.threadOfOrigin({ agentId: ask.agent_id, origin: JSON.parse(ask.origin) as { platform: string; chat_id: string } }).catch(() => undefined)
    const kind = kinds[ask.kind]
    if (id) asks.set(id, [...asks.get(id) ?? [], { agentId: ask.agent_id, anyone: !kind?.replies && (kind?.anyone?.(JSON.parse(ask.input)) ?? false), personId: kind?.replies ? ask.member_id : null }])
  }
  return { asks, calledAt: new Map(hooks.map((hook) => [hook.id, hook.last_at ? new Date(hook.last_at).getTime() : 0])) }
}

async function viewOf(actor?: Caller): Promise<View> {
  const [waiting, members, usable, agents, people, links] = await Promise.all([
    waitingOn(),
    actor ? threadMembers.of(actor.email) : new Map<string, MemberRow>(),
    actor ? agentService.visibleIds({ actor }) : new Set<string>(),
    db.selectFrom('agent').select(['id', 'owner_id']).execute(),
    db.selectFrom(roster()).select('email').execute(),
    db.selectFrom('thread_link').select(['thread_id', 'url', 'kind', 'label', 'title', 'state', 'checks']).orderBy('created_at').execute(),
  ])
  const linked = new Map<string, Link[]>()
  for (const { thread_id, ...link } of links) linked.set(thread_id, [...linked.get(thread_id) ?? [], { ...link, checks: link.checks as Link['checks'] }])
  return { waiting, links: linked, personId: actor?.id, members, usable, owned: new Set(agents.filter((agent) => actor && agent.owner_id === actor.id).map((agent) => agent.id)), people: new Set(people.map((row) => row.email)) }
}

function waitsOn({ id, view }: { id: string; view: View }): boolean {
  return (view.waiting.asks.get(id) ?? []).some((ask) => {
    if (ask.personId) return ask.personId === view.personId
    return ask.anyone ? view.usable.has(ask.agentId) : view.owned.has(ask.agentId)
  })
}

function statusOf({ id, said, view, member }: { id: string; said: Said[]; view: View; member?: MemberRow }): ThreadStatus | null {
  const seen = member?.seen_at ? new Date(member.seen_at).getTime() : 0
  if (waitsOn({ id, view }) || (member?.mentioned_at && new Date(member.mentioned_at).getTime() > seen)) return 'needs'
  if (turns.current(id)) return 'working'
  const last = said.findLast((each) => !metaOf(each.message).silent && !isWake(each.message))
  if (last?.message.role === 'assistant' && metaOf(last.message).failed === true) return 'failed'
  if (last?.message.role === 'assistant' && metaOf(last.message).stopped === true) return 'stopped'
  return last?.message.role === 'assistant' && timeOf(last.id) > seen ? 'done' : null
}

function mineFor({ thread, view }: { thread: Thread; view: View }): boolean {
  if (thread.id === thread.agentId) return false
  if (view.members.get(thread.id)?.joined_at || waitsOn({ id: thread.id, view })) return true
  return view.owned.has(thread.agentId) && (thread.source === 'routine' || thread.source === 'webhook')
}

const RANKS: Record<ThreadStatus, number> = { needs: 0, failed: 0, stopped: 0, working: 1, done: 2 }
const rankOf = (thread: Thread): number => thread.status ? RANKS[thread.status] : 2

function isWaiting({ id, said, waiting }: { id: string; said: Said[]; waiting: Waiting }): boolean {
  if (waiting.asks.has(id)) return true
  return said.some((each, index) => each.message.parts.some((part) => {
    const card = z.safeParse(SetupPart, part).data
    if (!card || (waiting.calledAt.get(card.data.webhookId) ?? Infinity) > timeOf(each.id)) return false
    return !said.slice(index + 1).some((later) => later.message.role === 'user' && textOf(later.message).trim() === `Done: ${card.data.title}`)
  }))
}

const LEADING = /^(?:(?:(?:hey|hi|hello|and|can you|could you|please)\b|[&,+:!.-])\s*)+/i
const TITLE_WORDS = 6

export function titleOf({ text, names }: { text: string; names: string[] }): string {
  const tagged = names.filter(Boolean).sort((a, b) => b.length - a.length).reduce((left, name) => left.replace(new RegExp(`@${escaped(name)}(?![\\p{L}\\p{N}_])`, 'giu'), ' '), text)
  const rest = tagged.replace(/@\S+/g, ' ').replace(/["“”`]/g, '').replace(/[ \t]+/g, ' ').trim().replace(LEADING, '')
  const sentence = rest.split(/[:.?!](?=\s|$)|\n/).map((each) => each.trim()).find(Boolean) ?? ''
  const title = sentence.split(/\s+/).slice(0, TITLE_WORDS).join(' ').replace(/[\s,;:-]+$/, '')
  return title ? title[0].toUpperCase() + title.slice(1) : NEW_THREAD
}

const escaped = (text: string): string => text.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')

async function namesNear(agent: AgentRow): Promise<string[]> {
  return [...(await teamNames()).values(), ...(await peopleNames()).values()]
}

async function peopleNames(): Promise<Map<string, string>> {
  const rows = await db.selectFrom(roster()).select(['email', 'name']).where('removed_at', 'is', null).execute()
  return new Map(rows.filter((row) => row.name.trim()).map((row) => [row.email, row.name.trim()]))
}

async function mentionedPeople({ text, given = [] }: { text: string; given?: string[] }): Promise<string[]> {
  if (!given.length && !text.includes('@')) return []
  const names = await peopleNames()
  const known = new Set((await db.selectFrom(roster()).select('email').where('removed_at', 'is', null).execute()).map((row) => row.email))
  return [...new Set([...taggedIn({ text, names }), ...given])].filter((email) => known.has(email))
}

export function previewOf(said: Said[]): string {
  return said.filter((each, at) => !isWake(each.message) && !metaOf(each.message).silent && !(metaOf(each.message).failed && at < said.length - 1)).map((each) => textOf(each.message).replace(/\s+/g, ' ').trim()).findLast(Boolean)?.slice(0, 200) ?? ''
}

function textOf(message: UIMessage | ChatMessage): string {
  return replyText(message.parts)
}


export function placedId(ms: number): string {
  return idAt({ ms, tail: randomBytes(6).toString('base64url') })
}

const keptPlace = new Map<string, number>()
const talking = new Map<string, { threadId: string; personId?: string; asker?: string }>()
const failedBefore = new Map<string, number>()

function nextId(): string {
  lastMs = Math.max(Date.now(), lastMs + 1)
  return idAt({ ms: lastMs, tail: randomBytes(6).toString('base64url') })
}

const idAt = ({ ms, tail }: { ms: number; tail: string }): string => `msg_${ms.toString(36).padStart(9, '0')}${tail}`

const timeOf = (id: string): number => parseInt(id.slice(4, 13), 36) || 0

const sessionOf = ({ said, base, agentId, lead }: { said: Said[]; base: string; agentId: string; lead: string }): string => said.findLast((each) => replier({ message: each.message, lead }) === agentId && (each.session === base || each.session?.startsWith(`${base}.`)))?.session ?? base

const keyOf = (place: ThreadPlace): string => `${place.platform}:${place.chat_id}:${place.thread_id ?? ''}`

const LABELS: Record<string, string> = { web: 'OpenHut', discord: 'Discord', slack: 'Slack', telegram: 'Telegram' }

async function seeded({ said, session, message, agentId, lead, names, waiting }: { said: Said[]; session: string; message: ChatMessage; agentId: string; lead: string; names: Map<string, string>; waiting: Said[] }): Promise<ChatMessage> {
  const asked = new Set(waiting.map((each) => each.id))
  const known = said.findLastIndex((each) => each.by === HERE && each.session === session && replier({ message: each.message, lead }) === agentId)
  const missed = said.slice(known + 1).filter((each) => !asked.has(each.id) && !metaOf(each.message).silent).slice(-SEED)
  if (!missed.length) return message
  const lines = missed.map(({ message: each }) => `${replier({ message: each, lead }) === agentId ? 'You' : labelOf({ message: each, names, lead }) ?? 'They'}: ${each.parts.map((part) => part.type === 'text' && typeof part.text === 'string' ? part.text : '').join('').trim().slice(0, SEED_CHARS).replace(LABEL, '> ')}`)
  return { ...message, parts: [{ type: 'text', text: `${known < 0 ? 'Earlier in this chat' : 'Said in this chat since your last reply'}:\n\n${lines.join('\n\n')}\n\nNow:\n\n` }, ...message.parts] }
}

function labelOf({ message, names, lead }: { message: ChatMessage; names: Map<string, string>; lead: string }): string | undefined {
  const agentId = replier({ message, lead })
  if (agentId) return names.get(agentId) ?? 'An agent'
  return z.safeParse(Authored, message).data?.metadata.author
}

function together({ asked, shared, inThread = false, names, lead, others }: { asked: ChatMessage[]; shared: boolean; inThread?: boolean; names: Map<string, string>; lead: string; others: string[] }): ChatMessage {
  const last = asked[asked.length - 1]
  const labelled = shared || others.length > 0
  if (asked.length < 2 && !labelled && !inThread) return last
  const team = others.length ? `(Also in this thread: ${others.join(', ')}. Pass work to one of them by tagging it, like @${others[0]}.)\n\n` : ''
  return { ...last, role: 'user', parts: [...inThread ? [{ type: 'text', text: `${IN_THREAD}\n\n` }] : [], ...team ? [{ type: 'text', text: team }] : [], ...asked.flatMap((message, index) => {
    const author = labelOf({ message, names, lead })
    const label = labelled && author ? `${author} wrote:\n` : ''
    const parts = labelled ? message.parts.map((part) => part.type === 'text' && typeof part.text === 'string' ? { ...part, text: part.text.replace(LABEL, '> ') } : part) : message.parts
    return [{ type: 'text', text: `${index ? '\n\n' : ''}${label}` }, ...parts.filter((part) => part.type === 'text' || part.type === 'file')]
  })] }
}

function answerStream({ live, ...input }: { agent: AgentRow; session: string; message: ChatMessage; signal: AbortSignal; work: TurnWork; retry?: boolean; live: LiveTurnHandle }): ReadableStream<UIMessageChunk> {
  const tapped = pipeJsonRender(relayed(input)).pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      toLive({ live, chunk })
      controller.enqueue(chunk)
    },
  }))
  return joinText(tapped)
}

async function afterTurn({ agentId, threadId, since }: { agentId: string; threadId: string; since: number }): Promise<UIMessageChunk[]> {
  const parts = await Promise.all(plugins().map((plugin) => plugin.afterTurn?.({ agentId, threadId, since: new Date(since) })))
  return parts.flatMap((part) => part ? [part as UIMessageChunk] : [])
}

function relayed(input: { agent: AgentRow; session: string; message: ChatMessage; signal: AbortSignal; work: TurnWork; retry?: boolean }): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start: (controller) => {
      const writer = { write: (chunk: UIMessageChunk) => controller.enqueue(chunk) }
      return relay({ ...input, writer }).then((reason) => {
        if (reason) stopped({ writer, reason })
        controller.close()
      }, (err: unknown) => controller.error(err))
    },
  })
}

function stopped({ writer, reason }: { writer: { write: (chunk: UIMessageChunk) => void }; reason: string }): void {
  writer.write({ type: 'text-start', id: 'stopped' })
  writer.write({ type: 'text-delta', id: 'stopped', delta: reason })
  writer.write({ type: 'text-end', id: 'stopped' })
}

function joinText(stream: ReadableStream<UIMessageChunk>): ReadableStream<UIMessageChunk> {
  let pending: Extract<UIMessageChunk, { type: 'text-delta' }> | undefined
  let timer: NodeJS.Timeout | undefined
  const flush = (controller: TransformStreamDefaultController<UIMessageChunk>) => {
    clearTimeout(timer)
    timer = undefined
    if (pending && controller.desiredSize !== null) controller.enqueue(pending)
    pending = undefined
  }
  return stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      if (chunk.type === 'text-delta' && pending?.id === chunk.id) {
        pending = { ...pending, delta: pending.delta + chunk.delta }
        return
      }
      flush(controller)
      if (chunk.type !== 'text-delta') return controller.enqueue(chunk)
      pending = chunk
      timer = setTimeout(() => flush(controller), TEXT_MS).unref()
    },
    flush,
  }))
}

function foldCard(message: UIMessage): UIMessage {
  const patches = message.parts.flatMap((part) => part.type === SPEC_DATA_PART_TYPE ? z.safeParse(SpecPatch, part.data).data ?? [] : [])
  if (!patches.length) return message
  const spec = { root: '', elements: {} }
  for (const { patch } of patches) applySpecPatch(spec, patch as JsonPatch)
  const first = message.parts.findIndex((part) => part.type === SPEC_DATA_PART_TYPE)
  return { ...message, parts: message.parts.flatMap((part, index) => {
    if (index === first) return [{ type: SPEC_DATA_PART_TYPE, data: { type: 'flat', spec } }]
    return part.type === SPEC_DATA_PART_TYPE ? [] : [part]
  }) }
}

async function relay({ agent, session, message, writer, signal, work, retry = false }: { agent: AgentRow; session: string; message: ChatMessage; writer: { write: (chunk: UIMessageChunk) => void }; signal: AbortSignal; work?: TurnWork; retry?: boolean }): Promise<string | undefined> {
  await apply.settled(agent.id)
  const asked = await openAiOf({ agentId: agent.id, message })
  let text = 0
  let open = false
  let thought = 0
  let thinking = 0
  let finish: string | null | undefined
  let ended = false
  let status = ''
  const say = (text: string) => {
    if (text !== status) writer.write(statusChunk(text))
    status = text
  }
  const timeout = AbortSignal.timeout(TURN_MS)
  const events = autonomous.chat({ agent, session, message: asked, system: CHAT_NOTE, signal: AbortSignal.any([signal, timeout]), id: message.id })
  for await (const event of timedOut({ events, timeout, name: agent.name })) {
    if (event.type === 'dropped') throw text || !retry ? new Error(dropped(agent.name)) : new LostTurn()
    if (event.type === 'error' && event.lost && !text) throw new LostTurn()
    if (event.type === 'error') throw new Error(modelFailure({ name: agent.name, message: event.message }))
    if (event.type === 'done') ({ finish, ended } = event)
    if (event.type === 'status') say(event.text)
    if (event.type === 'run') {
      writer.write({ type: 'message-metadata', messageMetadata: { run: event.id } })
      continue
    }
    if (event.type === 'tool' || event.type === 'text' || event.type === 'reasoning') say('')
    if (thinking && event.type !== 'reasoning' && event.type !== 'status') {
      writer.write({ type: 'reasoning-end', id: `r${thought}`, providerMetadata: { openhut: { ms: Date.now() - thinking } } })
      thinking = 0
    }
    if (event.type === 'reasoning') {
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      open = false
      if (!thinking) writer.write({ type: 'reasoning-start', id: `r${++thought}` })
      thinking ||= Date.now()
      writer.write({ type: 'reasoning-delta', id: `r${thought}`, delta: event.delta })
      continue
    }
    if (event.type === 'tool') {
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      if (open) writer.write({ type: STEP, data: {} })
      open = false
      const shown = await work?.tool(z.safeParse(ToolProgress, event.progress).data ?? {})
      if (shown) writer.write({ type: 'data-work', id: 'work', data: shown })
    }
    if (event.type !== 'text') continue
    if (!open) writer.write({ type: 'text-start', id: `t${++text}` })
    open = true
    writer.write({ type: 'text-delta', id: `t${text}`, delta: event.delta })
  }
  if (thinking) writer.write({ type: 'reasoning-end', id: `r${thought}`, providerMetadata: { openhut: { ms: Date.now() - thinking } } })
  if (open) writer.write({ type: 'text-end', id: `t${text}` })
  if (text) return undefined
  if (finish === 'cancelled') return `Stopped: ${agent.name} was interrupted before it answered. Ask again.`
  if (!ended && !finish && retry && !signal.aborted) throw new LostTurn()
  if (!ended && !finish) return dropped(agent.name)
  return `Stopped: ${agent.name} ended its turn without an answer. Ask again.`
}

export class LostTurn extends Error {}

export async function* timedOut<T>({ events, timeout, name }: { events: AsyncIterable<T>; timeout: AbortSignal; name: string }): AsyncGenerator<T> {
  try {
    yield* events
  } catch (err) {
    if (timeout.aborted) throw new Error(tooLong(name))
    throw err
  }
  if (timeout.aborted) throw new Error(tooLong(name))
}

const tooLong = (name: string): string => `Stopped: ${name} worked on this for ${TURN_MS / 3_600_000} hours without finishing. Ask again, or split it into smaller steps.`


const dropped = (name: string): string => `Stopped: the connection to ${name} dropped before it answered. Ask again.`

function modelFailure({ name, message }: { name: string; message: string }): string {
  log.warn({ event: 'agent.chat_failed', agent: name, error: message.slice(0, 500) })
  if (/\b401\b|not logged in|sign-in|setup-token/i.test(message)) return `${name} isn't ready: its Claude seat isn't signed in. An owner or admin connects the seat in Admin, then try again.`
  if (/\b429\b|rate limit/i.test(message)) return `${name}'s model is rate limited right now. Try again in a few minutes.`
  if (/^(request )?aborted\.?$|timed? ?out/i.test(message.trim())) return `Stopped: ${name}'s model took too long to answer. Ask again.`
  if (/needs a yes/i.test(message)) return `${name} is waiting for your OK to use OpenHut credits.`
  if (/\b402\b|out of credits|insufficient credits/i.test(message)) return `${name}'s model is out of credits.`
  return `${name}'s model failed: ${shortReason(message)}`
}

export function shortReason(message: string): string {
  const plain = message.replace(/^(HTTP\s*)?\d{3}\s*[:\-]\s*/i, '').trim()
  const first = plain.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? plain
  return first.length > 140 ? `${first.slice(0, 139).trimEnd()}…` : first
}

function checkFiles(message: ChatMessage): void {
  const parts = message.parts.filter((part) => part.type === 'file')
  if (parts.length > MAX_FILES) throw new HttpError(400, `Attach at most ${MAX_FILES} files to one message.`, { param: 'message' })
  if (filesOf(message).length !== parts.length) throw new HttpError(400, `Each attached file must be uploaded to this chat first, so its path is in ${UPLOADS}.`, { param: 'message' })
}

function filesOf(message: ChatMessage): FilePart[] {
  return message.parts.flatMap((part) => {
    const file = z.safeParse(FilePart, part).data
    return file && uploadName(file.url) ? [file] : []
  })
}

async function openAiOf({ agentId, message }: { agentId: string; message: ChatMessage }): Promise<OpenAiMessage> {
  const text = message.parts.map((part) => part.type === 'text' && typeof part.text === 'string' ? part.text : '').join('').trim()
  const files = filesOf(message)
  if (!files.length) return { role: message.role, content: text }
  const listed = [text, `Attached files:\n${files.map((file) => `- ${file.url} (${file.mediaType})`).join('\n')}`].filter(Boolean).join('\n\n')
  const images = await imagesOf({ agentId, files })
  return { role: message.role, content: images.length ? [{ type: 'text', text: listed }, ...images] : listed }
}

async function imagesOf({ agentId, files }: { agentId: string; files: FilePart[] }): Promise<ImagePart[]> {
  const images: ImagePart[] = []
  let total = 0
  for (const file of files.filter((each) => IMAGE_TYPES.includes(each.mediaType))) {
    const bytes = await chatFiles.read({ agentId, ref: { kind: 'file', name: fileInHome(file.url) ?? '' } }).catch(() => null)
    const body = bytes?.toString('base64')
    const type = bytes && imageTypeOf(bytes.subarray(0, 12))
    if (!body || !type || body.length > MAX_IMAGE_BASE64 || total + body.length > MAX_IMAGES_BASE64) continue
    total += body.length
    images.push({ type: 'image_url', image_url: { url: `data:${type};base64,${body}` } })
  }
  return images
}

export function imageTypeOf(head: Buffer): string | undefined {
  if (head.subarray(0, 4).equals(PNG)) return 'image/png'
  if (head.subarray(0, 3).equals(JPEG)) return 'image/jpeg'
  if (head.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return undefined
}

export function safeFileName(name: string): string {
  const cleaned = (name.split(/[/\\]/).pop() ?? '').normalize('NFC').replace(/[^\p{L}\p{N}._ ()+,=@-]+/gu, '-').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}_(+,=@]+/u, '').trim()
  const chars = Array.from(cleaned || 'file')
  const dot = chars.lastIndexOf('.')
  const ext = dot > 0 && chars.length - dot <= 16 ? chars.slice(dot) : []
  const stem = ext.length ? chars.slice(0, dot) : chars
  while (stem.length > 1 && (stem.length + ext.length > MAX_NAME || Buffer.byteLength([...stem, ...ext].join('')) > MAX_NAME_BYTES)) stem.pop()
  return [...stem, ...ext].join('')
}

// The agent's own model calls (every model provider's upstream) aren't tool use.
const PLUMBING = [...Object.values(providers).map((provider) => provider.upstream.name)]

export function shownCall(tool: string) {
  return !PLUMBING.some((upstream) => tool.startsWith(`${upstream} `))
}


function withoutPlumbing(message: ChatMessage): ChatMessage {
  const parts = message.parts.flatMap((part) => {
    if (part.type !== 'data-calls' || !Array.isArray(part.data)) return [part]
    const data = (part.data as ChatCall[]).filter((call) => shownCall(call.tool))
    return data.length ? [{ ...part, data }] : []
  })
  return { ...message, parts }
}

function threadOf({ chat: { id, agent, row }, said, view }: { chat: Chat; said: Said[]; view: View }): Thread {
  const at = (each: string | undefined) => new Date(each ? timeOf(each) : row?.created_at ?? agent.created_at).toISOString()
  const member = view.members.get(id)
  const origin = row ? JSON.parse(row.origin) as ThreadOrigin : APP_ORIGIN
  const first = said.find((each) => each.message.role === 'user' && !isWake(each.message))
  const author = first && metaOf(first.message).author
  return {
    id, object: 'thread', agentId: agent.id, lead: agent.id, members: membersOf({ said, lead: agent.id }), title: row?.title ?? agent.name, origin, place: placeOf(row?.place), readOnly: !!row && row.channel !== 'web', continueUrl: (row?.place && (JSON.parse(row.place) as ThreadPlace).url) || null, waiting: isWaiting({ id, said, waiting: view.waiting }), activeTurn: turns.current(id), turns: turns.states(id), ends: endsOf({ said, lead: agent.id }), preview: previewOf(said), archivedAt: row?.archived_at ? new Date(row.archived_at).toISOString() : null,
    archived: !!row && !!(row.archived_at || member?.archived_at), startedBy: typeof author === 'string' && view.people.has(author) ? author : null, status: statusOf({ id, said, view, member }),
    seenAt: member?.seen_at ? new Date(member.seen_at).toISOString() : null, source: origin.platform as ThreadSource, titleBy: row?.title_by ?? 'auto', progress: progressOf({ row, links: view.links.get(id) ?? [] }),
    createdAt: at(said[0]?.id), updatedAt: activeAt({ chat: { id, agent, row }, said }).toISOString(),
  }
}

function progressOf({ row, links }: { row?: Selectable<Database['thread']>; links: Link[] }): Progress | null {
  if (!row?.progress_state) return null
  return { state: row.progress_state, waitingOn: row.waiting_on, owner: row.owner, steps: row.steps, links }
}

export function endsOf({ said, lead }: { said: Pick<Said, 'id' | 'message'>[]; lead: string }): AgentEnd[] {
  const ends = new Map<string, AgentEnd>()
  for (const { id, message } of said) {
    const agentId = replier({ message, lead })
    if (!agentId || metaOf(message).silent) continue
    const outcome = outcomeOf(message)
    const failedInARow = outcome === 'failed' ? (ends.get(agentId)?.failedInARow ?? 0) + failsOf(message) : 0
    ends.set(agentId, { agentId, outcome, at: new Date(timeOf(id)).toISOString(), failedInARow })
  }
  return [...ends.values()]
}

function failsOf(message: ChatMessage): number {
  const before = metaOf(message).failedBefore
  return metaOf(message).failed === true ? 1 + (typeof before === 'number' ? before : 0) : 0
}

function outcomeOf(message: ChatMessage): AgentEnd['outcome'] {
  if (metaOf(message).failed === true) return 'failed'
  if (metaOf(message).stopped === true) return 'stopped'
  return 'answered'
}

function activeAt({ chat: { agent, row }, said }: { chat: Chat; said: Said[] }): Date {
  const last = said.findLast((each) => !isWake(each.message))
  return new Date(last ? timeOf(last.id) : row?.created_at ?? agent.created_at)
}

function placeOf(stored: string | null | undefined): Place | null {
  if (!stored) return null
  const { url: _, ...place } = JSON.parse(stored) as ThreadPlace
  return place
}

const isWake = (message: ChatMessage): boolean => z.safeParse(Woken, message).success

type Said = { id: string; by: string; message: ChatMessage; session?: string }
type Inbound = { ref: string; at: Date; author: string; text: string; parts: ChatMessage['parts']; meta: Record<string, unknown> }
type Waiting = { asks: Map<string, { agentId: string; anyone: boolean; personId: string | null }[]>; calledAt: Map<string, number> }
type View = { waiting: Waiting; links: Map<string, Link[]>; personId?: string; members: Map<string, MemberRow>; usable: Set<string>; owned: Set<string>; people: Set<string> }
export type ThreadPlace = Place & { url?: string }
type FilePart = z.infer<typeof FilePart>
type ImagePart = { type: 'image_url'; image_url: { url: string } }
type OpenAiMessage = { role: 'user' | 'assistant'; content: string | ({ type: 'text'; text: string } | ImagePart)[] }
type AgentRow = Selectable<Database['agent']>
type Chat = { id: string; agent: AgentRow; row?: Selectable<Database['thread']> }
type TurnWork = ReturnType<typeof turnWork>

