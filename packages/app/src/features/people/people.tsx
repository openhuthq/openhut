import { useState, type FormEvent } from 'react'
import { Link01Icon, Mail01Icon, MoreHorizontalIcon, PlusSignIcon } from '@hugeicons/core-free-icons'
import type { Invite, MemberRole, Person } from '@openhut/common/team/team.ts'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-button'
import { DropdownMenu, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { useSetup } from '@/lib/queries/setup'
import { formValues } from '@/lib/form'
import { ErrorNote } from '@/components/error-note'
import { I, MenuCard, Loading, PILL, Section, Row, Rows, TINT } from '@/components/kit'
import { PersonFace } from '@/components/custom/person-face'
import { useCreateInvite, useInvites, useRemovePerson, useResetTwoFactor, useRevokeInvite, useSetRole } from '@/features/people/api'
import { useIsAdmin, useMe, usePeople } from '@/lib/queries/people'
import { shortDate } from '@/lib/format'
import { copyText } from '@/lib/clipboard'
import { open, useOpen } from '@/lib/router'
import { toast, toastError, toastFailed } from '@/lib/toast'
import { share } from '@/lib/share'
import { cn } from '@/lib/utils'

const ROLE = { owner: 'Owner', admin: 'Admin', member: 'Member' }

export function PeopleSettings() {
  const people = usePeople()
  const admin = useIsAdmin()
  const me = useMe().data?.user.id
  const invites = useInvites({ enabled: admin })
  if (!people.data) return people.error ? <ErrorNote message={people.error.message} /> : <Loading />
  return <div className="flex flex-col gap-6">
    <Section title={people.data.length === 1 ? '1 member' : `${people.data.length} members`} action={admin ? <InviteButton /> : undefined}>
      <Rows>
        {people.data.map((person) => <div key={person.id}><PersonRow person={person} you={person.id === me} admin={admin} /></div>)}
      </Rows>
    </Section>
    {!!invites.data?.length && <Section title={invites.data.length === 1 ? '1 pending invite' : `${invites.data.length} pending invites`}>
      <Rows>{invites.data.map((invite) => <div key={invite.id}><InviteRow invite={invite} /></div>)}</Rows>
    </Section>}
  </div>
}

function InviteRow({ invite }: { invite: Invite }) {
  const revoke = useRevokeInvite()
  const [asking, setAsking] = useState(false)
  return <Row icon={<I icon={invite.email ? Mail01Icon : Link01Icon} size={16} className="text-mute" />} title={invite.email ?? `${ROLE[invite.role]} invite link`}
    note={`${invite.email ? `${ROLE[invite.role]} · sent` : 'Made'} ${shortDate.format(new Date(invite.createdAt))} · expires ${shortDate.format(new Date(invite.expiresAt))}`}>
    <Button type="button" variant="destructive" size="sm" disabled={revoke.isPending} onClick={() => setAsking(true)}>Revoke</Button>
    <ConfirmDialog open={asking} onOpenChange={setAsking} question="Revoke this invite link?" detail="Anyone who has it can’t join with it anymore." action="Revoke"
      onConfirm={() => revoke.mutate({ id: invite.id }, { onSuccess: () => toast('Invite link revoked', 'It no longer works.'), onError: toastError })} />
  </Row>
}

function PersonRow({ person, you, admin }: { person: Person; you: boolean; admin: boolean }) {
  const setRole = useSetRole()
  const remove = useRemovePerson()
  const resetTwoFactor = useResetTwoFactor()
  const [asking, setAsking] = useState(false)
  const next = person.role === 'admin' ? 'member' : 'admin'
  return <Row icon={<PersonFace name={person.name} email={person.email} size={24} />} title={<span className="flex items-center gap-2">{person.name}{you && <span className="text-xs text-mute">You</span>}</span>} note={person.email}>
    {person.twoFactor && <Badge variant="secondary">2FA</Badge>}
    <Badge variant="secondary">{ROLE[person.role]}</Badge>
    {admin && person.role !== 'owner' && !you ? <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`More options for ${person.name}`} title="More" disabled={setRole.isPending || remove.isPending} />}><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
      <MenuCard label="More" row>
        <DropdownMenuItem onClick={() => setRole.mutate({ id: person.id, role: next }, { onSuccess: () => toast(`${person.name} is ${next === 'admin' ? 'an admin' : 'a member'} now`), onError: toastError })}>{next === 'admin' ? 'Make admin' : 'Make member'}</DropdownMenuItem>
        {person.twoFactor && <DropdownMenuItem onClick={() => resetTwoFactor.mutate({ id: person.id }, { onSuccess: () => toast(`Two-factor is off for ${person.name}`, 'They sign in with just their email again, and can turn it back on in Settings › Security.'), onError: toastError })}>Turn off two-factor</DropdownMenuItem>}
        <DropdownMenuItem variant="destructive" onClick={() => setAsking(true)}>Remove from team</DropdownMenuItem>
      </MenuCard>
    </DropdownMenu> : <span className="w-7 phone:hidden" />}
    <ConfirmDialog open={asking} onOpenChange={setAsking} question={`Remove ${person.name}?`} detail={`${person.name} is signed out and can’t sign in again. Their agents stay.`} action="Remove"
      onConfirm={() => remove.mutate({ id: person.id }, { onSuccess: () => toast(`${person.name} removed`), onError: toastError })} />
  </Row>
}

