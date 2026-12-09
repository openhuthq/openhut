import { useRef, useState } from 'react'
import { ConfirmButton, ConfirmDialog } from '@/components/confirm-button'
import { Delete02Icon, Link01Icon, Building03Icon, ComputerIcon, Download04Icon, Globe02Icon, Mic01Icon, Moon02Icon, SmartPhone01Icon, Sun03Icon, MicOff01Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Choice, I, MenuCard, PILL, Row, Rows, SOFT_TRIGGER } from '@/components/kit'
import { useIsAdmin, useIsOwner, useMe, useOwner, useUpdateMe } from '@/lib/queries/people'
import { useCloudUrl } from '@/lib/queries/setup'
import { cloudCall } from '@/lib/cloud'
import { BASE } from '@/lib/base'
import * as z from 'zod/mini'
import { PersonFace } from '@/components/custom/person-face'
import { personName } from '@/lib/format'
import { useInstallSettings, useUpdateInstallSettings } from '@/lib/queries/install-settings'
import { setTheme, useLook, useTheme, type Theme } from '@/lib/theme'
import { toastError } from '@/lib/toast'
import { isPhone } from '@/lib/native'
import { useSetVoice, useVoice } from '@/lib/dictation'
import { Glyph } from '@/components/glyph'
import type { BrandName } from '@/components/brand-icons'
import { providerInfo, VOICE_PROVIDERS, type VoiceProviderId } from '@openhut/common/models/provider.ts'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const THEMES = [
  { value: 'system', name: 'System', icon: isPhone() ? SmartPhone01Icon : ComputerIcon },
  { value: 'light', name: 'Light', icon: Sun03Icon },
  { value: 'dark', name: 'Dark', icon: Moon02Icon },
] as const

export function GeneralSettings() {
  const admin = useIsAdmin()
  const owner = useIsOwner()
  const cloudUrl = useCloudUrl()
  return <Rows><TeamNameRow />{owner && cloudUrl && <UrlRow host={new URL(cloudUrl).host} />}<WebsiteRow />{admin && <ExportRow />}{owner && cloudUrl && <DeleteOrgRow />}</Rows>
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
    <label className={cn(FIELD, 'flex items-center gap-0 overflow-hidden text-sm focus-within:border-mid')}>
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
  return <Row icon={<I icon={Delete02Icon} size={20} className="text-fail" />} title="Delete organization" note="Removes its agents, chats, memory, routines, apps and people for good">
    <ConfirmButton variant="ghost" className={cn(PILL, 'text-fail')} question={`Delete ${slug}?`} detail="Everything in it is gone for everyone, and this can’t be undone. Export your data first if you want a copy." action="Delete organization" typed={slug} onConfirm={remove}>Delete…</ConfirmButton>
  </Row>
}

function ExportRow() {
  return <Row icon={<I icon={Download04Icon} size={20} className="text-hue-slate" />} title="Export" note="Your agents, chats, memory, routines, apps and settings, in one .tar.gz file">
    <a href="/api/export" download className={cn(buttonVariants({ variant: 'ghost' }), PILL)}>Export data</a>
  </Row>
}

export function ProfileSettings() {
  const email = useOwner()
  const me = useMe().data
  const update = useUpdateMe()
  const name = me?.user.name || personName(email)
  return <Rows>
    <Row icon={<PersonFace name={name} email={email} size={24} />} title="Name" note={email} wide>
      <SaveField key={name} name="name" label="Name" value={me?.user.name ?? ''} placeholder="Your name" onSave={(value) => update.mutate(value, { onError: toastError })} />
    </Row>
    <ThemeRow />
  </Rows>
}

function TeamNameRow() {
  const admin = useIsAdmin()
  const settings = useInstallSettings(admin)
  const me = useMe().data
  const update = useUpdateInstallSettings()
  const name = (admin ? settings.data?.name : me?.teamName) ?? ''
  const icon = <I icon={Building03Icon} size={20} className="text-hue-slate" />
  if (!admin) return <Row icon={icon} title="Name" note={name || 'Not set'} />
  return <Row icon={icon} title="Name" note="Shown to everyone on the team" wide>
    <SaveField key={name} name="name" label="Team name" value={name} placeholder="Acme" onSave={(value) => update.mutate({ name: value }, { onError: toastError })} />
  </Row>
}

