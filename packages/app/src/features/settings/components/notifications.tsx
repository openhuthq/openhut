import type { IconSvgElement } from '@hugeicons/react'
import { CheckmarkCircle02Icon, Clock01Icon, Message01Icon, Notification01Icon } from '@hugeicons/core-free-icons'
import type { PushSettings, UpdatePushSettings } from '@openhut/common/team/push.ts'
import { Switch } from '@/components/ui/switch'
import { ErrorNote } from '@/components/error-note'
import { Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { usePushSettings, useUpdatePushSettings } from '@/db/push'

type Key = 'on' | 'mine' | 'routines' | 'work'

const ROWS: { key: Key; icon: IconSvgElement; hue: string; title: string; note: string }[] = [
  { key: 'on', icon: Notification01Icon, hue: 'text-hue-blue', title: 'Push to my phone', note: 'Only when a bot messages you and you haven’t seen it in the app' },
  { key: 'mine', icon: Message01Icon, hue: 'text-hue-violet', title: 'Replies to my messages', note: 'A bot answers something you asked' },
  { key: 'routines', icon: Clock01Icon, hue: 'text-hue-green', title: 'Messages my bots send on their own', note: 'Routines, webhook alerts and posts' },
  { key: 'work', icon: CheckmarkCircle02Icon, hue: 'text-hue-amber', title: 'Finished work I started', note: 'Claude Code, Codex or a delegated thread reports back' },
]

const PHONE_SWITCH = 'phone:data-[size=default]:h-7 phone:data-[size=default]:w-12 phone:after:-inset-y-2.5 phone:[&>[data-slot=switch-thumb]]:size-6'

export function NotificationSettings() {
  const settings = usePushSettings()
  const update = useUpdatePushSettings()
  if (!settings.data) return settings.error ? <ErrorNote message={settings.error.message} /> : <SettingsSkeleton />
  const data: PushSettings = settings.data
  const set = (patch: UpdatePushSettings) => update.mutate(patch)
  return <Section title="On your phone">
    <ErrorNote message={update.error?.message} />
    <Rows>
      {ROWS.map((row) => <Row key={row.key} icon={<I icon={row.icon} size={20} className={row.hue} />} title={row.title} note={row.note}>
        <Switch className={PHONE_SWITCH} disabled={update.isPending || (row.key !== 'on' && !data.on)} checked={data[row.key]} aria-label={row.title} onCheckedChange={(on) => set({ [row.key]: on })} />
      </Row>)}
    </Rows>
    <p className="m-0 px-2.5 text-caption text-mute">Set one bot to only replies to you, or off, in that bot’s settings.</p>
  </Section>
}
