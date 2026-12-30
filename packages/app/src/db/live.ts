import { useSyncExternalStore } from 'react'
import * as z from 'zod/mini'
import { LIVE_BEAT_MS, LiveEvent } from '@openhut/common/live.ts'
import type { Me } from '@openhut/common/team/team.ts'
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
import { ADMIN_KEY, botEventsKey, botKey, botToolsKey, connectionToolsKey, CREDITS_KEY, GITHUB_APP_KEY, INSTALL_SETTINGS_KEY, ME_KEY, MEMORY_KEY, SEAT_USAGE_KEY, SKILL_KEY, threadKey, UPDATES_KEY, USAGE_KEY } from '@/lib/query-keys'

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
  admin: [UPDATES_KEY, ADMIN_KEY, SEAT_USAGE_KEY],
  person: [ME_KEY],
  webhook: [['webhook-setup']],
  agent_key: [['bot-secrets']],
  settings: [INSTALL_SETTINGS_KEY, ME_KEY],
  github_app: [GITHUB_APP_KEY],
}
const MANY = 8
const GIVE_UP = [4401, 4403, 4404]
const SILENT_MS = LIVE_BEAT_MS * 2.5
const CHECK_MS = 10_000
const FLUSH_MS = 250
const LOST_MS = 5000
const FIRST_WAIT_MS = 1000
const MAX_WAIT_MS = 10_000
const MAX_WAIT_UNHEARD_MS = 300_000

const link = { lost: false, timer: undefined as ReturnType<typeof setTimeout> | undefined, watchers: new Set<() => void>() }

function linkUp(up: boolean): void {
  const tell = (lost: boolean) => {
    link.timer = undefined
    if (lost === link.lost) return
    link.lost = lost
    link.watchers.forEach((watcher) => watcher())
  }
  if (up) {
    clearTimeout(link.timer)
    return tell(false)
  }
  if (!link.lost) link.timer ??= setTimeout(() => tell(true), LOST_MS)
}

export function useLinkLost(): boolean {
  return useSyncExternalStore((watcher) => {
    link.watchers.add(watcher)
    return () => link.watchers.delete(watcher)
  }, () => link.lost, () => false)
}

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
      if (object === 'agent') for (const queryKey of [botKey(id), botToolsKey(id), botEventsKey(id)]) void client.invalidateQueries({ queryKey })
      if (object === 'connection') void client.invalidateQueries({ queryKey: connectionToolsKey(id) })
    }
    if (object === 'ask') void threads.again()
    if (object === 'settings') void routines.again()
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
        // Opening a chat changes only the person's own unread mark, so its messages aren't loaded again.
        if (event.type === 'thread.seen') return void threads.refresh(event.data.id)
        if (event.type !== 'hello') return change(event.data)
        void client.invalidateQueries({ predicate: ({ queryKey, state }) => queryKey[0] !== 'connect-command' && (follow.heard || state.status === 'error') })
        follow.heard = true
        liveThreads.opened()
        follow.live = true
        linkUp(true)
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
    if (follow.live && code === 4401) void client.invalidateQueries({ queryKey: ME_KEY })
    follow.live = false
    if (GIVE_UP.includes(code)) return linkUp(true)
    if (follow.heard) linkUp(false)
    follow.tries += 1
    const wait = Math.min(follow.heard ? MAX_WAIT_MS : MAX_WAIT_UNHEARD_MS, FIRST_WAIT_MS * 2 ** follow.tries)
    follow.retry = setTimeout(open, Math.random() * wait)
  }

  const leave = () => {
    clearTimeout(follow.retry)
    follow.retry = undefined
    follow.live = false
    follow.heard = false
    linkUp(true)
    const { channel } = follow
    follow.channel = undefined
    channel?.close()
  }

  let person: string | undefined
  client.getQueryCache().subscribe((event) => {
    const answered = event.type === 'updated' && event.action.type === 'success'
    if (answered && !follow.channel && follow.retry && follow.heard) open()
    if (event.query.queryKey[0] !== ME_KEY[0]) return
    if (event.type === 'removed') {
      person = undefined
      return leave()
    }
    if (!answered) return
    const { id } = (event.query.state.data as Me).user
    if (person && person !== id) leave()
    person = id
    if (!follow.channel && !follow.retry) open()
  })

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
  addEventListener('online', wake)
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
