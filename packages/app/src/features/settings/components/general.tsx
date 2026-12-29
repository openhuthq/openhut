import { useId, useRef, useState } from 'react'
import { ConfirmButton, ConfirmDialog } from '@/components/confirm-button'
import { Clock01Icon, Delete02Icon, Link01Icon, Building03Icon, ComputerIcon, Download04Icon, Globe02Icon, Mic01Icon, Moon02Icon, Sun03Icon, MicOff01Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Row, Rows, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { useIsAdmin, useIsOwner, useMe, useOwner, useUpdateMe } from '@/db/people'
import { useCloudUrl } from '@/db/setup'
import { cloudCall } from '@/lib/cloud'
import { BASE } from '@/lib/base'
import * as z from 'zod/mini'
import { cityOf } from '@openhut/common/routines/schedule.ts'
import { PersonFace } from '@/components/person-face'
import { personName } from '@/lib/format'
import { useInstallSettings, useUpdateInstallSettings } from '@/db/install-settings'
import { setTheme, useLook, useTheme, type Theme } from '@/lib/theme'
import { Feedback } from '@/components/feedback'
import { LoadError } from '@/components/error-note'
import { TOUCH, useMedia } from '@/lib/media'
import { useSetVoice, useVoice } from '@/lib/dictation'
import { Glyph } from '@/components/glyph'
import { providerInfo, VOICE_PROVIDERS } from '@openhut/common/models/provider.ts'
import { SettingsPicker } from '@/components/settings-picker'

const THEMES = [
  { value: 'system', name: 'System', icon: ComputerIcon },
  { value: 'light', name: 'Light', icon: Sun03Icon },
  { value: 'dark', name: 'Dark', icon: Moon02Icon },
] as const

export function GeneralSettings() {
  const admin = useIsAdmin()
  const owner = useIsOwner()
  const cloudUrl = useCloudUrl()
  const settings = useInstallSettings(admin)
  return <>
    {admin && settings.error && !settings.data
      ? <LoadError of={settings} />
      : <Rows><TeamNameRow />{owner && cloudUrl && <UrlRow host={new URL(cloudUrl).host} />}<WebsiteRow />{admin && <TimeZoneRow />}</Rows>}
    {admin && <Rows><ExportRow /></Rows>}
    {owner && cloudUrl && <DeleteOrgRow />}
  </>
}

const Renamed = z.object({ slug: z.string() })

function UrlRow({ host }: { host: string }) {
  const slug = BASE.replace(/^\//, '')
  const [asking, setAsking] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const check = (value: string) => { const to = value.trim().toLowerCase(); if (to && to !== slug) setAsking(to) }
  const rename = async (to: string) => {
    const org = await cloudCall({ url: `${location.origin}/api/cloud/orgs/${slug}`, schema: Renamed, init: { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: to }) } })
    location.assign(`/${org.slug}/`)
  }
  return <Row icon={<I icon={Link01Icon} size={20} className="text-hue-violet" />} title="URL" note="Where your team opens OpenHut" wide>
    <label className={cn(FIELD, 'flex items-center gap-0 overflow-hidden text-sm focus-within:border-mute-2 phone:border-0 phone:px-0')}>
      <span className="min-w-0 shrink truncate text-mute" title={host}>{host}/</span>
      <Input ref={input} aria-label="URL" defaultValue={slug} maxLength={40} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" className="h-auto w-auto min-w-[88px] flex-1 rounded-none border-0 bg-transparent p-0"
        onBlur={(event) => check(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </label>
    <ConfirmDialog open={!!asking} safe onOpenChange={(open) => { if (!open) { setAsking(undefined); if (input.current) input.current.value = slug } }}
      question="Change your URL?" detail={`${host}/${slug} stops working for people. Webhooks and chat apps keep working.`} action="Change URL"
      onConfirm={() => rename(asking ?? slug)} />
  </Row>
}

const Deleted = z.object({ deleted: z.boolean() })

function DeleteOrgRow() {
  const slug = BASE.replace(/^\//, '')
  const remove = async () => {
    await cloudCall({ url: `${location.origin}/api/cloud/orgs/${slug}`, schema: Deleted, init: { method: 'DELETE' } })
    location.assign('/')
  }
  return <div className="mt-auto flex shrink-0 justify-center pt-4">
    <ConfirmButton variant="destructive-ghost" question={`Delete ${slug}?`} detail="Everyone will lose access to all bots, chats, memory, routines, connections and apps. Export your data first if you want a copy. You can’t undo this." action="Delete organization" typed={slug} onConfirm={remove}>
      <I icon={Delete02Icon} />Delete organization
    </ConfirmButton>
  </div>
}

function ExportRow() {
  return <Row icon={<I icon={Download04Icon} size={20} className="text-hue-slate" />} title="Export data" note="Download a copy of your team’s data">
    <Button variant="ghost" size="sm" href="/api/export" download>Download</Button>
  </Row>
}

export function ProfileSettings() {
  const email = useOwner()
  const me = useMe().data
  const update = useUpdateMe()
  const cloudUrl = useCloudUrl()
  const name = me?.user.name || personName(email)
  return <><Rows>
    <Row icon={<PersonFace name={name} email={email} size={24} />} title="Name" note={email} wide>
      <SaveField error={update.error} blank="Enter your name." pending={update.isPending} reset={update.reset} key={name} name="name" label="Name" value={me?.user.name ?? ''} placeholder="Your name" onSave={(value) => update.mutate({ name: value })} />
    </Row>
    <ThemeRow />
  </Rows>
  {cloudUrl && <div className="mt-auto flex shrink-0 justify-center pt-4">
    <Button variant="destructive-ghost" onClick={() => location.assign('/delete-account')}><I icon={Delete02Icon} />Delete account</Button>
  </div>}
  </>
}

function TeamNameRow() {
  const admin = useIsAdmin()
  const settings = useInstallSettings(admin)
  const me = useMe().data
  const update = useUpdateInstallSettings()
  const name = (admin ? settings.data?.name : me?.teamName) ?? ''
  const icon = <I icon={Building03Icon} size={20} className="text-hue-slate" />
  if (!admin) return <Row icon={icon} title="Name" note={name || 'Not set'} />
  return <Row icon={icon} title="Name" note={settings.data?.usageData ? 'Shown to your team and shared with openhut.dev' : 'Shown to everyone on the team'} wide>
    <SaveField error={update.error} pending={update.isPending || !settings.data} reset={update.reset} key={name} name="name" label="Team name" value={name} placeholder={settings.data ? 'Acme' : ''} onSave={(value) => update.mutate({ name: value })} />
  </Row>
}

const FIELD = 'h-8 w-[260px] rounded-lg border border-input bg-transparent px-2.5 focus-visible:border-mute-2 phone:h-11 phone:w-auto phone:min-w-0 phone:flex-1'

function SaveField({ name, label, value, placeholder, onSave, error, blank, pending, reset }: {
  name: string; label: string; value: string; placeholder: string; onSave: (value: string) => void
  error: Error | null; blank?: string; pending: boolean; reset: () => void
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [empty, setEmpty] = useState(false)
  const problem = empty ? blank : error?.message
  const failed = !!problem
  const save = () => {
    const next = input.current?.value.trim()
    setEmpty(!!blank && !next)
    if (next === value || (blank && !next)) reset()
    else if (!pending && next !== undefined) onSave(next)
  }
  const revert = () => {
    if (input.current) input.current.value = value
    setEmpty(false)
    reset()
  }
  return <span className="flex w-[260px] flex-col gap-1">
    <Input ref={input} name={name} aria-label={label} aria-invalid={failed} aria-describedby={failed ? id : undefined} defaultValue={value} readOnly={pending}
      placeholder={placeholder} maxLength={80} autoComplete="off" enterKeyHint="done" className={cn(FIELD, 'phone:flex-none phone:scroll-mb-3 phone:text-[16px]')}
      onBlur={() => { if (!failed) save() }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { if (failed) save(); event.currentTarget.blur() }
        if (event.key !== 'Escape' || event.currentTarget.value === value) return
        event.stopPropagation()
        revert()
      }} />
    {failed && <>
      <Feedback id={id} error message={problem} />
      <span className="flex gap-2">
        <Button size="sm" onClick={save}>Save</Button>
        <Button size="sm" variant="ghost" onClick={() => { revert(); input.current?.focus() }}>Revert</Button>
      </span>
    </>}
  </span>
}

function ThemeRow() {
  const theme = useTheme()
  const look = useLook()
  const at = THEMES.findIndex(({ value }) => value === theme)
  return <Row icon={<I icon={look === 'dark' ? Moon02Icon : Sun03Icon} size={20} className="text-hue-slate" />} title="Theme" note={THEMES[at]?.name}>
    <ToggleGroup variant="segmented" aria-label="Theme" value={theme} onPick={(value) => setTheme(value as Theme)} className="relative gap-0 rounded-full p-[3px]">
      <span aria-hidden data-moves data-at={at} className="absolute top-[3px] left-[3px] h-7 w-9 rounded-full bg-raised dark:bg-ink/15 shadow-[0_1px_2px_oklch(0%_0_0/.12)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.34,1.4,.64,1)] phone:h-11 phone:w-12 data-[at=1]:translate-x-full data-[at=2]:translate-x-[200%]" />
      {THEMES.map(({ value, name, icon }) => <ToggleGroupItem key={value} value={value} aria-label={name} title={name} className="relative h-7 w-9 justify-center rounded-full px-0 data-pressed:bg-transparent data-pressed:shadow-none phone:h-11 phone:w-12"><I icon={icon} size={16} /></ToggleGroupItem>)}
    </ToggleGroup>
  </Row>
}

export function VoiceSettings() {
  return <Rows><DictationRow /></Rows>
}

function DictationRow() {
  const admin = useIsAdmin()
  const touch = useMedia(TOUCH)
  const query = useVoice()
  const voice = query.data
  const setVoice = useSetVoice()
  const icon = <I icon={Mic01Icon} size={20} className="text-hue-teal" />
  if (!voice) return query.error ? <LoadError of={query} /> : <SettingsSkeleton rows={[{ icon, title: 'Dictation', note: touch ? 'Tap the mic to dictate a message' : 'Use the mic or press ⌥Space', action: admin ? 'field' : undefined }]} />
  const current = voice.choices.find((choice) => choice.id === voice.provider)
  const none = voice.choices.length === 0
  const note = none ? <>Needs ChatGPT, OpenRouter or OpenAI. {admin ? <a href="/settings/models" className="text-mute underline">Connect one in AI Providers</a> : 'Ask an admin to connect one.'}</> : current ? (touch ? 'Tap the mic to dictate a message' : 'Use the mic or press ⌥Space') : 'Off for everyone'
  return <Row icon={icon} title="Dictation" note={<>{note}<Feedback error={setVoice.error} message={setVoice.variables === null ? 'Couldn’t turn off dictation. Try again.' : 'Couldn’t change dictation. Choose a provider again.'} /></>} wide={admin && !none}>
    {!none && (admin ? <SettingsPicker label="Dictation provider" value={current?.name ?? 'Off'} disabled={setVoice.isPending}
      icon={current ? <Glyph name={current.id} size={16} /> : <I icon={MicOff01Icon} className="text-mute" />}
      options={[...VOICE_PROVIDERS.map((id) => {
        const choice = voice.choices.find((each) => each.id === id)
        const name = choice?.name ?? providerInfo(id).name
        return { id, name, icon: <Glyph name={id} size={16} />, disabled: !choice, selected: voice.provider === id, pick: () => setVoice.mutate(id) }
      }), { id: 'off', name: 'Off', icon: <I icon={MicOff01Icon} className="text-mute" />, selected: voice.provider === null, pick: () => setVoice.mutate(null) }]} /> : <span className="text-caption text-ink">{current?.name ?? 'Off'}</span>)}
  </Row>
}

function TimeZoneRow() {
  const team = useMe().data?.timeZone
  const update = useUpdateInstallSettings()
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!team) return null
  return <Row icon={<I icon={Clock01Icon} size={20} className="text-hue-green" />} title="Time zone" note={<>{cityOf(team)}<Feedback error={update.error} message="Couldn’t change the time zone. Try again." /></>}>
    {team !== here && <ConfirmButton variant="ghost" size="sm" safe question={`Use ${cityOf(here)} time?`} detail={`Routines set for 9:00 run at 9:00 in ${cityOf(here)}.`} action={`Use ${cityOf(here)} time`} onConfirm={() => update.mutate({ timeZone: here })}>Use {cityOf(here)}</ConfirmButton>}
  </Row>
}

function WebsiteRow() {
  const admin = useIsAdmin()
  const settings = useInstallSettings(admin)
  const me = useMe().data
  const update = useUpdateInstallSettings()
  const website = (admin ? settings.data?.website : me?.website) ?? ''
  if (!admin) return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={website.replace(/^https?:\/\//, '') || 'Not set'} />
  return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={'Its logo shows at the top of the sidebar'} wide>
    <SaveField error={update.error} pending={update.isPending || !settings.data} reset={update.reset} key={website} name="website" label="Website" value={website.replace(/^https?:\/\//, '')} placeholder={settings.data ? 'example.com' : ''} onSave={(value) => update.mutate({ website: value })} />
  </Row>
}
