import { authoritative } from '@/lib/grant-list'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { ArrowRight01Icon, Cancel01Icon, Edit02Icon, ViewIcon } from '@hugeicons/core-free-icons'
import { BotTool, Connection, type ConnectionTool, type Permission } from '@openhut/common/connections/connection.ts'
import { List } from '@openhut/common/api.ts'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Glyph } from '@/components/glyph'
import { Button } from '@/components/ui/button'
import { I, MenuCard, Section } from '@/components/kit'
import { DropdownMenu, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { request } from '@/lib/api-client'
import { botConnectionToolsKey, CONNECTIONS_KEY } from '@/lib/query-keys'
import { useConnectionTools, useSetToolPermission } from '@/lib/queries/connections'
import { PermissionPicker } from '@/features/connections/components/permissions'
import { useAccessChanges } from '@/lib/queries/access-changes'
import { Feedback } from '@/components/feedback'

const BOT_TOOLS = List(BotTool)
const REPOS = z.object({ data: z.array(z.string()), available: z.array(z.string()), manageUrl: z.optional(z.string()) })
const KINDS = [
  { key: 'read', label: 'Read', icon: ViewIcon, hue: 'text-hue-blue' },
  { key: 'write', label: 'Write', icon: Edit02Icon, hue: 'text-hue-amber' },
] as const
const BOX = 'flex flex-col overflow-hidden rounded-lg border border-hair [&>*+*]:border-t [&>*+*]:border-hair'
const ROW = 'flex h-10 min-w-0 items-center gap-2.5 px-2.5'

type Scope = { id: string; name: string; canEdit: boolean }[]

export function Capabilities({ disabled, connection, bots: granted, marked, title = 'What bots can do' }: { disabled?: boolean; connection: Connection; bots: Scope; marked?: string; title?: string }) {
  const tools = useConnectionTools(connection)
  const perBot = useQueries({
    queries: granted.map((bot) => ({
      queryKey: botConnectionToolsKey({ agentId: bot.id, connectionId: connection.id }),
      queryFn: () => request({ schema: BOT_TOOLS, of: bot.id, path: `/api/tool-rules?${new URLSearchParams({ agentId: bot.id, connectionId: connection.id })}` }).then((page) => page.data),
    })),
  })
  const set = useSetToolPermission()
  const { changes, save } = useAccessChanges()
  const editable = granted.filter((bot) => bot.canEdit)
  const local = changes.filter((change) => change.connectionId === connection.id && change.kind === 'permissions' && editable.some(({ id }) => id === change.agent.id))
  const failed = local.filter((change) => !change.pending)
  const shown = (tools.data ?? []).filter((tool) => tool.kind !== 'catch_all')
  if (tools.isPending) return <Section flush title={title}><span className="h-20 animate-pulse rounded-lg bg-soft" /></Section>
  if (!shown.length) return null
  // Connection tools are named as bots call them (github_git_read); permissions are kept under the app's own name (git_read).
  const plain = (names: string[]) => names.map((name) => name.startsWith(`${connection.kind}_`) ? name.slice(connection.kind.length + 1) : name)
  const permissionOf = (names: string[]): Permission | undefined => {
    const wanted = plain(names)
    const seen = new Set(perBot.flatMap((query) => (query.data ?? []).filter((tool) => wanted.includes(tool.name)).map((tool) => tool.permission)))
    return seen.size === 1 ? [...seen][0] : undefined
  }
  const pick = (names: string[]) => (permission: Permission) => {
    if (off) return
    void save({
      connectionId: connection.id, agents: editable, kind: 'permissions',
      apply: (botId) => set.mutateAsync({ agentId: botId, connectionId: connection.id, tools: plain(names), permission }),
    })
  }
  const off = disabled || !editable.length || !authoritative(tools) || !perBot.every(authoritative)
  return <Section flush title={title} action={!granted.length && <span className="font-normal text-mute">Give a bot access first</span>}>
    <Feedback error={failed.length} message={`Couldn’t save permissions for ${failed.map(({ agent: bot }) => bot.name).join(', ')}. Check the settings and try again.`} />
    <div className={BOX}>
      {KINDS.map((kind) => {
        const members = shown.filter((tool) => (tool.group === 'read') === (kind.key === 'read'))
        return members.length > 0 && <Kind key={kind.key} kind={kind} members={members} permissionOf={permissionOf} pick={pick} off={off || local.some((change) => change.pending)} open={members.some((tool) => tool.name === marked)} />
      })}
    </div>
  </Section>
}

function Kind({ kind, members, permissionOf, pick, off, open }: { kind: (typeof KINDS)[number]; members: ConnectionTool[]; permissionOf: (names: string[]) => Permission | undefined; pick: (names: string[]) => (permission: Permission) => void; off: boolean; open: boolean }) {
  return <Collapsible defaultOpen={open}>
    <div className={`${ROW} phone:h-auto phone:flex-col phone:items-stretch phone:gap-1 phone:pb-3`}>
      <CollapsibleTrigger className="group/kind flex h-full phone:min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left">
        <I icon={ArrowRight01Icon} size={14} className="text-mute [transition:transform_.15s] group-data-panel-open/kind:rotate-90" />
        <I icon={kind.icon} size={16} className={kind.hue} />
        <span className="text-sm text-ink">{kind.label}</span>
        <span className="text-[13px] text-mute">{members.length} {members.length === 1 ? 'action' : 'actions'}</span>
      </CollapsibleTrigger>
      <PermissionPicker value={permissionOf(members.map((tool) => tool.name))} label={`${kind.label}: all`} disabled={off} onPick={pick(members.map((tool) => tool.name))} />
    </div>
    <CollapsibleContent>
      <div className="max-h-[248px] overflow-y-auto border-t border-hair bg-tint py-1">
        {members.map((tool) => <div key={tool.name} className="flex h-8 min-w-0 items-center gap-3 pr-2.5 pl-[58px] phone:h-auto phone:flex-col phone:items-stretch phone:gap-1 phone:py-2 phone:pl-3">
          <span className="min-w-0 flex-1 truncate text-[13px] text-body phone:whitespace-normal phone:wrap-anywhere" title={tool.description}>{tool.label}</span>
          <PermissionPicker compact value={permissionOf([tool.name])} label={tool.label} disabled={off} onPick={pick([tool.name])} />
        </div>)}
      </div>
    </CollapsibleContent>
  </Collapsible>
}

export function Repositories({ disabled, connection }: { disabled?: boolean; connection: Connection }) {
  const client = useQueryClient()
  const key = ['connection-repositories', connection.id]
  const repos = useQuery({ queryKey: key, queryFn: () => request({ schema: REPOS, path: `/api/connections/${encodeURIComponent(connection.id)}/repositories` }) })
  const change = useMutation({
    mutationFn: (repositories: string[]) => request({ schema: Connection, path: `/api/connections/${encodeURIComponent(connection.id)}`, method: 'PATCH', body: { repositories } }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: key }); void client.invalidateQueries({ queryKey: CONNECTIONS_KEY }) },
    onError: () => client.invalidateQueries({ queryKey: key }),
  })
  const owner = connection.account.split(' · ')[0]
  const list = repos.data?.data ?? []
  const addable = (repos.data?.available ?? []).filter((name) => !list.includes(name))
  const editable = !disabled && authoritative(repos) && connection.canDelete && !!repos.data?.available.length
  return <Section flush title="Repositories" action={repos.data && <span className="flex items-center gap-3 font-normal text-mute">{list.length}
    {editable && addable.length > 0 && <DropdownMenu>
      <DropdownMenuTrigger disabled={change.isPending} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] text-ink hover:underline phone:min-h-11">Add repository</DropdownMenuTrigger>
      <MenuCard label="Add repository" row>{addable.map((name) => <DropdownMenuItem key={name} onClick={() => change.mutate([...list, name])}><Glyph name="github" size={14} />{name}</DropdownMenuItem>)}</MenuCard>
    </DropdownMenu>}
    {repos.data.manageUrl && <a href={repos.data.manageUrl} target="_blank" rel="noreferrer" className="text-ink underline-offset-2 hover:underline">GitHub ↗</a>}</span>}>
    <Feedback error={change.error} message="Couldn’t save repositories. Check the list and try again." />
    {repos.isPending ? <span className="h-20 animate-pulse rounded-lg bg-soft" />
      : repos.error ? <p className="m-0 text-[13px] text-mute">{repos.error.message}</p>
      : <div className="flex max-h-[200px] flex-col overflow-x-hidden overflow-y-auto">
        {list.map((name) => <div key={name} className="group/repo flex h-9 phone:h-auto phone:min-h-11 min-w-0 shrink-0 items-center gap-2.5">
          <Glyph name="github" size={16} />
          <a href={`https://github.com/${owner}/${name}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm text-ink phone:flex phone:min-h-11 phone:items-center phone:whitespace-normal phone:wrap-anywhere no-underline hover:underline">{name}</a>
          {editable && list.length > 1 && <Button variant="ghost" type="button" size="icon-sm" aria-label={`Remove ${name}`} disabled={change.isPending} onClick={() => change.mutate(list.filter((each) => each !== name))}
            className="text-mute opacity-0 phone:opacity-100 group-hover/repo:opacity-100 hover:text-fail focus-visible:opacity-100"><I icon={Cancel01Icon} size={14} /></Button>}
        </div>)}
      </div>}
  </Section>
}
