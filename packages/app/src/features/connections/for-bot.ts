import { createContext } from 'react'

export const ForBot = createContext<string | undefined>(undefined)

export function connectedPath({ connectionId, botId }: { connectionId: string; botId?: string }): string {
  return `/connections/${connectionId}?connected=1${botId ? `&for=${encodeURIComponent(botId)}` : ''}`
}

export function firstPicks({ editable, forBot }: { editable: string[]; forBot: string | null }): string[] {
  if (forBot && editable.includes(forBot)) return [forBot]
  return editable.length === 1 ? editable : []
}
