import * as z from 'zod/mini'
import { LIVE_BEAT_MS, LiveEvent } from '@openhut/common/live.ts'
import { openChannel, type Channel } from '@/lib/live-socket'
import { liveThreads, ThreadEvent, type LiveBotBoard } from '@/db/presence'
import { asks } from '@/db/asks'
import { bots } from '@/db/bots'
import { client } from '@/db/client'
import { computers } from '@/db/computers'
import { connections, grants } from '@/db/connections'
import { providers } from '@/db/models'
import { people } from '@/db/people'
import { routines } from '@/db/routines'
import { threads } from '@/db/threads'
import { webhooks } from '@/db/webhooks'
import { onWaking, waking } from '@/lib/waking'
import { botKey, CREDITS_KEY, MEMORY_KEY, SKILL_KEY, threadKey, UPDATES_KEY, USAGE_KEY } from '@/lib/query-keys'

type Followed = { refresh: (id: string) => unknown; again: () => unknown }

const STORES: Record<string, Followed> = { agent: bots, thread: threads, ask: asks, connection: connections, grant: grants, provider: providers, person: people, computer: computers, routine: routines, webhook: webhooks }
const QUERIES: Record<string, string[][]> = {
  credits: [CREDITS_KEY, USAGE_KEY],
  run: [USAGE_KEY],
  thread: [['briefings']],
  skill: [['skills'], SKILL_KEY],
  channel: [['channels']],
  invite: [['invites']],
  template: [['templates']],
  team_app: [['team-apps'], ['artifacts']],
  artifact: [['artifacts']],
  memory: [MEMORY_KEY],
  admin: [UPDATES_KEY],
}
const MANY = 8
const GIVE_UP = [4401, 4403, 4404]
const SILENT_MS = LIVE_BEAT_MS * 2.5
const CHECK_MS = 10_000
const FLUSH_MS = 250
const FIRST_WAIT_MS = 1000
const MAX_WAIT_MS = 30_000
const MAX_WAIT_UNHEARD_MS = 300_000

export function followEvents(): void {
  const follow: { channel?: Channel; retry?: ReturnType<typeof setTimeout>; heardAt: number; heard: boolean; live: boolean; tries: number } = { heardAt: 0, heard: false, live: false, tries: 0 }
  const changed = new Map<string, Set<string>>()
  let flush: ReturnType<typeof setTimeout> | undefined
  liveThreads.connect({
    send: (message) => follow.channel?.send(JSON.stringify(message)),
    refetch: (thread) => client.invalidateQueries({ queryKey: threadKey(thread) }),
  })

  const reread = ({ object, ids }: { object: string; ids: Set<string> }) => {
    const store = STORES[object]
    for (const queryKey of QUERIES[object] ?? []) void client.invalidateQueries({ queryKey })
    for (const id of ids) {
      if (object === 'thread') {
        void client.invalidateQueries({ queryKey: threadKey(id) })
        void client.invalidateQueries({ queryKey: ['history', id] })
      }
      if (object === 'agent') void client.invalidateQueries({ queryKey: botKey(id) })
    }
    if (object === 'ask') void threads.again()
    if (ids.size > MANY) void store?.again()
    else for (const id of ids) void store?.refresh(id)
  }

  const change = ({ object, id }: { object: string; id: string }) => {
    changed.set(object, (changed.get(object) ?? new Set()).add(id))
    flush ??= setTimeout(() => {
      flush = undefined
      const due = [...changed]
      changed.clear()
      for (const [each, ids] of due) reread({ object: each, ids })
    }, FLUSH_MS)
  }

  const open = () => {
    clearTimeout(follow.retry)
    follow.retry = undefined
    follow.heardAt = Date.now()
    const channel: Channel = openChannel({
      path: '/api/events',
      onLine: (line) => {
        follow.heardAt = Date.now()
        const message = parsed(line)
        const live = z.safeParse(ThreadEvent, message).data
        if (live?.type === 'agents') syncBots(live.agents)
        if (live) return liveThreads.receive(live)
        const event = z.safeParse(LiveEvent, message).data
        if (!event) return
        if (event.type === 'beat') return channel.send('beat')
        if (event.type !== 'hello') return change(event.data)
        if (follow.heard) void client.invalidateQueries()
        follow.heard = true
        liveThreads.opened()
        follow.live = true
        follow.tries = 0
      },
      onClose: (code) => {
        if (follow.channel === channel) drop(code)
      },
    })
    follow.channel = channel
  }

  const drop = (code: number) => {
    follow.channel = undefined
    if (follow.live) {
      void client.invalidateQueries({ queryKey: UPDATES_KEY })
      void bots.again()
    }
    follow.live = false
    if (GIVE_UP.includes(code)) return
    follow.tries += 1
    const wait = Math.min(follow.heard ? MAX_WAIT_MS : MAX_WAIT_UNHEARD_MS, FIRST_WAIT_MS * 2 ** follow.tries)
    follow.retry = setTimeout(open, Math.random() * wait)
  }

  const check = () => {
    if (!follow.channel || Date.now() - follow.heardAt <= SILENT_MS) return
    follow.channel.close()
    drop(1006)
  }

  const wake = () => {
    if (document.visibilityState !== 'visible') return
    liveThreads.refresh()
    check()
    if (!follow.channel && follow.retry && follow.heard) open()
  }

  let asleep = false
  onWaking(() => {
    const was = asleep
    asleep = waking() !== null
    if (was && !asleep && !follow.channel) open()
  })

  open()
  setInterval(check, CHECK_MS)
  document.addEventListener('visibilitychange', wake)
}

function syncBots(boards: LiveBotBoard[]): void {
  const known = new Map(bots.read()?.map((bot) => [bot.id, bot]))
  for (const { id, status, health } of boards) {
    const bot = known.get(id)
    if (!bot || (bot.status === status && bot.health === health)) continue
    void bots.seen({ ...bot, status, health })
    void client.invalidateQueries({ queryKey: botKey(id), exact: true })
  }
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}
