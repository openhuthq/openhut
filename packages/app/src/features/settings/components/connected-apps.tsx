import { useState, type ReactNode } from 'react'
import { ArrowRight01Icon, Link01Icon } from '@hugeicons/core-free-icons'
import { McpScope, type McpApp } from '@openhut/common/team/mcp.ts'
import { ConfirmButton } from '@/components/confirm-button'
import { CopyButton } from '@/components/copy-button'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { MCP_SCOPES, McpAppIcon, McpScopes } from '@/components/mcp-app'
import { Hint, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { DialogTitle } from '@/components/ui/dialog'
import { I } from '@/components/ui/icon'
import { DesktopNav, PageHeader } from '@/components/ui/page-header'
import { DialogCard } from '@/components/window'
import { useMcpApps, useRemoveMcpApp, useSaveMcpApp } from '@/features/settings/api/mcp-apps'
import { ago, longDate } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { open, useOpen } from '@/lib/router'

const COUNTRIES = new Intl.DisplayNames(['en'], { type: 'region' })
const LIST = new Intl.ListFormat('en-US', { type: 'conjunction' })

export function ConnectedApps() {
  const apps = useMcpApps()
  const opened = useOpen()
  const changing = apps.data?.data.find((each) => opened === `access:${each.id}`)
  return <Section title="Connected apps" action={<Button size="sm" variant="secondary" disabled={!apps.data} onClick={() => open('add-app')}>Add an app</Button>}>
    <LoadError of={apps} />
    {apps.isPending && <SettingsSkeleton rows={[{ title: 'Claude Code', note: 'Mac · Used 2h ago' }]} />}
    {apps.data?.data.length === 0 && <p className="m-0 px-2.5 text-sm text-mute">No apps yet. The ones you connect show up here.</p>}
    {!!apps.data?.data.length && <Rows>{apps.data.data.map((app) => <AppRow key={app.id} app={app} />)}</Rows>}
    {opened === 'add-app' && apps.data && <AddApp address={apps.data.address} />}
    {changing && <ChangeAccess key={changing.id} app={changing} />}
  </Section>
}

function AppRow({ app }: { app: McpApp }) {
  const remove = useRemoveMcpApp()
  const where = [app.host ?? app.device, app.country ? COUNTRIES.of(app.country) : app.ip, app.lastUsedAt ? `Used ${ago(app.lastUsedAt)} ago` : 'Not used yet']
  return <Collapsible>
    <CollapsibleTrigger className="group/app flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-3 py-3 text-left text-ink hover:bg-hover focus-visible:bg-hover phone:rounded-none phone:px-4 phone:py-3.5">
      <span className="flex w-6 shrink-0 justify-center"><McpAppIcon app={app} size={20} /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="truncate text-sm font-medium">{app.name}</span><span className="text-caption wrap-anywhere text-mute">{where.filter(Boolean).join(' · ')}</span></span>
      <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute [transition:transform_.15s] group-data-panel-open/app:rotate-90 motion-reduce:transition-none" />
    </CollapsibleTrigger>
    <CollapsibleContent>
      <div className="flex flex-col gap-3 pt-1 pr-3 pb-4 pl-12 phone:pr-4 phone:pl-[52px]">
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-caption">
          <Fact name="Can">{LIST.format(app.scopes.map((scope) => MCP_SCOPES[scope].short)).replace(/^\w/, (first) => first.toUpperCase())}</Fact>
          {app.ip && <Fact name="IP address">{app.ip}</Fact>}
          <Fact name="First connected">{longDate.format(new Date(app.createdAt))}</Fact>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => open(`access:${app.id}`)}>Change access</Button>
          <ConfirmButton size="sm" variant="destructive-ghost" label={`Remove ${app.name}`} question={`Remove ${app.name}?`} detail="It stops working right away. You can connect it again later." action="Remove" onConfirm={() => remove.mutateAsync(app.id)}>Remove</ConfirmButton>
        </div>
      </div>
    </CollapsibleContent>
  </Collapsible>
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return <><dt className="text-mute">{name}</dt><dd className="m-0 wrap-anywhere text-ink">{children}</dd></>
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  const phone = useMedia(PHONE)
  return <DialogCard phoneTitle={title} onClose={() => open()} className="gap-4 p-6 whitespace-normal phone:px-4">
    {!phone && <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={() => open()} />} title={title} className="mb-0 w-full px-0" />}
    {children}
  </DialogCard>
}

function ChangeAccess({ app }: { app: McpApp }) {
  const save = useSaveMcpApp()
  const [picked, setPicked] = useState(app.scopes)
  return <Card title={`What ${app.name} can do`}>
    <McpScopes offered={McpScope.options} picked={picked} disabled={save.isPending} onPick={setPicked} />
    <LoadError of={{ error: save.error, isFetching: save.isPending, refetch: () => save.mutate({ id: app.id, scopes: picked }) }} />
    <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => open()}>Cancel</Button>
      <Button disabled={save.isPending} onClick={() => save.mutate({ id: app.id, scopes: picked }, { onSuccess: () => open() })}>{save.isPending ? 'Saving…' : 'Save'}</Button></div>
  </Card>
}

function AddApp({ address }: { address: string }) {
  const claude = `claude mcp add --transport http openhut ${address} && claude mcp login openhut`
  const codex = `codex mcp add openhut --url ${address}`
  return <Card title="Add an app">
    <p className="m-0 text-sm text-body">Add OpenHut to the app, then approve it in your browser.</p>
    <Rows>
      <Row wide icon={<Glyph name="t3code" size={20} />} title="T3 Code" note="In Settings › Labs › MCP Gateway, add a server with this address."><CopyButton text={address} label="Copy address" /></Row>
      <Row wide icon={<Glyph name="claude" size={20} />} title="Claude Code" note={<Command>{claude}</Command>}><CopyButton text={claude} label="Copy command" /></Row>
      <Row wide icon={<Glyph name="codex" size={20} />} title="Codex" note={<Command>{codex}</Command>}><CopyButton text={codex} label="Copy command" /></Row>
      <Row wide icon={<I icon={Link01Icon} size={20} className="text-hue-blue" />} title="Another app" note={<Command>{address}</Command>}><CopyButton text={address} label="Copy address" /></Row>
    </Rows>
    {address.startsWith('http:') && <Hint>This address only works on the computer OpenHut runs on. For other computers, an admin sets an HTTPS address in Settings › Admin first.</Hint>}
  </Card>
}

function Command({ children }: { children: string }) {
  return <code className="font-mono text-[12px]">{children}</code>
}
