import { useEffect, useState } from 'react'
import { CloudIcon, UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Computer } from '@openhut/common/computers.ts'
import { Face, FaceStack } from '@/components/bot-face'
import { ConfirmDialog } from '@/components/confirm-button'
import { CopyButton } from '@/components/copy-button'
import { LoadError } from '@/components/error-note'
import { Bone, Check } from '@/components/rows'
import { Dot, type Tone } from '@/components/status'
import { I } from '@/components/ui/icon'
import { DialogCard } from '@/components/window'
import { DesktopNav, PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuTrigger, Choice, MenuCard } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { DEVICE_ICONS } from '@/lib/computers'
import { formValues } from '@/lib/form'
import { shortDate } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { useBots } from '@/db/bots'
import { sizeOf, useComputers, useConnectCommand, useHomeComputer, useMoveBots, useRemoveComputer, useRenameComputer } from '@/db/computers'
import { useIsAdmin } from '@/db/people'
import { useCloudUrl } from '@/db/setup'
import { open, useOpen } from '@/lib/router'
import { cn } from '@/lib/utils'

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const NAMES = new Intl.ListFormat('en-US', { type: 'conjunction' })
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']

export function ConnectButton({ className }: { className?: string }) {
  return useIsAdmin() ? <Button className={className} onClick={() => open('connect')}>Connect computer</Button> : null
}

export function ComputersSettings() {
  const computers = useComputers()
  const bots = useBots().data ?? []
  const admin = useIsAdmin()
  const cloud = !!useCloudUrl()
  const home = useHomeComputer()
  const [step, id] = (useOpen() ?? '').split(':')
  if (!computers.data && !computers.isPending) return <LoadError of={computers} />
  const chosen = computers.data?.find((each) => each.id === id)
  return <>
    <ConnectButton className="hidden phone:flex" />
    <div className="flex flex-col">
      {computers.data?.map((computer) => <ComputerLine key={computer.id} computer={computer} admin={admin} bots={bots.filter((bot) => bot.computer?.id === computer.id)} />)}
      {!computers.data && <div role="status" aria-label="Loading computers"><Line icon={<span className="size-5 rounded-md bg-soft" />} title={<Bone>Loading name</Bone>} note={<Bone>{cloud ? 'Managed by OpenHut. Uses credits.' : 'Where OpenHut is installed.'}</Bone>} /></div>}
      {computers.data && <Line icon={<I icon={cloud ? CloudIcon : DEVICE_ICONS.server} size={20} className="text-hue-sky" />} title={home} note={cloud ? 'Managed by OpenHut. Uses credits.' : 'Where OpenHut is installed.'} bots={bots.filter((bot) => !bot.computer)} />}
    </div>
    {admin && step === 'connect' && <ConnectDialog />}
    {admin && step === 'agents' && chosen && <BotsDialog computer={chosen} bots={bots} />}
    {admin && step === 'rename' && chosen && <RenameDialog computer={chosen} />}
  </>
}

function Line({ icon, title, note, bots, children }: { icon: React.ReactNode; title: React.ReactNode; note: React.ReactNode; bots?: Bot[]; children?: React.ReactNode }) {
  return <div className="grid grid-cols-[24px_minmax(0,1fr)_auto_148px] items-center gap-x-3 gap-y-2 border-b border-hair px-2.5 py-3.5 text-sm phone:grid-cols-[24px_minmax(0,1fr)_auto] phone:px-1">
    <span className="grid place-items-center">{icon}</span>
    <div className="min-w-0 phone:col-span-2"><span className="flex items-center gap-2 font-medium text-ink">{title}</span><p className="m-0 text-caption wrap-anywhere text-mute">{note}</p></div>
    <span className="flex items-center gap-2 text-caption text-mute phone:col-start-2 phone:row-start-2">
      {!bots && <Bone>1 bot</Bone>}
      {!!bots?.length && <FaceStack overlap size={24} max={4} faces={bots.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={24} label={bot.name} still /> }))} />}
      {bots && (bots.length ? `${bots.length} ${bots.length === 1 ? 'bot' : 'bots'}` : 'No bots yet')}
    </span>
    <span className="flex justify-end phone:col-start-3 phone:row-start-2">{children}</span>
  </div>
}

const STATES: Record<Computer['state'], { tone: Tone; label: string }> = {
  connected: { tone: 'on', label: 'Connected' },
  updating: { tone: 'wait', label: 'Updating' },
  offline: { tone: 'off', label: 'Offline' },
  full: { tone: 'bad', label: 'Disk almost full' },
  outdated: { tone: 'bad', label: 'Needs the command again' },
}

