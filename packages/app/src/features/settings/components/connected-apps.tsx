import { useState } from 'react'
import { Message01Icon } from '@hugeicons/core-free-icons'
import { McpScope, type McpApp } from '@openhut/common/team/mcp.ts'
import { ConfirmButton } from '@/components/confirm-button'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote, LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { MCP_SCOPES, McpAppIcon, McpScopes } from '@/components/mcp-app'
import { Hint, ListNote, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { Switch } from '@/components/ui/switch'
import { DialogCard } from '@/components/window'
import { useMcpApps, useRemoveMcpApp, useSaveMcpApp, useMcpFeedback } from '@/features/settings/api/mcp-apps'
import { ago, longDate } from '@/lib/format'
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
        <Row icon={<I icon={Message01Icon} size={20} className="text-hue-violet" />} title="Agent feedback" note="Let agents report bugs and suggestions to the OpenHut team">
          <Switch aria-label="Allow agents to send feedback" disabled={feedback.isPending} checked={apps.data.feedback} onCheckedChange={(on) => feedback.mutate(on)} />
        </Row>
      </Rows>
      {feedback.error && <ErrorNote message={feedback.error.message} />}
      <Section title="Connected apps">
        {apps.data.data.length ? <Rows>{apps.data.data.map((app) => <AppRow key={app.id} app={app} feedback={!!apps.data?.feedback} />)}</Rows>
          : <ListNote>Apps appear here once you approve them in your browser.</ListNote>}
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
    <Button size="sm" variant="ghost" aria-label={`Change access for ${app.name}`} onClick={() => open(`access:${app.id}`)}>Change access</Button>
    <ConfirmButton size="sm" variant="destructive-ghost" label={`Remove ${app.name}`} question={`Remove ${app.name}?`} detail="It stops working right away. You can connect it again later." action="Remove" onConfirm={() => remove.mutateAsync(app.id)}>Remove</ConfirmButton>
  </Row>
}

function ChangeAccess({ app }: { app: McpApp }) {
  const save = useSaveMcpApp()
  const [picked, setPicked] = useState(app.scopes)
  return <DialogCard title={`What ${app.name} can do`} onClose={() => open()}>
    <Hint>{[app.host ?? app.device, app.ip, `Connected ${longDate.format(new Date(app.createdAt))}`].filter(Boolean).join(' · ')}</Hint>
    <McpScopes offered={McpScope.options} picked={picked} disabled={save.isPending} onPick={setPicked} />
    <LoadError of={{ error: save.error, isFetching: save.isPending, refetch: () => save.mutate({ id: app.id, scopes: picked }) }} />
    <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => open()}>Cancel</Button>
      <Button disabled={save.isPending} onClick={() => save.mutate({ id: app.id, scopes: picked }, { onSuccess: () => open() })}>{save.isPending ? 'Saving…' : 'Save'}</Button></div>
  </DialogCard>
}

function Setup({ address }: { address: string }) {
  const claude = `claude mcp add --transport http openhut ${address} && claude mcp login openhut`
  const codex = `codex mcp add openhut --url ${address}`
  return <Section title="Connect an app">
    <Rows>
      <Row icon={<Glyph name="t3code" size={26} />} title="T3 Code" note="Paste the address in Settings › Labs › MCP Gateway">
        <CopyButton variant="ghost" text={address} label="Copy" name="Copy address" />
      </Row>
      <Row icon={<Glyph name="claude" size={22} />} title="Claude Code" note="Run the command in your terminal">
        <CopyButton variant="ghost" text={claude} label="Copy" name="Copy Claude Code command" />
      </Row>
      <Row icon={<Glyph name="codex" size={22} />} title="Codex" note="Run the command in your terminal">
        <CopyButton variant="ghost" text={codex} label="Copy" name="Copy Codex command" />
      </Row>
    </Rows>
    <div className="flex flex-col gap-2 px-2.5 phone:px-0">
      <code className="rounded-lg bg-soft p-3 font-mono text-caption wrap-anywhere select-text">{address}</code>
      {address.startsWith('http:') && <Hint className="phone:px-4">For other computers, set an HTTPS address in Settings › Admin.</Hint>}
    </div>
  </Section>
}
