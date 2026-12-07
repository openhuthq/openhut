import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { BIG, EntryScreen } from '@/features/auth/entry'
import { type CloudMe } from '@/lib/cloud'
import { slugOf } from '@/lib/org-slug'
import { dollars } from '@/lib/credits'
import { formValues } from '@/lib/form'
import { Redirect, usePath } from '@/lib/router'
import { useBilling, useCreateOrg, useMe, useSlug } from '@/cloud/api'

const QUIET_LINK = 'text-mute no-underline hover:text-ink'
const TERMS_LINK = 'text-body underline underline-offset-2 hover:text-ink'
const SLUG_REASONS = { taken: 'That name is taken. Try another.', reserved: 'That name isn’t available. Try another.', invalid: 'Use letters or numbers.' }

export function CloudApp() {
  const path = usePath()
  const me = useMe()
  if (me.isPending) return null
  if (me.isError) return <EntryScreen title="Cloud didn’t answer" mood="worried" line={me.error.message}>
    <Button type="button" variant="primary" className={BIG} onClick={() => void me.refetch()}>Try again</Button>
  </EntryScreen>
  if (!me.data) return <SignIn to={path} />
  if (!me.data.approved) return <Waitlist email={me.data.email} />
  if (path === '/billing') return <BillingPage me={me.data} />
  if (path === '/new' || (path === '/' && me.data.orgs.length === 0)) return <NameStep me={me.data} />
  const first = me.data.orgs[0]
  if (path === '/' && first) return <Go to={`/${first.slug}/`} />
  return <Redirect to="/" />
}

function Go({ to }: { to: string }) {
  useEffect(() => location.replace(to), [to])
  return null
}

function SignIn({ to }: { to: string }) {
  const failed = new URLSearchParams(location.search).has('error')
  return <EntryScreen title="Sign in to OpenHut"
    foot={<span>By continuing, you agree to the <a className={TERMS_LINK} href="https://openhut.dev/terms">Terms</a> and <a className={TERMS_LINK} href="https://openhut.dev/privacy">Privacy Policy</a>.</span>}>
    {failed && <ErrorNote message="Google sign-in didn’t finish. Try again." />}
    <a href={`/auth/google?to=${encodeURIComponent(to)}`} target="_self" className={`${BIG} inline-flex items-center rounded-lg border border-hair text-ink no-underline hover:bg-hover`}><Glyph name="google_sign_in" size={16} />Continue with Google</a>
  </EntryScreen>
}

function Waitlist({ email }: { email: string }) {
  return <EntryScreen title="You’re on the list" mood="asleep" line={`We’ll email ${email} when it’s your turn.`} />
}

function NameStep({ me }: { me: CloudMe }) {
  const create = useCreateOrg()
  const [name, setName] = useState(me.suggestion.name)
  const [settled, setSettled] = useState(name)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(name), 250)
    return () => clearTimeout(timer)
  }, [name])
  const slug = settled === me.suggestion.name ? me.suggestion.slug : slugOf(settled)
  const check = useSlug(slug).data
  const address = check?.slug ?? slug
  const blocked = !slug || check?.available === false || create.isPending
  return <EntryScreen title="Name your organization" mood="looking"
    foot={<span>Signed in as {me.email}</span>}>
    <form className="flex w-full flex-col gap-4 text-left" noValidate onSubmit={(event) => {
      const typed = formValues(event)('name').trim()
      if (blocked || !typed) return
      create.mutate({ name: typed, slug: address }, { onSuccess: (made) => location.assign(`/${made.slug}/`) })
    }}>
      <ErrorNote message={create.error?.message} />
      <div className="flex flex-col gap-1.5">
      <label htmlFor="org-name" className="text-[13px] font-medium">Organization name</label>
      <Input id="org-name" className="h-10 text-[15px]" name="name" required maxLength={60} autoComplete="organization" autoFocus defaultValue={me.suggestion.name} onInput={(event) => setName(event.currentTarget.value)} />
      {check?.available === false
        ? <p className="m-0 text-[13px] text-fail">{SLUG_REASONS[check.reason ?? 'taken']}</p>
        : <p className="m-0 text-[12.5px] text-mute">{location.host}/<span className="text-ink">{address}</span></p>}
      </div>
      <Button type="submit" variant="primary" className={BIG} disabled={blocked}>{create.isPending ? 'Continue…' : 'Continue'}</Button>
    </form>
  </EntryScreen>
}

function BillingPage({ me }: { me: CloudMe }) {
  const billing = useBilling()
  const home = me.orgs[0]
  return <EntryScreen title="Billing" line={billing.data ? `${dollars(billing.data.balance)} left` : undefined}
    foot={home && <a className={QUIET_LINK} href={`/${home.slug}/`} target="_self">Back to {home.name}</a>}>
    <ErrorNote message={billing.error?.message} />
    {billing.data && <ul className="m-0 flex w-full list-none flex-col rounded-xl border border-hair p-0 text-left text-[14px]/[20px]">
      {billing.data.byOrg.map((org) => <li key={org.slug} className="flex h-11 items-center gap-2.5 border-b border-hair px-3.5">
        <span className="min-w-0 flex-1 truncate text-ink">{org.name}</span>
        <span className="text-body tabular-nums">{dollars(org.usd)}</span>
      </li>)}
      <li className="flex h-11 items-center gap-2.5 px-3.5 font-medium">
        <span className="flex-1 text-ink">This month</span>
        <span className="text-ink tabular-nums">{dollars(billing.data.total)}</span>
      </li>
    </ul>}
  </EntryScreen>
}