const FIELD = 'h-8 w-[260px] rounded-lg border border-hair bg-card px-3 phone:h-11 phone:w-auto phone:min-w-0 phone:flex-1'

function SaveField({ name, label, value, placeholder, onSave }: { name: string; label: string; value: string; placeholder: string; onSave: (value: string) => void }) {
  return <Input name={name} aria-label={label} defaultValue={value} placeholder={placeholder} maxLength={80} autoComplete="off" enterKeyHint="done" className={cn(FIELD, 'phone:text-[16px]')}
    onBlur={(event) => { const next = event.currentTarget.value.trim(); if (next !== value) onSave(next) }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
}

function ThemeRow() {
  const theme = useTheme()
  const look = useLook()
  return <Row icon={<I icon={look === 'dark' ? Moon02Icon : Sun03Icon} size={20} className="text-hue-slate" />} title="Theme" note={isPhone() ? 'On this phone' : 'In this browser'} wide>
    <ToggleGroup variant="segmented" aria-label="Theme" value={theme} onPick={(value) => setTheme(value as Theme)} className="phone:grid phone:w-full phone:grid-cols-3">
      {THEMES.map(({ value, name, icon }) => <ToggleGroupItem key={value} value={value} className="text-[13px] phone:justify-center phone:text-base"><I icon={icon} size={14} />{name}</ToggleGroupItem>)}
    </ToggleGroup>
  </Row>
}

export function VoiceSettings() {
  return <Rows><DictationRow /></Rows>
}

function DictationRow() {
  const admin = useIsAdmin()
  const voice = useVoice().data
  const setVoice = useSetVoice()
  const current = voice?.choices.find((choice) => choice.id === voice.provider)
  const none = voice?.choices.length === 0
  const note = none ? <>Needs ChatGPT, OpenRouter or OpenAI. <a href="/settings/models" className="text-mute underline">Connect one in Models</a></> : current ? 'Talk into the composer with the mic or ⌥Space' : 'Off for everyone'
  return <Row icon={<I icon={Mic01Icon} size={20} className="text-hue-red" />} title="Dictation" note={voice && note}>
    {voice && !none && (admin ? <DropdownMenu>
      <DropdownMenuTrigger aria-label="Dictation provider" className={SOFT_TRIGGER} disabled={setVoice.isPending}>
        {current ? <Glyph name={glyphOf(current)} size={16} /> : <I icon={MicOff01Icon} size={16} className="text-mute" />}
        <span className="min-w-0 flex-1 truncate text-left">{current?.name ?? 'Off'}</span>
        <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
      </DropdownMenuTrigger>
      <MenuCard label="Dictation">
        {VOICE_PROVIDERS.map((id) => {
          const choice = voice.choices.find((each) => each.id === id)
          const name = choice?.name ?? providerInfo(id).name
          return <Choice key={id} icon={<Glyph name={glyphOf({ id, name })} size={16} />} name={name} disabled={!choice} selected={voice.provider === id} onClick={() => setVoice.mutate(id, { onError: toastError })} />
        })}
        <Choice icon={<I icon={MicOff01Icon} size={16} className="text-mute" />} name="Off" selected={voice.provider === null} onClick={() => setVoice.mutate(null, { onError: toastError })} />
      </MenuCard>
    </DropdownMenu> : <span className="text-[13px] text-ink">{current?.name ?? 'Off'}</span>)}
  </Row>
}

function glyphOf({ id, name }: { id: VoiceProviderId; name: string }): BrandName {
  return id === 'credits' || (id === 'openrouter' && name !== providerInfo(id).name) ? 'openhut' : id
}

function WebsiteRow() {
  const admin = useIsAdmin()
  const settings = useInstallSettings(admin)
  const me = useMe().data
  const update = useUpdateInstallSettings()
  const website = (admin ? settings.data?.website : me?.website) ?? ''
  if (!admin) return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={website.replace(/^https?:\/\//, '') || 'Not set'} />
  return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={isPhone() ? 'Its logo shows at the top of the agent list' : 'Its logo shows at the top of the sidebar'} wide>
    <SaveField key={website} name="website" label="Website" value={website.replace(/^https?:\/\//, '')} placeholder="example.com" onSave={(value) => update.mutate({ website: value }, { onError: toastError })} />
  </Row>
}
