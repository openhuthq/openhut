import { ComputerIcon, Globe02Icon, Moon02Icon, SmartPhone01Icon, Sun03Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { I, PILL, Row, Rows } from '@/components/kit'
import { formValues } from '@/lib/form'
import { useIsAdmin, useMe, useOwner } from '@/lib/queries/people'
import { PersonFace } from '@/components/custom/person-face'
import { personName } from '@/lib/format'
import { useInstallSettings, useUpdateInstallSettings } from '@/lib/queries/install-settings'
import { setTheme, useLook, useTheme, type Theme } from '@/lib/theme'
import { toastError } from '@/lib/toast'
import { isPhone } from '@/lib/native'

const THEMES = [
  { value: 'system', name: 'System', icon: isPhone() ? SmartPhone01Icon : ComputerIcon },
  { value: 'light', name: 'Light', icon: Sun03Icon },
  { value: 'dark', name: 'Dark', icon: Moon02Icon },
] as const

export function GeneralSettings() {
  return <Rows><WebsiteRow /></Rows>
}

export function ProfileSettings() {
  const email = useOwner()
  const me = useMe().data
  const name = me?.user.name || personName(email)
  return <Rows>
    <Row icon={<PersonFace name={name} email={email} size={24} />} title={name} note={email} />
  </Rows>
}

export function AppearanceSettings() {
  const theme = useTheme()
  const look = useLook()
  return <Rows>
    <Row icon={<I icon={look === 'dark' ? Moon02Icon : Sun03Icon} size={20} className="text-hue-slate" />} title="Theme" note={isPhone() ? 'On this phone' : 'In this browser'} wide>
      <ToggleGroup variant="segmented" aria-label="Theme" value={theme} onPick={(value) => setTheme(value as Theme)} className="phone:grid phone:w-full phone:grid-cols-3">
        {THEMES.map(({ value, name, icon }) => <ToggleGroupItem key={value} value={value} className="text-[13px] phone:justify-center phone:text-[15px]"><I icon={icon} size={14} />{name}</ToggleGroupItem>)}
      </ToggleGroup>
    </Row>
  </Rows>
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