function ComputerLine({ computer, admin, bots }: { computer: Computer; admin: boolean; bots: Bot[] }) {
  const remove = useRemoveComputer()
  const cloud = !!useCloudUrl()
  const [removing, setRemoving] = useState(false)
  const outdated = computer.state === 'outdated'
  const idle = !outdated && !bots.length
  const pick = () => open(`agents:${computer.id}`)
  const { tone, label } = STATES[computer.state]
  return <>
    <Line icon={<I icon={DEVICE_ICONS.server} size={20} className="text-hue-teal" />} bots={bots}
      title={<><span className="truncate">{computer.name}</span><Dot tone={tone} role="img" aria-label={label} /></>} note={noteOf(computer)}>
      {admin && outdated && <Button variant="ghost" size="sm" onClick={() => open('connect')}>Get command</Button>}
      {admin && idle && <Button variant="ghost" size="sm" onClick={pick}>Choose bots</Button>}
      {admin && <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size={outdated || idle ? 'icon-sm' : 'sm'} aria-label={`Manage ${computer.name}`} />}>{outdated || idle ? <I icon={UnfoldMoreIcon} size={14} /> : 'Manage'}</DropdownMenuTrigger>
        <MenuCard label={`Manage ${computer.name}`} row>
          <Choice name="Choose bots" onClick={pick} />
          <Choice name="Rename" onClick={() => open(`rename:${computer.id}`)} />
          <Choice name="Remove" onClick={() => setRemoving(true)} />
        </MenuCard>
      </DropdownMenu>}
    </Line>
    <ConfirmDialog open={removing} onOpenChange={setRemoving} question={`Remove ${computer.name}?`} action="Remove" onConfirm={() => remove.mutateAsync(computer.id)}
      detail={`${bots.length ? `Its bots go back to ${cloud ? 'Cloud and use credits' : 'this server'}. ` : ''}Files your bots left there stay on the computer. To delete them too, run sudo openhut-uninstall on it.`} />
  </>
}

function noteOf(computer: Computer): string {
  if (computer.state === 'updating') return 'Updating. Bots carry on when it’s done.'
  if (computer.state === 'offline') return `Offline since ${when(computer.lastUsedAt ?? computer.createdAt).replace(/^(at|on) /, '')}. It reconnects by itself when it’s back on.`
  if (computer.state === 'full') return 'Disk almost full. Free up space to add more bots.'
  if (computer.state === 'outdated') return 'Run the connect command on it again to finish an update.'
  const last = computer.lastUsedAt ? `Last used ${when(computer.lastUsedAt).replace(/^at /, '')}` : `Connected ${today(computer.createdAt) ? 'today' : when(computer.createdAt)}`
  return [...sizeOf(computer), last].join(' · ')
}

function today(at: string): boolean {
  return new Date(at).toDateString() === new Date().toDateString()
}

function when(at: string): string {
  return today(at) ? `at ${clock.format(new Date(at))}` : `on ${shortDate.format(new Date(at))}`
}

function Head({ title }: { title: string }) {
  return useMedia(PHONE) ? null : <PageHeader as={DialogTitle} trailing={<DesktopNav onClick={() => open()} />} title={title} className="mb-0 w-full px-0" />
}

const CARD = 'w-[480px] gap-4 p-6 whitespace-normal phone:px-4'

function ConnectDialog() {
  const link = useConnectCommand()
  const cloud = !!useCloudUrl()
  const computers = useComputers({ watch: true }).data
  const [before] = useState(() => new Set(computers?.map(({ id }) => id)))
  const joined = computers?.find(({ id }) => !before.has(id))?.id
  useEffect(() => { if (joined) open(`agents:${joined}`) }, [joined])
  const line = link.data?.command
  return <DialogCard phoneTitle="Connect a computer" onClose={() => open()} className={CARD}>
    <Head title="Connect a computer" />
    <p className="m-0 text-sm text-body">Run this on a Linux computer. Bots there {cloud && 'use no compute credits, and '}can’t see your files or your private network.</p>
    <div className="grid gap-2">
      <code className="block rounded-lg bg-hover p-3 text-xs wrap-anywhere">{line ?? 'Getting your command…'}</code>
      {line && <div className="flex items-center justify-between gap-3"><CopyButton text={line} label="Copy" /><span className="text-caption text-mute">Works once, for 10 minutes</span></div>}
    </div>
    {link.error && <p role="alert" className="m-0 text-caption text-fail">{link.error.message}</p>}
    <p role="status" className="m-0 flex items-center gap-2 border-t border-hair pt-4 text-caption text-mute"><Dot tone="wait" />Waiting for your computer…</p>
  </DialogCard>
}

