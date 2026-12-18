import { PHONE, useMedia } from '@/lib/media'
import { accountNote } from '../presentation.ts'
import { ConnectionSetup } from '@/features/connections/components/connection-page'
import { useRef, useState, type FormEvent } from 'react'
import type { Connection } from '@openhut/common/connections/connection.ts'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { SettingsPicker } from '@/components/settings-picker'
import { ErrorNote } from '@/components/error-note'
import { Face } from '@/components/agent-face'
import { ConfirmButton } from '@/components/confirm-button'
import { RefreshIcon } from '@hugeicons/core-free-icons'
import { useCreateGrant, useDeleteGrant, useGrants } from '@/lib/queries/grants'
import { useAgents } from '@/lib/queries/agents'
import { openSignInTab, useAuthorizeConnection, useDeleteConnection, useReconnect } from '@/features/connections/api/connections'
import { useConnections } from '@/lib/queries/connections'
import { connectionBrand, integration, kindNote } from '@/config/catalog'
import { I, Section, AgentCheck, SettingsSkeleton } from '@/components/kit'
import { Field, Success } from '@/components/sheet'
import { Input } from '@/components/ui/input'
import { fieldError, formError } from '@/lib/api-client'
import { Capabilities, Repositories } from '@/features/connections/components/capabilities'
import { shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { leave } from '@/lib/router'
import { firstPicks } from '@/features/connections/for-agent'
import { useAccessChanges } from '@/lib/queries/access-changes'
import { Feedback } from '@/components/feedback'

const close = () => leave('/connections')

const KEY_FIELDS: Partial<Record<Connection['kind'], { name: 'dsn' | 'deployKey' | 'token'; label: string; placeholder: string }>> = {
  postgres: { name: 'dsn', label: 'New connection string', placeholder: 'postgres://reader:…@host:5432/db' },
  clickhouse: { name: 'dsn', label: 'New connection string', placeholder: 'https://reader:…@host:8443/default' },
  betterstack: { name: 'token', label: 'New token', placeholder: 'Paste the new Telemetry API token' },
  convex: { name: 'deployKey', label: 'New deploy key', placeholder: 'Paste the deploy key' },
  mcp: { name: 'token', label: 'New token', placeholder: 'Paste the new token' },
}

export function AgentGrants({ connection, agents }: { connection: Connection; agents: Agent[] }) {
  const grants = useGrants({ connectionId: connection.id })
  const createGrant = useCreateGrant()
  const deleteGrant = useDeleteGrant()
  const { changes, save } = useAccessChanges()
  const local = changes.filter((change) => change.kind === 'access' && change.connectionId === connection.id)
  const saving = (agentId: string) => local.some((change) => change.pending && change.agent.id === agentId)
  const failed = local.filter((change) => !change.pending).map(({ agent }) => agent.name)
  if (!agents.length) return <EmptyState inline line="No agents yet." />
  if (!grants.data && grants.error) return <ErrorNote message={grants.error.message} />
  const granted = agents.filter((agent) => grants.data?.some((each) => each.agentId === agent.id))
  const summary = !grants.data ? 'Loading agents…' : !granted.length ? 'No agents selected' : granted.length <= 2 ? granted.map((agent) => agent.name).join(', ') : `${granted.length} agents`
  return <SettingsPicker multiple label="Who can use it" value={summary} disabled={!grants.data}
    feedback={<Feedback error={failed.length} message={`Couldn’t change access for ${failed.join(', ')}. Check the selection and try again.`} />}
    icon={granted.slice(0, 3).map((agent) => <Face key={agent.id} agent={agent} size={20} />)}
    options={agents.map((agent) => {
      const grant = grants.data?.find((each) => each.agentId === agent.id)
      return {
        id: agent.id, name: agent.name, icon: <Face agent={agent} size={20} />,
        selected: !!grant, disabled: !agent.canEdit || saving(agent.id),
        pick: () => void save({
          agents: [agent], connectionId: connection.id, kind: 'access',
          apply: (agentId) => grant ? deleteGrant.mutateAsync(grant) : createGrant.mutateAsync({ agentId, connectionId: connection.id }),
        }),
      }
    })} />
}

export function ConnectionSheet({ connectionId, connected }: { connectionId: string; connected: boolean }) {
  const connections = useConnections()
  const agents = useAgents()
  const connection = connections.data?.find((each) => each.id === connectionId)
  if (connections.data && !connection) return <ConnectionSetup brand="mcp" title="Connection" blurb="That connection doesn’t exist anymore." onClose={close} foot={<Button variant="secondary" onClick={close}>Close</Button>} />
  if (!connection || !agents.data) return <ConnectionSetup brand="mcp" title="Connection" blurb="" onClose={close} foot={null}>
    {connections.error || agents.error ? <ErrorNote message={connections.error?.message ?? agents.error?.message} /> : <SettingsSkeleton count={2} />}
  </ConnectionSetup>
  const props = { connection, agents: agents.data }
  return connected ? <AccessSheet {...props} /> : <ManageSheet {...props} />
}

function AccessSheet({ connection, agents }: { connection: Connection; agents: Agent[] }) {
  const createGrant = useCreateGrant()
  const editable = agents.filter((agent) => agent.canEdit)
  const [picked, setPicked] = useState(() => firstPicks({ editable: editable.map((agent) => agent.id), forAgent: new URLSearchParams(location.search).get('for') }))
  const item = integration(connection.kind)
  const { save } = useAccessChanges()
  const done = () => {
    const chosen = editable.filter((agent) => picked.includes(agent.id))
    if (chosen.length) void save({
      agents: chosen, connectionId: connection.id, kind: 'access',
      apply: (agentId) => createGrant.mutateAsync({ agentId, connectionId: connection.id }),
    })
    close()
  }
  return <ConnectionSetup brand={connectionBrand(connection)} title={`Who can use ${connection.name}`} blurb={item?.short ?? ''} onClose={close}
    foot={<Button variant="secondary" onClick={done}>Done</Button>}>
    <Success>{successLine(connection)}</Success>
    <div className="flex animate-grow flex-col gap-3">
      <div className="flex flex-col gap-0.5 rounded-lg border border-hair bg-card p-1 phone:gap-0 phone:overflow-hidden phone:rounded-2xl phone:border-0 phone:p-0 phone:[&>*+*]:relative phone:[&>*+*]:before:absolute phone:[&>*+*]:before:top-0 phone:[&>*+*]:before:right-0 phone:[&>*+*]:before:left-[54px] phone:[&>*+*]:before:h-px phone:[&>*+*]:before:bg-hair">
        {editable.length ? editable.map((agent) => <AgentCheck key={agent.id} agent={agent} checked={picked.includes(agent.id)} onChange={() => setPicked(picked.includes(agent.id) ? picked.filter((id) => id !== agent.id) : [...picked, agent.id])} />)
          : <EmptyState inline line="No agents yet. Come back here once you make one." />}
      </div>
    </div>
  </ConnectionSetup>
}

function successLine(connection: Connection) {
  if (connection.signIn && connection.account) return `Signed in as ${connection.account}`
  if (connection.kind === 'postgres' && connection.account.endsWith(' · can write')) return `${connection.name} is connected. Agents only read, but this user can change data. Connect with a read-only user to be safe.`
  if (connection.kind === 'postgres' || connection.kind === 'clickhouse' || connection.kind === 'betterstack') return `${connection.name} is connected. Read-only.`
  return `${connection.name} is connected.`
}

const PROBLEMS: Record<Exclude<Connection['status'], 'connected'>, { title: string; note: string }> = {
  signed_out: { title: 'Sign-in expired', note: 'Reconnect to keep using it.' },
  rejected: { title: 'Login rejected', note: 'Reconnect to fix it.' },
  failing: { title: 'Not working lately', note: 'Its last few calls didn’t go through. Reconnect if it keeps happening.' },
}

function ManageSheet({ connection, agents }: { connection: Connection; agents: Agent[] }) {
  const remove = useDeleteConnection(connection)
  const grants = useGrants({ connectionId: connection.id })
  const authorize = useAuthorizeConnection({ stay: true })
  const reconnect = useReconnect(connection)
  const reconnectButton = useRef<HTMLButtonElement>(null)
  const [keying, setKeying] = useState(false)
  const problem = connection.status === 'connected' ? undefined : PROBLEMS[connection.status]
  const field = KEY_FIELDS[connection.kind]
  const returned = new URLSearchParams(location.search).get('error') ?? undefined
  const start = () => {
    if (connection.signIn) authorize.mutate({ connectionId: connection.id, tab: openSignInTab() })
    else if (field) setKeying(true)
    else reconnect.mutate({})
  }
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (field) reconnect.mutate({ [field.name]: String(new FormData(event.currentTarget).get(field.name) ?? '') }, { onSuccess: () => setKeying(false) })
  }
  const authorized = authorize.data?.connectionId === connection.id
  const incomplete = authorize.error || (authorize.isSuccess && !authorized) || (!field && reconnect.error)
  const confirmed = !problem && (authorized || (!field && reconnect.isSuccess))
  const label = authorize.isPending ? 'Finish in your browser…' : 'Reconnect'
  const phone = useMedia(PHONE)
  const note = phone ? accountNote({ title: connection.name, note: kindNote(connection) }) : kindNote({ ...connection, account: connection.account.split(' · ')[0] })
  const blurb = problem ? <span className="flex min-w-0 items-center gap-1.5" title={problem.note}>
    <span className="size-1.5 shrink-0 rounded-full bg-hue-amber" /><span className="shrink-0 font-medium text-hue-amber">{problem.title}</span><span className="text-mute">·</span><span className="truncate phone:whitespace-normal">{note}</span>
  </span> : note
  const action = <Button ref={reconnectButton} variant="secondary" aria-expanded={field ? keying : undefined} disabled={authorize.isPending || reconnect.isPending} onClick={() => keying ? setKeying(false) : start()}
    className={cn('shrink-0 gap-1.5 text-[13px]', problem && 'bg-[color-mix(in_oklch,var(--hue-amber)_16%,transparent)] text-[color-mix(in_oklch,var(--hue-amber)_60%,var(--ink))] hover:bg-[color-mix(in_oklch,var(--hue-amber)_24%,transparent)]')}>
    <I icon={RefreshIcon} size={14} />{label}
  </Button>
  return <ConnectionSetup brand={connectionBrand(connection)} title={connection.name} blurb={blurb} action={action} error={field ? formError(reconnect.error, [field.name]) : undefined} onClose={close}
    safe={`Added ${shortDate.format(new Date(connection.createdAt))}`}
    foot={<>
      <ConfirmButton variant="destructive-ghost" disabled={!connection.canDelete} question={`Delete ${connection.name}?`} detail="Every agent stops being able to use it." action="Delete" failure="Couldn’t delete this app. Check your apps and try again." onConfirm={() => remove.mutateAsync().then(close)}>Delete</ConfirmButton>
      <Button data-cancel variant="secondary" onClick={close}>Done</Button>
    </>}>
    <Feedback error={incomplete || (returned && authorize.isIdle && reconnect.isIdle)} message="Couldn’t reconnect. Check the account and try again." />
    {confirmed && <Feedback message="Reconnected" />}
    {keying && field && <form onSubmit={save} className="flex animate-grow flex-col gap-2 rounded-lg border border-hair bg-tint p-3">
      <Field label={problem ? `${problem.title}. ${field.label}` : field.label} error={fieldError(reconnect.error, field.name)}>
        <span className="flex gap-2 phone:grid phone:grid-cols-2 phone:[&>input]:col-span-full"><Input mono name={field.name} type="password" required autoFocus autoComplete="off" placeholder={field.placeholder} className="min-w-0 flex-1" />
          <Button type="button" variant="ghost" onClick={() => { setKeying(false); reconnectButton.current?.focus() }}>Cancel</Button><Button type="submit" disabled={reconnect.isPending}>{reconnect.isPending ? 'Checking…' : 'Save'}</Button></span>
      </Field>
    </form>}
    <Section flush title="Who can use it"><AgentGrants connection={connection} agents={agents} /></Section>
    {connection.kind === 'github' && <Repositories connection={connection} />}
    <Capabilities connection={connection} agents={agents.filter((agent) => grants.data?.some((grant) => grant.agentId === agent.id))} />
  </ConnectionSetup>
}
