import { useSyncExternalStore } from 'react'

export type TeamTemplate = { id: string; name: string; face: string; summary: string; instructions: string; needs: string[]; by: string; at: string }

const KEY = 'openhut.team-templates'
const listeners = new Set<() => void>()
let cached: { raw: string | null; list: TeamTemplate[] } = { raw: null, list: [] }

function read(): TeamTemplate[] {
  let raw: string | null = null
  try { raw = localStorage.getItem(KEY) } catch { return cached.list }
  if (raw === cached.raw) return cached.list
  try { cached = { raw, list: raw ? JSON.parse(raw) as TeamTemplate[] : [] } } catch { cached = { raw, list: [] } }
  return cached.list
}

export function saveTeamTemplate(template: TeamTemplate): void {
  const list = [template, ...read().filter((each) => each.id !== template.id)]
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { return }
  listeners.forEach((listener) => listener())
}

export function useTeamTemplates(): TeamTemplate[] {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, read)
}
