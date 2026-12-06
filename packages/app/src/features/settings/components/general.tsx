import { ComputerIcon, Globe02Icon, Mic01Icon, Moon02Icon, SmartPhone01Icon, Sun03Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { I, PILL, Row, Rows, Section } from '@/components/kit'
import { formValues } from '@/lib/form'
import { useIsAdmin } from '@/lib/queries/people'
import { useInstallSettings, useUpdateInstallSettings } from '@/lib/queries/install-settings'
import { setTheme, useLook, useTheme, type Theme } from '@/lib/theme'
import { toastError } from '@/lib/toast'
import { isPhone } from '@/lib/native'
import { setDictation, useDictation } from '@/lib/dictation'

const THEMES = [
  { value: 'system', name: 'System', icon: isPhone() ? SmartPhone01Icon : ComputerIcon },
  { value: 'light', name: 'Light', icon: Sun03Icon },
  { value: 'dark', name: 'Dark', icon: Moon02Icon },
] as const

export function GeneralSettings() {
  const theme = useTheme()
  const look = useLook()
  return <>
  <Rows>
    {useIsAdmin() && <WebsiteRow />}
    <Row icon={<I icon={look === 'dark' ? Moon02Icon : Sun03Icon} size={20} className="text-hue-slate" />} title="Theme" note={isPhone() ? 'On this phone' : 'In this browser'} wide>
      <ToggleGroup variant="segmented" aria-label="Theme" value={theme} onPick={(value) => setTheme(value as Theme)} className="phone:grid phone:w-full phone:grid-cols-3">
        {THEMES.map(({ value, name, icon }) => <ToggleGroupItem key={value} value={value} className="text-[13px] phone:justify-center phone:text-[15px]"><I icon={icon} size={14} />{name}</ToggleGroupItem>)}
      </ToggleGroup>
    </Row>
  </Rows>
  <Section title="Voice"><Rows><DictationRow /></Rows></Section>
  </>
}

function DictationRow() {
  const { key, on } = useDictation()
  return <Row icon={<I icon={Mic01Icon} size={20} className="text-hue-red" />} title="Dictation" note={key ? 'Talk into the composer with the mic or ⌥Space' : <>Needs an OpenRouter key. <a href="/settings/models" className="text-mute underline">Add one in Models</a></>}>
    <Switch checked={on} disabled={!key} aria-label="Dictation" onCheckedChange={setDictation} />
  </Row>
}

function WebsiteRow() {
  const settings = useInstallSettings()
  const update = useUpdateInstallSettings()
  const website = settings.data?.website ?? ''
  return <Row icon={<I icon={Globe02Icon} size={20} className="text-hue-blue" />} title="Website" note={isPhone() ? 'Its logo shows at the top of the agent list' : 'Its logo shows at the top of the sidebar'} wide>
    <form key={website} className="flex min-w-0 items-center gap-1.5" onSubmit={(event) => update.mutate({ website: formValues(event)('website') }, { onError: toastError })}>
      <Input name="website" aria-label="Website" defaultValue={website.replace(/^https?:\/\//, '')} placeholder="example.com" autoComplete="off" enterKeyHint="done" className="w-[200px] phone:h-11 phone:w-auto phone:min-w-0 phone:flex-1 phone:text-[16px]"
        onBlur={(event) => { if (isPhone() && event.currentTarget.value.trim() !== website.replace(/^https?:\/\//, '')) event.currentTarget.form?.requestSubmit() }} />
      <Button type="submit" variant="ghost" className={cn(PILL, 'phone:hidden')} disabled={update.isPending}>Save</Button>
    </form>
  </Row>
}
