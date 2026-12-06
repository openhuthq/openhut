import { Building03Icon, ComputerIcon, Download04Icon, Globe02Icon, Mic01Icon, Moon02Icon, SmartPhone01Icon, Sun03Icon, MicOff01Icon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { I, MenuCard, PILL, Row, Rows, SOFT_TRIGGER } from '@/components/kit'
import { formValues } from '@/lib/form'
import { useIsAdmin, useMe, useOwner, useUpdateMe } from '@/lib/queries/people'
import { PersonFace } from '@/components/custom/person-face'
import { personName } from '@/lib/format'
import { useInstallSettings, useUpdateInstallSettings } from '@/lib/queries/install-settings'
import { setTheme, useLook, useTheme, type Theme } from '@/lib/theme'
import { toastError } from '@/lib/toast'
import { isPhone } from '@/lib/native'
import { useSetVoice, useVoice } from '@/lib/dictation'
import { Glyph } from '@/components/glyph'
import type { BrandName } from '@/components/brand-icons'
import { providerInfo, type VoiceProviderId } from '@openhut/common/models/provider.ts'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const THEMES = [
  { value: 'system', name: 'System', icon: isPhone() ? SmartPhone01Icon : ComputerIcon },
  { value: 'light', name: 'Light', icon: Sun03Icon },
  { value: 'dark', name: 'Dark', icon: Moon02Icon },
] as const

export function GeneralSettings() {
  const admin = useIsAdmin()
  return <Rows><TeamNameRow /><WebsiteRow />{admin && <ExportRow />}</Rows>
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
      <SaveField key={name} name="name" label="Name" value={me?.user.name ?? ''} placeholder="Your name" pending={update.isPending} onSave={(value) => update.mutate(value, { onError: toastError })} />
    </Row>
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
    <SaveField key={name} name="name" label="Team name" value={name} placeholder="Acme" pending={update.isPending} onSave={(value) => update.mutate({ name: value }, { onError: toastError })} />
  </Row>
}

function SaveField({ name, label, value, placeholder, pending, onSave }: { name: string; label: string; value: string; placeholder: string; pending: boolean; onSave: (value: string) => void }) {
  return <form className="flex min-w-0 items-center gap-1.5" onSubmit={(event) => onSave(formValues(event)(name).trim())}>
    <Input name={name} aria-label={label} defaultValue={value} placeholder={placeholder} maxLength={80} autoComplete="off" enterKeyHint="done" className="w-[200px] phone:h-11 phone:w-auto phone:min-w-0 phone:flex-1 phone:text-[16px]"
      onBlur={(event) => { if (isPhone() && event.currentTarget.value.trim() !== value) event.currentTarget.form?.requestSubmit() }} />
    <Button type="submit" variant="ghost" className={cn(PILL, 'phone:hidden')} disabled={pending}>Save</Button>
  </form>
}

export function AppearanceSettings() {
  const theme = useTheme()
  const look = useLook()
  return <>
  <Rows>
    <Row icon={<I icon={look === 'dark' ? Moon02Icon : Sun03Icon} size={20} className="text-hue-slate" />} title="Theme" note={isPhone() ? 'On this phone' : 'In this browser'} wide>
      <ToggleGroup variant="segmented" aria-label="Theme" value={theme} onPick={(value) => setTheme(value as Theme)} className="phone:grid phone:w-full phone:grid-cols-3">
        {THEMES.map(({ value, name, icon }) => <ToggleGroupItem key={value} value={value} className="text-[13px] phone:justify-center phone:text-[15px]"><I icon={icon} size={14} />{name}</ToggleGroupItem>)}
      </ToggleGroup>
    </Row>
  </Rows>
  </>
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
  const note = none ? <>Needs an OpenRouter or OpenAI key. <a href="/settings/models" className="text-mute underline">Add one in Models</a></> : current ? 'Talk into the composer with the mic or ⌥Space' : 'Off for everyone'
  return <Row icon={<I icon={Mic01Icon} size={20} className="text-hue-red" />} title="Dictation" note={voice && note}>
    {voice && !none && (admin ? <DropdownMenu>
      <DropdownMenuTrigger aria-label="Dictation provider" className={cn(SOFT_TRIGGER, 'min-w-[190px] gap-2')} disabled={setVoice.isPending}>
        {current ? <Glyph name={glyphOf(current)} size={16} /> : <I icon={MicOff01Icon} size={16} className="text-mute" />}
        <span className="min-w-0 flex-1 truncate text-left">{current?.name ?? 'Off'}</span>
        <I icon={UnfoldMoreIcon} size={12} className="text-mute" />
      </DropdownMenuTrigger>
      <MenuCard label="Dictation">{[...voice.choices, { id: null, name: 'Off' }].map((choice) => <DropdownMenuCheckboxItem key={choice.id ?? 'off'} checked={voice.provider === choice.id}
        onCheckedChange={() => setVoice.mutate(choice.id, { onError: toastError })}>{choice.id ? <Glyph name={glyphOf({ id: choice.id, name: choice.name })} size={16} /> : <I icon={MicOff01Icon} size={16} className="text-mute" />}<span className="min-w-0 truncate">{choice.name}</span></DropdownMenuCheckboxItem>)}</MenuCard>
    </DropdownMenu> : <span className="text-[13px] text-ink">{current?.name ?? 'Off'}</span>)}
  </Row>
}

function glyphOf({ id, name }: { id: VoiceProviderId; name: string }): BrandName {
  return id === 'openrouter' && name !== providerInfo(id).name ? 'openhut' : id
}

function WebsiteRow() {
  const admin = useIsAdmin()
  const settings = useInstallSettings(admin)
  const me = useMe().data
  const update = useUpdateInstallSettings()
  const website = (admin ? settings.data?.website : me?.website) ?? ''
  if (!admin) return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={website.replace(/^https?:\/\//, '') || 'Not set'} />
  return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={isPhone() ? 'Its logo shows at the top of the agent list' : 'Its logo shows at the top of the sidebar'} wide>
    <form key={website} className="flex min-w-0 items-center gap-1.5" onSubmit={(event) => update.mutate({ website: formValues(event)('website') }, { onError: toastError })}>
      <Input name="website" aria-label="Website" defaultValue={website.replace(/^https?:\/\//, '')} placeholder="example.com" autoComplete="off" enterKeyHint="done" className="w-[200px] phone:h-11 phone:w-auto phone:min-w-0 phone:flex-1 phone:text-[16px]"
        onBlur={(event) => { if (isPhone() && event.currentTarget.value.trim() !== website.replace(/^https?:\/\//, '')) event.currentTarget.form?.requestSubmit() }} />
      <Button type="submit" variant="ghost" className={cn(PILL, 'phone:hidden')} disabled={update.isPending}>Save</Button>
    </form>
  </Row>
}
