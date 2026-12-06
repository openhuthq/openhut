import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { BIG, EntryScreen } from '@/features/auth/entry'
import { type CloudMe, type OrgStatus } from '@/lib/cloud'
import { slugOf } from '@/lib/org-slug'
import { dollars } from '@/lib/credits'
import { formValues } from '@/lib/form'
import { CLOUD_KEY } from '@/lib/query-keys'
import { navigate, Redirect, usePath } from '@/lib/router'
import { SampleProduct } from '@/cloud/backdrop'
import { useBilling, useCreateOrg, useMe, useSlug, useStatus, useWake } from '@/cloud/api'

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
  const starting = path.match(/^\/start\/([^/]+)$/)?.[1]
  if (starting) return <Starting slug={starting} me={me.data} />
  if (path === '/billing') return <BillingPage me={me.data} />
  if (path === '/new' || (path === '/' && me.data.orgs.length === 0)) return <NameStep me={me.data} />
  const first = me.data.orgs[0]
  if (path === '/' && first) return first.state === 'ready' ? <Go to={`/${first.slug}/`} /> : <Redirect to={`/start/${first.slug}`} />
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
  const client = useQueryClient()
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
      create.mutate({ name: typed, slug: address }, { onSuccess: (made) => { void client.invalidateQueries({ queryKey: CLOUD_KEY }); navigate(`/start/${made.slug}`) } })
    }}>
      <ErrorNote message={create.error?.message} />
      <div className="flex flex-col overflow-hidden rounded-[10px] border border-mid bg-card [transition:border-color_.15s,box-shadow_.15s] focus-within:border-ink focus-within:shadow-[0_0_0_3px_var(--hair)]">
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

function Starting({ slug, me }: { slug: string; me: CloudMe }) {
  const status = useStatus(slug)
  const wake = useWake(slug)
  const name = me.orgs.find((org) => org.slug === slug)?.name ?? slug
  const state = status.data?.state
  const wakeNow = wake.mutate
  useEffect(() => { if (state === 'ready') location.replace(`/${slug}/`) }, [state, slug])
  useEffect(() => { if (state === 'asleep') wakeNow() }, [state, wakeNow])
  if (status.isError) return <EntryScreen backdrop={BACKDROP} title="Cloud didn’t answer" mood="worried" line={status.error.message}>
    <Button type="button" variant="primary" className={BIG} onClick={() => void status.refetch()}>Try again</Button>
  </EntryScreen>
  if (state === 'failed') return <EntryScreen backdrop={BACKDROP} title={`${name} didn’t start`} mood="worried" line={status.data?.error ?? 'Its computer didn’t answer in time. Nothing is lost.'}>
    <Button type="button" variant="primary" className={BIG} disabled={wake.isPending} onClick={() => wake.mutate(undefined, { onSettled: () => void status.refetch() })}>{wake.isPending ? 'Trying again…' : 'Try again'}</Button>
  </EntryScreen>
  return <EntryScreen backdrop={BACKDROP} title={`Starting ${name}`} mood="building" moving line="Your organization gets its own computer.">
    {status.data && <Steps steps={status.data.steps} />}
  </EntryScreen>
}

function Steps({ steps }: { steps: OrgStatus['steps'] }) {
  const seconds = useSeconds()
  const current = steps.findIndex((step) => !step.done)
  return <ol className="m-0 flex w-full list-none flex-col rounded-xl border border-hair p-0 text-left text-[14px]/[20px]">
    {steps.map((step, index) => <li key={step.label} className="flex h-11 items-center gap-2.5 border-hair px-3.5 not-last:border-b">
      <StepMark done={step.done} now={index === current} />
      <span className={step.done || index === current ? 'flex-1 text-ink' : 'flex-1 text-mute'}>{step.label}</span>
      {index === current && <span className="text-[12.5px] text-mute tabular-nums">{seconds}s</span>}
    </li>)}
  </ol>
}

function StepMark({ done, now }: { done: boolean; now: boolean }) {
  if (done) return <I icon={Tick02Icon} size={15} className="shrink-0 text-pass" />
  if (now) return <Spinner className="mt-0" />
  return <span aria-hidden className="size-3.5 shrink-0 rounded-full border border-dashed border-mid" />
}

function useSeconds() {
  const [started] = useState(Date.now)
  const [now, setNow] = useState(started)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return Math.round((now - started) / 1000)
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
