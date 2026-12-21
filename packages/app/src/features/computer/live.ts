import { useEffect, useRef, useState } from 'react'
import { openChannel, type Channel } from '../../lib/live-socket.ts'

const RETRY_MS = 3000
const ACTIONS_SHOWN = 12
const BUSY_MS = 15_000
const BEAT_MS = 10_000

export type Action = { action: string; url: string; at: number }

export function useLive(botId: string) {
  const [state, setState] = useState<'connecting' | 'live' | 'closed'>('connecting')
  const [page, setPage] = useState({ url: '', title: '' })
  const [held, setHeld] = useState(false)
  const [mine, setMine] = useState(false)
  const [actions, setActions] = useState<Action[]>([])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const channel = useRef<Channel>(undefined)
  const seenAt = useRef(0)
  const beatAt = useRef(0)
  useEffect(() => {
    const check = setInterval(() => setBusy(Date.now() - seenAt.current < BUSY_MS), 1000)
    return () => clearInterval(check)
  }, [])
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const pending = new Map<string, Omit<Action, 'at'>>()
    const seen = () => {
      seenAt.current = Date.now()
      setBusy(true)
    }
    const connect = () => {
      channel.current = openChannel({
        path: `/api/bots/${encodeURIComponent(botId)}/computer`,
        onLine: (line) => {
          const message = parse(line)
          if (!message) return
          if (message.type !== 'closed') setState('live')
          if (message.type === 'tabs') setPage(activeTab(message.tabs))
          if (message.type === 'url' && typeof message.url === 'string') setPage((known) => ({ ...known, url: message.url as string }))
          if (message.type === 'hold') {
            const hold = holdOf(message)
            setHeld(hold.held)
            setMine(hold.mine)
          }
          if (message.type === 'closed') {
            seenAt.current = 0
            setBusy(false)
            setState('closed')
          }
          if (message.type === 'command') {
            seen()
            if (typeof message.action === 'string') pending.set(String(message.id), { action: message.action, url: typeof message.url === 'string' ? message.url : '' })
          }
          if (message.type === 'result') {
            const action = pending.get(String(message.id))
            pending.delete(String(message.id))
            if (action) setActions((known) => [{ ...action, at: Date.now() }, ...known].slice(0, ACTIONS_SHOWN))
          }
        },
        onClose: (code, reason) => {
          channel.current = undefined
          setHeld(false)
          setMine(false)
          setState('connecting')
          if (code >= 4000) {
            setState('closed')
            setError(reason || 'Couldn\'t open the bot\'s computer. Close this and open it again.')
          } else if (!stopped) retry = setTimeout(connect, RETRY_MS)
        },
      })
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(retry)
      channel.current?.close()
    }
  }, [botId])
  const send = (message: object) => channel.current?.send(JSON.stringify(message))
  const input = () => {
    if (Date.now() - beatAt.current < BEAT_MS) return
    beatAt.current = Date.now()
    send({ type: 'input' })
  }
  return { state, busy, page, held, mine, actions, error, hold: (on: boolean) => send({ type: 'hold', held: on }), input }
}

export type ScreenState = 'wake' | 'load' | 'live' | 'fail'
export type ScreenFatal = { code: number; reason: string }

export function isFatalScreenClose(code: number): boolean {
  return code >= 4400 && code < 4500
}

export function screenStateOf({ up, failed, fatal, asleep, slow }: { up: boolean; failed: boolean; fatal?: ScreenFatal; asleep: boolean; slow: boolean }): ScreenState {
  if (up) return 'live'
  if (failed || fatal) return 'fail'
  return asleep || slow ? 'wake' : 'load'
}

export function holdOf(message: Record<string, unknown>) {
  const held = message.held === true
  return { held, mine: typeof message.mine === 'boolean' ? message.mine : held }
}

export function isPaste(event: { key: string; metaKey: boolean; ctrlKey: boolean }) {
  return (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v'
}

function parse(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : undefined
  } catch {
    return undefined
  }
}

function activeTab(tabs: unknown): { url: string; title: string } {
  const list = Array.isArray(tabs) ? tabs.map((tab: unknown) => (typeof tab === 'object' && tab !== null ? Object.fromEntries(Object.entries(tab)) : {})) : []
  const tab = list.find((each) => each.active === true) ?? list[0]
  return { url: typeof tab?.url === 'string' ? tab.url : '', title: typeof tab?.title === 'string' ? tab.title : '' }
}
