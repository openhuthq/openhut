import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { BIG, EntryScreen } from '@/features/auth/entry'
import { type CloudMe } from '@/lib/cloud'
import { slugOf } from '@/lib/org-slug'
import { formValues } from '@/lib/form'
import { Redirect, usePath } from '@/lib/router'
import { useCreateOrg, useMe, useSlug } from '@/cloud/api'
import { authCall } from '@/lib/auth-call'
import { TwoFactorPage } from '@/features/auth/two-factor'

const TERMS_LINK = 'text-body underline underline-offset-2 hover:text-ink'
const SLUG_REASONS = { taken: 'That name is taken. Try another.', reserved: 'That name isn’t available. Try another.', invalid: 'Use letters or numbers.' }

export function CloudApp() {
  const path = usePath()
  const me = useMe()
  if (path === '/two-factor') return <TwoFactorPage />
  if (me.isPending) return null
  if (me.isError) return <EntryScreen title="Cloud didn’t answer" mood="worried" line={me.error.message}>
    <Button type="button" className={BIG} onClick={() => void me.refetch()}>Try again</Button>
  </EntryScreen>
  if (!me.data) return <SignIn to={path} />
  if (!me.data.approved) return <Waitlist email={me.data.email} />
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
  const failed = new URLSearchParams(location.search).get('error')
  const [sent, setSent] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  if (sent) return <EntryScreen title="Check your email" mood="asleep" line={<>We sent a sign-in link to <span className="text-ink">{sent}</span>. It works once, for 10 minutes.</>}
    foot={<Button type="button" variant="link" className="h-auto p-0 text-[13px] font-normal text-mute" onClick={() => setSent(undefined)}>Use a different email</Button>} />
  return <EntryScreen title="Sign in to OpenHut"
    foot={<span>By continuing, you agree to the <a className={TERMS_LINK} href="https://openhut.dev/terms">Terms</a> and <a className={TERMS_LINK} href="https://openhut.dev/privacy">Privacy Policy</a>.</span>}>
    <ErrorNote message={error ?? (failed ? SIGN_IN_ERRORS[failed] ?? SIGN_IN_ERRORS.google : undefined)} />
    <a href={`/auth/google?to=${encodeURIComponent(to)}`} target="_self" className={`${BIG} inline-flex items-center rounded-lg border border-hair text-ink no-underline hover:bg-hover`}><Glyph name="google_sign_in" size={16} />Continue with Google</a>
    <div className="flex items-center gap-3 text-xs text-mute before:h-px before:flex-1 before:bg-hair after:h-px after:flex-1 after:bg-hair">or</div>
    <form className="flex flex-col gap-3" noValidate onSubmit={(event) => {
      event.preventDefault()
      const email = formValues(event)('email').trim()
      if (!email.includes('@')) return setError('Enter your email address.')
      setBusy(true)
      setError(undefined)
      authCall('/sign-in/magic-link', { email, callbackURL: to }).then(() => setSent(email), (err: Error) => setError(err.message)).finally(() => setBusy(false))
    }}>
      <Input name="email" type="email" aria-label="Email" required autoComplete="email" placeholder="you@company.com" className="h-10 text-base" />
      <Button type="submit" variant="secondary" className={BIG} disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</Button>
    </form>
  </EntryScreen>
}

const SIGN_IN_ERRORS: Record<string, string> = {
  google: 'Google sign-in didn’t finish. Try again.',
  expired: 'That sign-in link expired or was already used. Send a new one.',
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
      <Input id="org-name" className="h-10 text-base" name="name" required maxLength={60} autoComplete="organization" autoFocus defaultValue={me.suggestion.name} onInput={(event) => setName(event.currentTarget.value)} />
      {check?.available === false
        ? <p className="m-0 text-[13px] text-fail">{SLUG_REASONS[check.reason ?? 'taken']}</p>
        : <p className="m-0 text-[13px] text-mute">{location.host}/<span className="text-ink">{address}</span></p>}
      </div>
      <Button type="submit" className={BIG} disabled={blocked}>{create.isPending ? 'Continue…' : 'Continue'}</Button>
    </form>
  </EntryScreen>
}