function InviteButton() {
  const opened = useOpen() === 'invite'
  const phone = useMedia(PHONE)
  const invite = useCreateInvite()
  const [role, setRole] = useState<MemberRole>('member')
  const [link, setLink] = useState('')
  const email = !!useSetup().data?.passwordReset
  const close = () => { setLink(''); invite.reset(); open() }
  const copy = async (made: string) => {
    if (!await copyText(made)) return toastFailed('Couldn’t copy the link', made)
    toast('Invite link copied', 'Send it to them yourself. It works once, for 7 days.')
  }
  const make = () => invite.mutate({ role }, {
    onSuccess: async ({ link: made = '' }) => {
      if (phone) return setLink(made)
      open()
      await copy(made)
    },
  })
  const send = (event: FormEvent<HTMLFormElement>) => {
    const to = formValues(event)('email')
    invite.mutate({ role, email: to }, { onSuccess: () => { open(); toast('Invite sent', `${to} gets an email with a link to join. It works once, for 7 days.`) } })
  }
  const byEmail = email && <form className="flex flex-col gap-2" onSubmit={send}>
    <Input name="email" type="email" required autoComplete="off" placeholder="sam@company.com" aria-label="Their email" className={phone ? 'h-11 text-base' : undefined} />
    <Button type="submit" size={phone ? 'lg' : 'default'} className="w-full" disabled={invite.isPending}><I icon={Mail01Icon} size={phone ? 16 : 14} />{invite.isPending ? 'Sending…' : 'Send invite'}</Button>
  </form>
  const or = email && <div className="flex items-center gap-2 text-xs text-mute"><span className="h-px flex-1 bg-hair" />or<span className="h-px flex-1 bg-hair" /></div>
  const roles = <>
    <ToggleGroup variant="segmented" aria-label="Role" value={role} onPick={(picked) => setRole(picked === 'admin' ? 'admin' : 'member')} className="grid grid-cols-2">
      <ToggleGroupItem value="member" className="justify-center">Member</ToggleGroupItem>
      <ToggleGroupItem value="admin" className="justify-center">Admin</ToggleGroupItem>
    </ToggleGroup>
    <span className="text-xs text-body phone:text-base">{role === 'admin' ? 'Also invites people and changes settings.' : 'Chats with the agents the team shares, and makes their own.'}</span>
  </>
  const trigger = <Button type="button" className={cn(PILL, 'gap-1', TINT)} onClick={phone ? () => open('invite') : undefined}><I icon={PlusSignIcon} size={14} />Invite</Button>
  if (phone) return <>
    {trigger}
    {opened && <Dialog size="narrow" label="Invite someone" onClose={close} className="flex flex-col gap-4 px-4 pt-2 pb-[calc(var(--safe-bottom)+16px)]">
      <div className="flex items-center justify-between"><DialogTitle className="text-[24px]/[32px] font-semibold">Invite someone</DialogTitle><Button type="button" variant="bare" className="h-11 px-0 text-base font-semibold text-hue-blue" onClick={close}>Done</Button></div>
      {link
        ? <>
          <p className="m-0 rounded-xl bg-soft px-3 py-3 text-base break-all text-ink">{link}</p>
          {typeof navigator.share === 'function' && <Button type="button" size="lg" className="w-full" onClick={() => void share({ url: link })}>Share</Button>}
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={() => void copy(link)}>Copy link</Button>
        </>
        : <>
          {roles}
          {byEmail}
          {or}
          <Button type="button" size="lg" variant={email ? 'secondary' : 'default'} className="w-full" disabled={invite.isPending} onClick={make}><I icon={Link01Icon} size={16} />{invite.isPending ? 'Making the link…' : 'Make invite link'}</Button>
        </>}
      <ErrorNote message={invite.error?.message} />
      <span className="text-sm text-mute">Works once, for 7 days. They pick their name and password.</span>
    </Dialog>}
  </>
  return <Popover open={opened} onOpenChange={(on) => open(on ? 'invite' : undefined)}>
    <PopoverTrigger render={<Button type="button" className={cn(PILL, 'gap-1', TINT)} />}><I icon={PlusSignIcon} size={14} />Invite</PopoverTrigger>
    <PopoverContent className="w-[280px] gap-2.5 text-sm">
      {roles}
      {byEmail}
      {or}
      <Button type="button" variant={email ? 'secondary' : 'default'} className="w-full" disabled={invite.isPending} onClick={make}><I icon={Link01Icon} size={14} />{invite.isPending ? 'Making the link…' : 'Copy invite link'}</Button>
      <ErrorNote message={invite.error?.message} />
      <span className="text-xs text-mute">{email ? 'Either way, it works once, for 7 days.' : 'Works once, for 7 days. They pick their name and password.'}</span>
    </PopoverContent>
  </Popover>
}
