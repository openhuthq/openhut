import { useState, type ReactNode } from 'react'
import { Message01Icon } from '@hugeicons/core-free-icons'
import { McpScope, type McpApp } from '@openhut/common/team/mcp.ts'
import { ConfirmButton } from '@/components/confirm-button'
import { CopyButton, useCopy } from '@/components/copy-button'
import { ErrorNote, LoadError } from '@/components/error-note'
import { ICONS } from '@/components/icons'
import { Glyph } from '@/components/glyph'
import { MCP_SCOPES, McpAppIcon, McpScopes } from '@/components/mcp-app'
import { Hint, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { I } from '@/components/ui/icon'
import { Switch } from '@/components/ui/switch'
import { DesktopNav, PageHeader } from '@/components/ui/page-header'
import { DialogCard } from '@/components/window'
import { useMcpApps, useRemoveMcpApp, useSaveMcpApp, useMcpFeedback } from '@/features/settings/api/mcp-apps'
import { ago, longDate } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { open, useOpen } from '@/lib/router'

const COUNTRIES = new Intl.DisplayNames(['en'], { type: 'region' })
const LIST = new Intl.ListFormat('en-US', { type: 'conjunction' })

export function ConnectedApps() {
  const apps = useMcpApps()
  const feedback = useMcpFeedback()
  const opened = useOpen()
  const changing = apps.data?.data.find((each) => opened === `access:${each.id}`)
  if (apps.isPending) return <SettingsSkeleton rows={[{ title: 'MCP address' }, { title: 'Claude Code' }, { title: 'Codex' }]} />
  return <>
    <LoadError of={apps} />
    {apps.data && <>
      <Setup address={apps.data.address} />
      <Rows>
        <Row icon={<I icon={Message01Icon} size={20} className="text-hue-violet" />} title="Agent feedback" note="Let agents report bugs and suggestions to the OpenHut team.">
          <Switch aria-label="Allow agents to send feedback" disabled={feedback.isPending} checked={apps.data.feedback} onCheckedChange={(on) => feedback.mutate(on)} />
        </Row>
      </Rows>
      {feedback.error && <ErrorNote message={feedback.error.message} />}
      <Section title="Connected apps">
        {apps.data.data.length ? <Rows>{apps.data.data.map((app) => <AppRow key={app.id} app={app} feedback={!!apps.data?.feedback} />)}</Rows>
          : <Hint className="px-2.5">Apps appear here once you approve them in your browser.</Hint>}
      </Section>
    </>}
    {changing && <ChangeAccess key={changing.id} app={changing} />}
  </>
}

function AppRow({ app, feedback }: { app: McpApp; feedback: boolean }) {
  const remove = useRemoveMcpApp()
  const where = [app.host ?? app.device, app.country ? COUNTRIES.of(app.country) : app.ip, app.lastUsedAt ? `Used ${ago(app.lastUsedAt)} ago` : 'Not used yet']
  const access = LIST.format(app.scopes.filter((scope) => feedback || scope !== 'feedback').map((scope) => MCP_SCOPES[scope].short))
  return <Row wide icon={<McpAppIcon app={app} size={20} />} title={app.name} note={<>{where.filter(Boolean).join(' · ')}<br />Can {access}</>}>
    <Button size="sm" variant="secondary" aria-label={`Change access for ${app.name}`} onClick={() => open(`access:${app.id}`)}>Change access</Button>
    <ConfirmButton size="sm" variant="destructive-ghost" label={`Remove ${app.name}`} question={`Remove ${app.name}?`} detail="It stops working right away. You can connect it again later." action="Remove" onConfirm={() => remove.mutateAsync(app.id)}>Remove</ConfirmButton>
  </Row>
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
    <Hint>{[app.host ?? app.device, app.ip, `Connected ${longDate.format(new Date(app.createdAt))}`].filter(Boolean).join(' · ')}</Hint>
    <McpScopes offered={McpScope.options} picked={picked} disabled={save.isPending} onPick={setPicked} />
    <LoadError of={{ error: save.error, isFetching: save.isPending, refetch: () => save.mutate({ id: app.id, scopes: picked }) }} />
    <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => open()}>Cancel</Button>
      <Button disabled={save.isPending} onClick={() => save.mutate({ id: app.id, scopes: picked }, { onSuccess: () => open() })}>{save.isPending ? 'Saving…' : 'Save'}</Button></div>
  </Card>
}

function Setup({ address }: { address: string }) {
  const claude = `claude mcp add --transport http openhut ${address} && claude mcp login openhut`
  const codex = `codex mcp add openhut --url ${address}`
  return <Section title="Connect an app">
    <div className="flex flex-col gap-3 px-2.5 phone:px-0">
      <div className="flex items-center gap-2 rounded-lg bg-soft p-2 pl-3">
        <code className="min-w-0 flex-1 font-mono text-caption wrap-anywhere select-text">{address}</code>
        <CopyButton text={address} label="Copy address" />
      </div>
      <Hint>In T3 Code, paste this address in Settings › Labs › MCP Gateway.{address.startsWith('http:') && ' For other computers, set an HTTPS address in Settings › Admin.'}</Hint>
      <div className="flex flex-wrap items-center gap-2">
        <Command app="Claude Code" icon="claude" text={claude} />
        <Command app="Codex" icon="codex" text={codex} />
      </div>
    </div>
  </Section>
}

function Command({ app, icon, text }: { app: string; icon: 'claude' | 'codex'; text: string }) {
  const { copy, feedback, copied } = useCopy()
  return <>
    <Button variant="secondary" size="sm" title={text} onClick={() => void copy(text)}>
      <Glyph name={icon} size={16} />{copied ? 'Copied' : `Copy ${app} command`}{copied ? ICONS.check : ICONS.copy}
    </Button>
    {!copied && feedback}
  </>
}
