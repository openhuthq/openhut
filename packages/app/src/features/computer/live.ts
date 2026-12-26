import { useEffect, useRef, useState } from 'react'
import { openChannel, type Channel } from '../../lib/live-socket.ts'

const RETRY_MS = 3000
const ACTIONS_SHOWN = 12
const BUSY_MS = 15_000
const BEAT_MS = 10_000

export type Action = { action: string; url: string; at: number }
export type ScreenState = 'wake' | 'load' | 'live' | 'fail'
export type ScreenFatal = { code: number; reason: string }

export function useLive(botId: string, { open = false, onCreditsOut }: { open?: boolean; onCreditsOut?: () => void } = {}) {
  const [liveUrl, setLiveUrl] = useState<string>()
  const [url, setUrl] = useState('')
  const [held, setHeld] = useState(false)
  const [mine, setMine] = useState(false)
  const [actions, setActions] = useState<Action[]>([])
  const [error, setError] = useState<string>()
  const [fatal, setFatal] = useState<ScreenFatal>()
  const [busy, setBusy] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const channel = useRef<Channel>(undefined)
  const seenAt = useRef(0)
  const beatAt = useRef(0)
  const creditsOut = useRef(onCreditsOut)
  creditsOut.current = onCreditsOut
  useEffect(() => {
    const check = setInterval(() => setBusy(Date.now() - seenAt.current < BUSY_MS), 1000)
    return () => clearInterval(check)
  }, [])
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const pending = new Map<string, Omit<Action, 'at'>>()
    setFatal(undefined)
    setError(undefined)
    setLiveUrl(undefined)
    const seen = () => {
      seenAt.current = Date.now()
      setBusy(true)
    }
    const connect = () => {
      channel.current = openChannel({
        path: `/api/bots/${encodeURIComponent(botId)}/computer${open ? '?open=1' : ''}`,
        onLine: (line) => {
          const message = parse(line)
          if (!message) return
          if (message.type === 'live' && typeof message.url === 'string') setLiveUrl(message.url)
          if (message.type === 'hold') {
            const hold = holdOf(message)
            setHeld(hold.held)
            setMine(hold.mine)
          }
          if (message.type === 'closed') {
            seenAt.current = 0
            setBusy(false)
            setLiveUrl(undefined)
          }
          if (message.type === 'command') {
            seen()
            if (typeof message.url === 'string' && message.url) setUrl(message.url)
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
          setLiveUrl(undefined)
          if (isFatalScreenClose(code)) {
            setFatal({ code, reason: reason || 'Couldn\'t open the bot\'s browser.' })
            if (code === 4402) creditsOut.current?.()
            return
          }
          if (code >= 4000) setError(reason || 'Couldn\'t open the bot\'s computer. Close this and open it again.')
          else if (!stopped) retry = setTimeout(connect, RETRY_MS)
        },
      })
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(retry)
      channel.current?.close()
    }
  }, [botId, open, retryNonce])
  const send = (message: object) => channel.current?.send(JSON.stringify(message))
  const input = () => {
    if (Date.now() - beatAt.current < BEAT_MS) return false
    beatAt.current = Date.now()
    send({ type: 'input' })
    return true
  }
  const retry = () => setRetryNonce((count) => count + 1)
  return { liveUrl, busy, url, held, mine, actions, error, fatal, retry, hold: (on: boolean) => send({ type: 'hold', held: on }), input }
}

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

function parse(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : undefined
  } catch {
    return undefined
  }
}