function BotsDialog({ computer, bots }: { computer: Computer; bots: Bot[] }) {
  const move = useMoveBots()
  const cloud = !!useCloudUrl()
  const home = useHomeComputer()
  const here = (bot: Bot) => bot.computer?.id === computer.id
  const [order] = useState(() => [...bots].sort((a, b) => Number(!!a.computer) - Number(!!b.computer)).map(({ id }) => id))
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const on = (bot: Bot) => picked[bot.id] ?? here(bot)
  const moving = bots.filter((bot) => on(bot) !== here(bot))
  const losing = moving.filter((bot) => bot.browser && !bot.computer).map((bot) => bot.name)
  const save = () => move.mutate(moving.map((bot) => ({ agentId: bot.id, computerId: on(bot) ? computer.id : null })), { onSuccess: () => open() })
  return <DialogCard phoneTitle={`Who runs on ${computer.name}?`} onClose={() => open()} className={CARD}>
    <Head title={`Who runs on ${computer.name}?`} />
    <div className="-mx-2 max-h-72 overflow-y-auto">{order.flatMap((id) => bots.filter((bot) => bot.id === id)).map((bot) => <Check key={bot.id} checked={on(bot)} disabled={move.isPending} onChange={() => setPicked({ ...picked, [bot.id]: !on(bot) })}>
      <Face bot={bot} size={28} still />
      <span className="min-w-0 flex-1 truncate text-sm">{bot.name}</span>
      <span className="shrink-0 text-caption text-mute">{bot.computer?.name ?? home}</span>
    </Check>)}</div>
    <p className={cn('m-0 text-caption text-mute', !moving.length && 'invisible')}>{movesText({ cloud, moves: moving.map((bot) => ({ from: bot.computer, here: here(bot) })) }) || 'Nothing moves.'}</p>
    {losing.length > 0 && <p className="m-0 text-caption text-ink">{NAMES.format(losing)} can’t use the browser here.</p>}
    {move.error && <p role="alert" className="m-0 text-caption text-fail">{move.error.message}</p>}
    <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => open()}>Not now</Button>
      <Button disabled={!moving.length || move.isPending} onClick={save}>{move.isPending ? 'Moving…' : `Move ${moving.length === 1 ? '1 bot' : `${moving.length || ''} bots`.trim()}`}</Button></div>
  </DialogCard>
}

function movesText({ cloud, moves }: { cloud: boolean; moves: { from: Bot['computer']; here: boolean }[] }): string {
  const home = cloud ? 'Cloud' : 'this server'
  const said = ({ many, one, more }: { many: (n: string) => string; one: string; more: typeof moves }) => more.length === 1 ? one : many(WORDS[more.length] ?? String(more.length))
  const away = moves.filter((move) => !move.from)
  const other = moves.filter((move) => move.from && !move.here)
  const back = moves.filter((move) => move.here)
  return [
    away.length && said({ more: away, one: `One bot moves from ${home}${cloud ? ' and stops using credits' : ''}. Its files stay on ${home}.`, many: (n) => `${n} bots move from ${home}${cloud ? ' and stop using credits' : ''}. Their files stay on ${home}.` }),
    other.length && said({ more: other, one: 'One bot moves from another computer. Its files stay there.', many: (n) => `${n} bots move from other computers. Their files stay there.` }),
    back.length && said({ more: back, one: `One bot goes back to ${home}${cloud ? ' and uses credits' : ''}. Its files stay here.`, many: (n) => `${n} bots go back to ${home}${cloud ? ' and use credits' : ''}. Their files stay here.` }),
  ].filter(Boolean).join(' ')
}

function RenameDialog({ computer }: { computer: Computer }) {
  const rename = useRenameComputer()
  return <DialogCard phoneTitle="Rename computer" onClose={() => open()} className={CARD}>
    <Head title="Rename computer" />
    <form className="grid gap-3" onSubmit={(event) => rename.mutate({ id: computer.id, name: formValues(event)('name').trim() }, { onSuccess: () => open() })}>
      <label className="grid gap-2 text-sm text-ink">Name<Input name="name" required maxLength={60} autoComplete="off" defaultValue={computer.name} /></label>
      {rename.error && <p role="alert" className="m-0 text-caption text-fail">{rename.error.message}</p>}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => open()}>Cancel</Button><Button type="submit" disabled={rename.isPending}>Save</Button></div>
    </form>
  </DialogCard>
}
