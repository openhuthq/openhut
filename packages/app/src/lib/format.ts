import { clockOf } from '@openhut/common/routines/schedule.ts'

export const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function ago(iso: string, now = Date.now()) {
  const seconds = Math.max(1, Math.round((now - Date.parse(iso)) / 1000))
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  const days = Math.floor(seconds / 86400)
  if (days < 7) return `${days}d`
  if (days < 30) return `${Math.floor(days / 7)}w`
  return `${Math.floor(days / 30)}mo`
}

export const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export const longDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function personName(email: string): string {
  const first = (email.split('@')[0] ?? '').split(/[._+-]/)[0] ?? ''
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export function skillTitle(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim().replace(/\b(ai|api|ci|cv|i|mcp|pdf|pr|qa|seo|ui|url|ux|x)\b/g, (short) => short.toUpperCase())
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function initialsOf({ name, count = 2 }: { name: string; count?: number }): string {
  const firsts = name.split(/[\s@._-]+/).flatMap((word) => /[\p{L}\p{N}]/u.exec(word)?.[0] ?? [])
  return firsts.slice(0, count).join('').toUpperCase() || '?'
}

export function sizeOf(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`
}

const resetDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

export function resetLabel(iso: string, now = new Date()) {
  const at = new Date(iso)
  const day = at.toDateString() === now.toDateString() ? 'today' : resetDay.format(at)
  return `Resets ${day} at ${clockOf(at)}`
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function dollars(value: number): string {
  if (value > 0 && value < 0.01) return '<$0.01'
  return usd.format(Math.max(0, value))
}

export function runtime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  const s = seconds % 60
  return [h && `${h.toLocaleString('en')}h`, m && `${m}m`, !h && s && `${s}s`].filter(Boolean).join(' ') || '0s'
}
