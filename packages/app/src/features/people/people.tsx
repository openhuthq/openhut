import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link01Icon, Mail01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import type { Invite, MemberRole, Person } from '@openhut/common/team/team.ts'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/confirm-button'
import { DropdownMenu, DropdownMenuItem, DropdownMenuTrigger, MenuCard } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Dialog } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Badge } from '@/components/ui/badge'
import { PageAction } from '@/components/ui/page-header'
import { Input } from '@/components/ui/input'
import { useSetup } from '@/db/setup'
import { formValues } from '@/lib/form'
import { ErrorNote, LoadError } from '@/components/error-note'
import { Bone, SettingsSkeleton, Section, Row, Rows } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { afterPageChange, PhoneHeader } from '@/components/push-list'
import { PersonFace } from '@/components/person-face'
import { useCreateInvite, useInvites, useRemovePerson, useResetTwoFactor, useRevokeInvite, useSetRole } from '@/features/people/api'
import { useIsAdmin, useMe, usePeople } from '@/db/people'
import { shortDate } from '@/lib/format'
import { copyText } from '@/lib/clipboard'
import { open, useOpen } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { share } from '@/lib/share'

const ROLE = { owner: 'Owner', admin: 'Admin', member: 'Member' }

const PHONE_BONE = <><Bone>person@example.com</Bone><span className="mt-1 flex"><Badge variant="secondary"><Bone>Admin</Bone></Badge></span></>

export function PeopleSettings() {
  const phone = useMedia(PHONE)
  const people = usePeople()
  const admin = useIsAdmin()
  const me = useMe().data?.user.id
  const invites = useInvites({ enabled: admin })
  if (!people.data) return people.error ? <LoadError of={people} /> : <Section title={<Bone>3 members</Bone>}><SettingsSkeleton rows={Array(3).fill({ title: 'Person name', note: phone ? PHONE_BONE : 'person@example.com' })} /></Section>
  return <div className="flex flex-col gap-6">
    <Section title={people.data.length === 1 ? '1 member' : `${people.data.length} members`}>
      <Rows>
        {people.data.map((person) => <div key={person.id}><PersonRow person={person} you={person.id === me} admin={admin} /></div>)}
      </Rows>
    </Section>
    {admin && !invites.data && <LoadError of={invites} line="Couldn’t load pending invites." />}
    {!!invites.data?.length && <Section title={invites.data.length === 1 ? '1 pending invite' : `${invites.data.length} pending invites`}>
      <Rows>{invites.data.map((invite) => <div key={invite.id}><InviteRow invite={invite} /></div>)}</Rows>
    </Section>}
  </div>
}

const INVITE_ID = 'invite'

function afterRemoval() {
  requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById(INVITE_ID)?.focus() })
}

function InviteRow({ invite }: { invite: Invite }) {
  const revoke = useRevokeInvite(afterRemoval)
  const [asking, setAsking] = useState(false)
  return <>
    <Row icon={<I icon={invite.email ? Mail01Icon : Link01Icon} size={16} className="text-mute" />} title={<span className="phone:whitespace-normal phone:wrap-anywhere">{invite.email ?? `${ROLE[invite.role]} invite link`}</span>}
      note={<>{invite.email ? `${ROLE[invite.role]} · sent` : 'Made'} {shortDate.format(new Date(invite.createdAt))} · <span className="phone:whitespace-nowrap">expires {shortDate.format(new Date(invite.expiresAt))}</span></>}>
      <Button variant="destructive-ghost" size="sm" disabled={revoke.isPending} onClick={() => setAsking(true)}>Revoke</Button>
      <ConfirmDialog open={asking} onOpenChange={setAsking} question="Revoke this invite link?" detail="Anyone who has it can’t join with it anymore." action="Revoke"
        onConfirm={() => revoke.mutate({ id: invite.id })} />
    </Row>
    <Feedback className="px-2.5 pb-2 phone:px-4" error={revoke.error} message={revoke.error?.message} />
  </>
}

