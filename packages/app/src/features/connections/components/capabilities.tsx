import { useQueries, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { ArrowRight01Icon, ArrowUpRight01Icon, Edit02Icon, ViewIcon } from '@hugeicons/core-free-icons'
import { AgentTool, type Connection, type ConnectionTool, type Permission } from '@openhut/common/connections/connection.ts'
import { List } from '@openhut/common/api.ts'
import type { OpenHutAgent } from '@/lib/openhut'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Glyph } from '@/components/glyph'
import { I, Section } from '@/components/kit'
import { request } from '@/lib/api-client'
import { agentConnectionToolsKey } from '@/lib/query-keys'
import { useGrants } from '@/lib/queries/grants'
import { useConnectionTools, useSetToolPermission } from '@/lib/queries/connections'
import { PermissionPicker } from '@/features/connections/components/permissions'
import { toastError } from '@/lib/toast'

const AGENT_TOOLS = List(AgentTool)
const REPOS = z.object({ data: z.array(z.string()), manageUrl: z.optional(z.string()) })
const KINDS = [
  { key: 'read', label: 'Read', icon: ViewIcon, hue: 'text-hue-blue' },
  { key: 'write', label: 'Write', icon: Edit02Icon, hue: 'text-hue-amber' },
] as const
const BOX = 'flex flex-col overflow-hidden rounded-lg border border-hair [&>*+*]:border-t [&>*+*]:border-hair'
const ROW = 'flex h-10 min-w-0 items-center gap-2.5 px-3'

export function Capabilities({ connection, agents }: { connection: Connection; agents: OpenHutAgent[] }) {
  const tools = useConnectionTools(connection)
  const grants = useGrants({ connectionId: connection.id })
  const granted = agents.filter((agent) => grants.data?.some((grant) => grant.agentId === agent.id))
  const perAgent = useQueries({
    queries: granted.map((agent) => ({
      queryKey: agentConnectionToolsKey({ agentId: agent.id, connectionId: connection.id }),
      queryFn: () => request({ schema: AGENT_TOOLS, of: agent.id, path: `/api/agent-tools?${new URLSearchParams({ agentId: agent.id, connectionId: connection.id })}` }).then((page) => page.data),
    })),
  })
  const set = useSetToolPermission()
  const editable = granted.filter((agent) => agent.canEdit)
  const shown = (tools.data ?? []).filter((tool) => tool.kind !== 'catch_all')
  if (tools.isPending) return <Section title="What agents can do"><span className="h-20 animate-pulse rounded-lg bg-soft" /></Section>
  if (!shown.length) return null
  const permissionOf = (names: string[]): Permission | undefined => {
    const seen = new Set(perAgent.flatMap((query) => (query.data ?? []).filter((tool) => names.includes(tool.name)).map((tool) => tool.permission)))
    return seen.size === 1 ? [...seen][0] : undefined
  }
  const pick = (names: string[]) => (permission: Permission) => {
    for (const agent of editable) set.mutate({ agentId: agent.id, connectionId: connection.id, tools: names, permission }, { onError: toastError })
  }
  const off = !editable.length
  return <Section title="What agents can do" action={off && <span className="font-normal text-mute">Give an agent access first</span>}>
    <div className={BOX}>
      {KINDS.map((kind) => {
        const members = shown.filter((tool) => (tool.group === 'read') === (kind.key === 'read'))
        return members.length > 0 && <Kind key={kind.key} kind={kind} members={members} permissionOf={permissionOf} pick={pick} off={off} />
      })}
    </div>
  </Section>
}

function Kind({ kind, members, permissionOf, pick, off }: { kind: (typeof KINDS)[number]; members: ConnectionTool[]; permissionOf: (names: string[]) => Permission | undefined; pick: (names: string[]) => (permission: Permission) => void; off: boolean }) {
  return <Collapsible>
    <div className={ROW}>
      <CollapsibleTrigger className="group/kind flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left">
        <I icon={ArrowRight01Icon} size={14} className="text-mute [transition:transform_.15s] group-data-panel-open/kind:rotate-90" />
        <I icon={kind.icon} size={16} className={kind.hue} />
        <span className="text-[13.5px] text-ink">{kind.label}</span>
        <span className="text-[12.5px] text-mute">{members.length} actions</span>
      </CollapsibleTrigger>
      <PermissionPicker value={permissionOf(members.map((tool) => tool.name))} label={`${kind.label}: all`} disabled={off} onPick={pick(members.map((tool) => tool.name))} />
    </div>
    <CollapsibleContent>
      <div className="max-h-[248px] overflow-y-auto border-t border-hair bg-tint py-1">
        {members.map((tool) => <div key={tool.name} className="flex h-8 min-w-0 items-center gap-3 pr-3 pl-[60px]">
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-body" title={tool.description}>{tool.label}</span>
          <PermissionPicker compact value={permissionOf([tool.name])} label={tool.label} disabled={off} onPick={pick([tool.name])} />
        </div>)}
      </div>
    </CollapsibleContent>
  </Collapsible>
}

export function Repositories({ connection }: { connection: Connection }) {
  const repos = useQuery({ queryKey: ['connection-repositories', connection.id], queryFn: () => request({ schema: REPOS, path: `/api/connections/${encodeURIComponent(connection.id)}/repositories` }) })
  const owner = connection.account.split(' · ')[0]
  return <Section title="Repositories" action={repos.data && <span className="flex items-center gap-3 font-normal text-mute">{repos.data.data.length}{repos.data.manageUrl && <a href={repos.data.manageUrl} target="_blank" rel="noreferrer" className="text-ink underline-offset-2 hover:underline">Manage on GitHub ↗</a>}</span>}>
    {repos.isPending ? <span className="h-20 animate-pulse rounded-lg bg-soft" />
      : repos.error ? <p className="m-0 text-[12.5px] text-mute">{repos.error.message}</p>
      : <div className={`${BOX} max-h-[202px] overflow-y-auto`}>
        {repos.data.data.map((name) => <a key={name} href={`https://github.com/${owner}/${name}`} target="_blank" rel="noreferrer" className={`${ROW} group/repo shrink-0 text-ink no-underline hover:bg-hover`}>
          <Glyph name="github" size={16} />
          <span className="min-w-0 flex-1 truncate text-[13.5px]">{name}</span>
          <I icon={ArrowUpRight01Icon} size={14} className="text-mute opacity-0 group-hover/repo:opacity-100" />
        </a>)}
      </div>}
  </Section>
}
