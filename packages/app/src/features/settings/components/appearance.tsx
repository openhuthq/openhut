import { ComputerIcon, Moon02Icon, Sun03Icon } from '@hugeicons/core-free-icons'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { I, Row, Rows } from '@/components/kit'
import { setTheme, useLook, useTheme, type Theme } from '@/lib/theme'

const THEMES = [
  { value: 'system', name: 'System', icon: ComputerIcon },
  { value: 'light', name: 'Light', icon: Sun03Icon },
  { value: 'dark', name: 'Dark', icon: Moon02Icon },
] as const

export function AppearanceSettings() {
  const theme = useTheme()
  const look = useLook()
  return <Rows>
    <Row icon={<I icon={look === 'dark' ? Moon02Icon : Sun03Icon} size={20} className="text-hue-slate" />} title="Theme">
      <ToggleGroup variant="segmented" aria-label="Theme" value={theme} onPick={(value) => setTheme(value as Theme)}>
        {THEMES.map(({ value, name, icon }) => <ToggleGroupItem key={value} value={value} className="text-[13px]"><I icon={icon} size={14} />{name}</ToggleGroupItem>)}
      </ToggleGroup>
    </Row>
  </Rows>
}