function PersonRow({ person, you, admin }: { person: Person; you: boolean; admin: boolean }) {
  const phone = useMedia(PHONE)
  const setRole = useSetRole()
  const remove = useRemovePerson(afterRemoval)
  const resetTwoFactor = useResetTwoFactor()
  const [asking, setAsking] = useState(false)
  const next = person.role === 'admin' ? 'member' : 'admin'
  const badges = <>
    {person.twoFactor && <Badge variant="secondary">2FA</Badge>}
    <Badge variant="secondary" aria-live="polite" aria-atomic><span className="sr-only">{person.name} </span>{ROLE[person.role]}</Badge>
  </>
  return <>
    <Row icon={<PersonFace name={person.name} email={person.email} size={24} />} title={<span className="flex items-center gap-2">{person.name}{you && <span className="text-xs text-mute">You</span>}</span>} note={<>{person.email}{phone && <span className="mt-1 flex flex-wrap gap-2">{badges}</span>}</>}>
      {!phone && badges}
      {admin && person.role !== 'owner' && !you ? <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More options for ${person.name}`} title="More" disabled={setRole.isPending || remove.isPending || resetTwoFactor.isPending} />}><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
        <MenuCard label="More" row>
          <DropdownMenuItem onClick={() => setRole.mutate({ id: person.id, role: next })}>{next === 'admin' ? 'Make admin' : 'Make member'}</DropdownMenuItem>
          {person.twoFactor && <DropdownMenuItem onClick={() => resetTwoFactor.mutate({ id: person.id })}>Turn off two-factor</DropdownMenuItem>}
          <DropdownMenuItem variant="destructive" onClick={() => setAsking(true)}>Remove from team</DropdownMenuItem>
        </MenuCard>
      </DropdownMenu> : <span className="w-7 phone:hidden" />}
      <ConfirmDialog open={asking} onOpenChange={setAsking} question={`Remove ${person.name}?`} detail={`${person.name} is signed out and can’t sign in again. Their bots stay.`} action="Remove"
        onConfirm={() => remove.mutate({ id: person.id })} />
    </Row>
    <Feedback className="px-2.5 pb-2 phone:px-4" error={setRole.error} message={setRole.error?.message} />
    {resetTwoFactor.isSuccess && !person.twoFactor && <Feedback className="px-2.5 pb-2 phone:px-4" message="Two-factor is off. They can turn it back on in Settings › Security." />}
    <Feedback className="px-2.5 pb-2 phone:px-4" error={resetTwoFactor.error} message={resetTwoFactor.error?.message} />
    <Feedback className="px-2.5 pb-2 phone:px-4" error={remove.error} message={remove.error?.message} />
  </>
}

export function InviteButton() {
  const admin = useIsAdmin()
  const opened = useOpen() === 'invite'
  const phone = useMedia(PHONE)
  const invite = useCreateInvite()
  const [role, setRole] = useState<MemberRole>('member')
  const [link, setLink] = useState('')
  const setup = useSetup().data
  const email = setup?.emailSignIn ?? setup?.passwordReset
  const [copied, setCopied] = useState<boolean>()
  const attempt = useRef(0)
  const copy = async (value: string) => {
    const current = ++attempt.current
    setCopied(undefined)
    const ok = await copyText(value)
    if (attempt.current === current) setCopied(ok)
  }
  const missing = invite.isSuccess && !invite.variables.email && !invite.data.link
  const feedback = <>
    <Feedback error={copied === false} message="Couldn’t copy. Select the link and copy it." />
    {copied && <Feedback message="Copied. Send this link yourself." />}
  </>
  const linkField = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!link) return
    if (phone) return afterPageChange(() => linkField.current?.focus())
    linkField.current?.focus()
  }, [phone, link])
  const field = <Input ref={linkField} aria-label="Invite link" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
  const sending = useRef(false)
  const create = (body: { role: MemberRole; email?: string }, onSuccess: (made: { link?: string }) => void) => {
    if (sending.current) return
    sending.current = true
    invite.mutate(body, { onSuccess, onSettled: () => { sending.current = false } })
  }
  const close = () => { attempt.current++; sending.current = false; setCopied(undefined); setLink(''); setRole('member'); invite.reset(); open() }
  const make = () => create({ role }, ({ link: made }) => {
    if (!made) return
    setLink(made)
    if (!phone) void copy(made)
  })
  const send = (event: FormEvent<HTMLFormElement>) => {
    const to = formValues(event)('email')
    create({ role, email: to }, close)
  }
  const byEmail = email && <form className="flex flex-col gap-2" onSubmit={send}>
    <Input name="email" type="email" required autoComplete="off" placeholder="sam@company.com" aria-label="Their email" className={phone ? 'h-11 text-base' : undefined} />
    <Button type="submit" size={phone ? 'block' : 'default'} className="w-full" disabled={invite.isPending}><I icon={Mail01Icon} size={phone ? 16 : 14} />{invite.isPending ? 'Sending…' : 'Send invite'}</Button>
  </form>
  const or = email && <div className="flex items-center gap-2 text-xs text-mute"><span className="h-px flex-1 bg-hair" />or<span className="h-px flex-1 bg-hair" /></div>
  const roles = <>
    <ToggleGroup variant="segmented" aria-label="Role" value={role} onPick={(picked) => setRole(picked === 'admin' ? 'admin' : 'member')} className="grid grid-cols-2">
      <ToggleGroupItem value="member" className="justify-center phone:min-h-11">Member</ToggleGroupItem>
      <ToggleGroupItem value="admin" className="justify-center phone:min-h-11">Admin</ToggleGroupItem>
    </ToggleGroup>
    <span className="text-xs text-body phone:text-base">{role === 'admin' ? 'Also invites people and changes settings.' : 'Chats with the bots the team shares, and makes their own.'}</span>
  </>
  if (!admin) return null
  if (phone) return <>
    <PageAction id={INVITE_ID} onClick={() => open('invite')}>Invite</PageAction>
    {opened && <Dialog size="full" label="Invite someone" onClose={close} className="flex flex-col">
      <PhoneHeader label="Invite someone" title="Invite someone" onClose={close} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4 [&>*]:shrink-0">
        {link
          ? <>
            {field}
            {typeof navigator.share === 'function' && <Button size="block" onClick={() => void share({ url: link })}>Share</Button>}
            <Button variant="secondary" size="block" onClick={() => void copy(link)}>Copy link</Button>
            {feedback}
          </>
          : <>
            {roles}
            {byEmail}
            {or}
            <Button size="block" variant={email ? 'secondary' : 'default'} disabled={invite.isPending} onClick={make}><I icon={Link01Icon} size={16} />{invite.isPending ? 'Making the link…' : 'Make invite link'}</Button>
          </>}
        <ErrorNote message={invite.error?.message} />
        <Feedback error={missing} message="No invite link was returned. Check pending invites before trying again." />
        <span className="text-sm text-mute">Works once, for 7 days. They pick their name and password.</span>
      </div>
    </Dialog>}
  </>
  return <Popover open={opened} onOpenChange={(on) => on ? open('invite') : close()}>
    <PopoverTrigger render={<PageAction id={INVITE_ID} />}>Invite</PopoverTrigger>
    <PopoverContent className="w-[280px] gap-2.5 text-sm">
      {link ? <>
        {field}
        <Button onClick={() => void copy(link)}>Copy link</Button>
        {feedback}
      </> : <>
        {roles}
        {byEmail}
        {or}
        <Button variant={email ? 'secondary' : 'default'} className="w-full" disabled={invite.isPending} onClick={make}><I icon={Link01Icon} size={14} />{invite.isPending ? 'Making the link…' : 'Copy invite link'}</Button>
      </>}
      <ErrorNote message={invite.error?.message} />
      <Feedback error={missing} message="No invite link was returned. Check pending invites before trying again." />
      <span className="text-xs text-mute">{email ? 'Either way, it works once, for 7 days.' : 'Works once, for 7 days. They pick their name and password.'}</span>
    </PopoverContent>
  </Popover>
}
