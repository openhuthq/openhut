import { createContext } from 'react'

export const ForAgent = createContext<string | undefined>(undefined)

export function connectedPath({ connectionId, agentId }: { connectionId: string; agentId?: string }): string {
  return `/connections/${connectionId}?connected=1${agentId ? `&for=${encodeURIComponent(agentId)}` : ''}`
}

export function firstPicks({ editable, forAgent }: { editable: string[]; forAgent: string | null }): string[] {
  return forAgent && editable.includes(forAgent) ? [forAgent] : editable.slice(0, 1)
}
