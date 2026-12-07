import { useEffect, useState } from 'react'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { BIG, EntryScreen } from '@/features/auth/entry'
import { type CloudMe } from '@/lib/cloud'
import { slugOf } from '@/lib/org-slug'
import { dollars } from '@/lib/credits'
import { formValues } from '@/lib/form'
import { Redirect, usePath } from '@/lib/router'
import { SampleProduct } from '@/cloud/backdrop'
import { useBilling, useCreateOrg, useMe, useSlug } from '@/cloud/api'

const QUIET_LINK = 'text-mute no-underline hover:text-ink'
const TERMS_LINK = 'text-body underline underline-offset-2 hover:text-ink'
const BACKDROP = <SampleProduct />
const SLUG_REASONS = { taken: 'Taken', reserved: 'Not available', invalid: 'Use letters or numbers' }

export function CloudApp() {
  const path = usePath()
  const me = useMe()
  if (me.isPending) return null
  if (me.isError) return <EntryScreen backdrop={BACKDROP} title="Cloud didn’t answer" mood="worried" line={me.error.message}>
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
  return <EntryScreen title="Sign in to OpenHut" line="Your team’s agents, on a computer of their own." backdrop={BACKDROP}
    foot={<span>By continuing, you agree to the <a className={TERMS_LINK} href="https://openhut.dev/terms">Terms</a> and <a className={TERMS_LINK} href="https://openhut.dev/privacy">Privacy Policy</a>.</span>}>
    {failed && <ErrorNote message="Google sign-in didn’t finish. Try again." />}
    <a href={`/auth/google?to=${encodeURIComponent(to)}`} target="_self" className={`${BIG} inline-flex items-center rounded-[10px] border border-hair text-ink no-underline hover:bg-hover`}><Glyph name="google_sign_in" size={16} />Continue with Google</a>
    <p className="m-0 text-mute">New here? The same button makes your account.</p>
    <a className={QUIET_LINK} href="https://openhut.dev/docs/install/">Run it on your own computer →</a>
  </EntryScreen>
}

function Waitlist({ email }: { email: string }) {
  return <EntryScreen backdrop={BACKDROP} title="You’re on the list" mood="asleep" line={`We’ll email ${email} when it’s your turn.`} />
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
  return <EntryScreen backdrop={BACKDROP} title="Name your organization" mood="looking" line="Your team’s home on OpenHut. You can rename it later."
    foot={<span>Signed in as {me.email}</span>}>
    <form className="flex w-full flex-col gap-4 text-left" noValidate onSubmit={(event) => {
      const typed = formValues(event)('name').trim()
      if (blocked || !typed) return
      create.mutate({ name: typed, slug: address }, { onSuccess: (made) => location.assign(`/${made.slug}/`) })
    }}>
      <ErrorNote message={create.error?.message} />
      <div className="flex flex-col overflow-hidden rounded-[10px] border border-mid bg-card transition-[border-color] duration-150 focus-within:border-ink">
        <Input variant="lg" aria-label="Organization name" className="rounded-none border-0 text-[15px] focus:shadow-none" name="name" required maxLength={60} autoComplete="organization" autoFocus defaultValue={me.suggestion.name} onInput={(event) => setName(event.currentTarget.value)} />
        <span className="flex h-9 items-center gap-2 border-t border-hair bg-soft px-3 text-[12.5px]/[18px] text-mute">
          <span className="min-w-0 flex-1 truncate">{location.host}/<b className="font-medium text-ink">{address}</b></span>
          <SlugNote available={check?.available} reason={check?.reason} />
        </span>
      </div>
      <Button type="submit" variant="primary" className={BIG} disabled={blocked}>{create.isPending ? 'Continue…' : 'Continue'}</Button>
    </form>
  </EntryScreen>
}

function SlugNote({ available, reason }: { available: boolean | undefined; reason: keyof typeof SLUG_REASONS | undefined }) {
  if (available === undefined) return null
  if (available) return <span className="inline-flex shrink-0 items-center gap-1 text-pass"><I icon={Tick02Icon} size={13} />Available</span>
  return <span className="shrink-0 text-fail">{SLUG_REASONS[reason ?? 'taken']}</span>
}

function BillingPage({ me }: { me: CloudMe }) {
  const billing = useBilling()
  const home = me.orgs[0]
  return <EntryScreen backdrop={BACKDROP} title="Billing" line={billing.data ? `${dollars(billing.data.balance)} left` : undefined}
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
