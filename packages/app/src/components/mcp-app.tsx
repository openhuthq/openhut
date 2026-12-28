import { ComputerTerminal01Icon } from '@hugeicons/core-free-icons'
import type { McpScope } from '@openhut/common/team/mcp.ts'
import { Glyph } from '@/components/glyph'
import { Check } from '@/components/rows'
import { I } from '@/components/ui/icon'
import type { BrandName } from '@/config/brand-icons'

type App = { name: string; host: string | null }

const LOCAL: [RegExp, BrandName][] = [[/^t3(?:[ -]?code)?\b/i, 't3code'], [/^claude\b/i, 'claude'], [/^codex\b/i, 'codex'], [/^cursor\b/i, 'cursor'], [/^gemini\b/i, 'gemini'], [/^windsurf\b/i, 'windsurf'], [/^zed\b/i, 'zed'], [/copilot|^visual studio code/i, 'copilot']]
const HOSTS: Record<string, BrandName> = { 'claude.ai': 'claude', 'claude.com': 'claude', 'chatgpt.com': 'openai' }

export const MCP_SCOPES: Record<McpScope, { long: string; short: string }> = {
  read: { long: 'See your apps, bots, chats, connections, costs and teammates', short: 'see' },
  app_data: { long: 'Replace your private data in apps you own', short: 'save snapshots' },
  deploy: { long: 'Create and deploy apps', short: 'deploy apps' },
  chat: { long: 'Chat with your bots and give them work', short: 'chat' },
  manage: { long: 'Create and change bots, and add connections', short: 'build' },
  memory_read: { long: 'Search organization Memory', short: 'read Memory' },
  memory_write: { long: 'Update organization Memory', short: 'edit Memory' },
  apps: { long: 'Use the connections your bots can use', short: 'use connections' },
  feedback: { long: 'Send product feedback to the OpenHut team', short: 'send feedback' },
}

export function McpAppIcon({ app: { name, host }, size }: { app: App; size: number }) {
  const brand = host ? HOSTS[host] : LOCAL.find(([pattern]) => pattern.test(name))?.[1]
  return brand ? <Glyph name={brand} size={size} /> : <I icon={ComputerTerminal01Icon} size={size} className="text-hue-slate" />
}

export function McpScopes({ offered, picked, disabled = false, onPick }: { offered: McpScope[]; picked: McpScope[]; disabled?: boolean; onPick: (scopes: McpScope[]) => void }) {
  return <div className="-mx-2 flex flex-col">{offered.map((scope) => <Check key={scope} checked={picked.includes(scope)} disabled={disabled || scope === 'read'} onChange={() => onPick(picked.includes(scope) ? picked.filter((each) => each !== scope) : [...picked, scope])}>
    <span className="min-w-0 text-sm">{MCP_SCOPES[scope].long}</span>
  </Check>)}</div>
}
