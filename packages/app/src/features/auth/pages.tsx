import { useEffect, useState } from 'react'
import { Email, PASSWORD_MIN, type Invite } from '@openhut/common/team/team.ts'
import { CloudError, useCloud } from '@/lib/cloud'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { useCreatePerson, useCreateSession, useFinishReset, useInviteLink, useJoin, useStartReset } from '@/features/auth/api'
import { setupName } from '@/features/auth/setup-name'
import { signInError } from '@/features/auth/sign-in-error'
import { useSetup } from '@/db/setup'
import { useMe } from '@/db/people'
import { AuthForm, EntryScreen } from '@/features/auth/entry'
import { CredentialFields } from '@/features/auth/credential-fields'
import { fieldError, RequestError } from '@/lib/api-client'
import { formValues } from '@/lib/form'
import { navigate, Redirect } from '@/lib/router'
import { authCall } from '@/lib/auth-call'

const query = (name: string) => new URLSearchParams(location.search).get(name) ?? ''
const QUIET = 'h-auto text-caption font-normal text-mute'

function checkDetails(form: HTMLFormElement, shortest = PASSWORD_MIN) {
  const data = new FormData(form)
  const email = String(data.get('email') ?? '').trim()
  const invalid = (param: string, message: string) => {
    const field = form.elements.namedItem(param)
    if (field instanceof HTMLInputElement) field.focus()
    return new RequestError({ param, message, status: 400 })
  }
  if (data.has('name') && !String(data.get('name')).trim()) return invalid('name', 'Enter your name.')
  if (data.has('email') && !Email.safeParse(email).success) return invalid('email', 'Enter an email address, like you@company.com.')
  if (data.has('password') && String(data.get('password')).length < shortest) return invalid('password', shortest === 1 ? 'Enter your password.' : `Use at least ${shortest} characters.`)
  return null
}

function useChecked(shortest?: number) {
  const [invalid, setInvalid] = useState<Error | null>(null)
  return {
    invalid,
    passes: (form: HTMLFormElement) => {
      const failure = checkDetails(form, shortest)
      setInvalid(failure)
      return !failure
    },
  }
}

function Unreachable({ title, of }: { title: string; of: { error: Error | null; isFetching: boolean; refetch: () => unknown } }) {
  return <EntryScreen title={title} line={of.error?.message}>
    {of.error && <Button size="entry" disabled={of.isFetching} onClick={() => void of.refetch()}>{of.isFetching ? 'Trying…' : 'Try again'}</Button>}
  </EntryScreen>
}

export function SetupPage() {
  const { invalid, passes } = useChecked()
  const setup = useSetup()
  const createPerson = useCreatePerson()
  // The app sends a signed-out visitor on to /login ("Welcome back"); a signed-in one stays.
  if (setup.data?.open === false) return <Redirect to="/" />
  return <AuthForm title="Create your account" line="You’re first here, so this is the owner account." error={invalid ?? createPerson.error}
    fields={['teamName', 'email', 'password']} busy={createPerson.isPending} button="Create account" foot="Usage data shared with openhut.dev includes your bot count and team name. If you leave the name blank, we use your work email domain. Turn sharing off in Settings › Admin."
    onSubmit={(event) => {
      if (!passes(event.currentTarget)) return
      const field = formValues(event)
      createPerson.mutate({ teamName: field('teamName').trim() || undefined, email: field('email').trim(), password: field('password') })
    }}>
    <Field strong label="Team name (optional)" error={fieldError(createPerson.error, 'teamName')}>{(control) => <Input {...control} name="teamName" defaultValue={setupName(location.hash)} autoComplete="off" maxLength={80} placeholder="Your team, company or project" />}</Field>
    <CredentialFields error={invalid ?? createPerson.error} />
  </AuthForm>
}

export function SignInPage() {
  const loading = useSetup()
  const setup = loading.data
  const createSession = useCreateSession()
  const { invalid, passes } = useChecked(1)
  const [forgot, setForgot] = useState(false)
  const [linking, setLinking] = useState(false)
  if (!setup) return <Unreachable title="Welcome back" of={loading} />
  if (setup.open) return <Redirect to={`/setup${location.search}`} />
  if (setup.cloudUrl) return <CloudSignIn to={setup.cloudUrl} />
  if (setup.passwordSignIn && forgot) return <ForgotPassword onBack={() => setForgot(false)} />
  if (linking) return <EmailLink onBack={() => setLinking(false)} />
  const emailSignIn = setup.emailSignIn ?? setup.passwordReset
  const methods = <>
    {setup.googleSignIn && <Button variant="outline" size="entry" href="/api/google-sign-in"><Glyph name="google_sign_in" size={20} />Continue with Google</Button>}
    {emailSignIn && <Button size="entry" variant="outline" onClick={() => setLinking(true)}>Email me a sign-in link</Button>}
  </>
  const failure = invalid ?? createSession.error ?? signInError(location.search)
  const invite = 'No account? Ask the owner for an invite.'
  const line = query('joined') ? 'You’re on the team. Sign in the way you did before.' : 'Sign in to OpenHut.'
  if (!setup.passwordSignIn) return <EntryScreen title="Welcome back" line={line} foot={invite}>
    <ErrorNote message={failure?.message} />
    {methods}
  </EntryScreen>
  return <AuthForm title="Welcome back" line={line} error={failure ?? null}
    fields={['email', 'password']} busy={createSession.isPending} button="Sign in"
    foot={<span>{invite}{setup.passwordReset && <> · <Button variant="quiet" size="text" onClick={() => setForgot(true)}>Forgot password</Button></>}</span>}
    onSubmit={(event) => {
      if (!passes(event.currentTarget)) return
      const field = formValues(event)
      createSession.mutate({ email: field('email').trim(), password: field('password') })
    }}>
    {methods}
    {(emailSignIn || setup.googleSignIn) && <div className="flex items-center gap-3 text-xs text-mute before:h-px before:flex-1 before:bg-hair after:h-px after:flex-1 after:bg-hair">or</div>}
    <Field strong label="Email" error={fieldError(invalid ?? createSession.error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" placeholder="you@company.com" />}</Field>
    <Field strong label="Password" error={fieldError(invalid ?? createSession.error, 'password')}>{(control) => <Input {...control} name="password" type="password" required autoComplete="current-password" />}</Field>
  </AuthForm>
}

function CloudSignIn({ to }: { to: string }) {
  useEffect(() => { location.replace(to) }, [to])
  return null
}

const signInBack = (onClick: () => void) => ({ label: 'Back to sign in', onClick })

function EmailLink({ onBack }: { onBack: () => void }) {
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const { invalid, passes } = useChecked()
  if (sent) return <EntryScreen title="Check your email" line={<>If <span className="break-all text-ink">{sent}</span> is on the team, a sign-in link is on its way. It works once, for 10 minutes.</>} back={signInBack(onBack)} />
  return <AuthForm title="Email me a link" line="No password needed. We’ll email you a link that signs you in." error={invalid ?? error} fields={['email']} busy={busy} button="Send link" back={signInBack(onBack)}
    onSubmit={(event) => {
      if (!passes(event.currentTarget)) return
      const email = formValues(event)('email').trim()
      setBusy(true)
      setError(null)
      authCall('/sign-in/magic-link', { email, callbackURL: '/' }).then(() => setSent(email), setError).finally(() => setBusy(false))
    }}>
    <Field strong label="Email" error={fieldError(invalid ?? error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" placeholder="you@company.com" />}</Field>
  </AuthForm>
}

function ForgotPassword({ onBack }: { onBack: () => void }) {
  const start = useStartReset()
  const { invalid, passes } = useChecked()
  if (start.isSuccess) return <EntryScreen title="Check your email" line="If that email is on the team, a link to pick a new password is on its way. It works for an hour." back={signInBack(onBack)} />
  return <AuthForm title="Forgot password" line="We’ll email you a link to pick a new one." error={invalid ?? start.error} fields={['email']} busy={start.isPending} button="Send link"
    back={signInBack(onBack)}
    onSubmit={(event) => { if (passes(event.currentTarget)) start.mutate({ email: formValues(event)('email').trim() }) }}>
    <Field strong label="Email" error={fieldError(invalid ?? start.error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" placeholder="you@company.com" />}</Field>
  </AuthForm>
}

export function ResetPage() {
  const finish = useFinishReset()
  const setup = useSetup()
  const { invalid, passes } = useChecked()
  if (!setup.data) return <Unreachable title="Pick a new password" of={setup} />
  if (!setup.data.passwordSignIn) return <Redirect to="/login" />
  return <AuthForm title="Pick a new password" line="You’ll be signed in, and signed out everywhere else." error={invalid ?? finish.error} fields={['password']} busy={finish.isPending} button="Save password" back={signInBack(() => navigate('/login', true))}
    onSubmit={(event) => { if (passes(event.currentTarget)) finish.mutate({ token: query('token'), password: formValues(event)('password') }) }}>
    <Field strong label="New password" hint="8 or more characters." error={fieldError(invalid ?? finish.error, 'password')}>{(control) => <Input {...control} name="password" type="password" required autoComplete="new-password" />}</Field>
  </AuthForm>
}

export function InvitePage({ token }: { token: string }) {
  const invite = useInviteLink(token)
  const setup = useSetup()
  const me = useMe()
  const createPerson = useJoin()
  const { invalid, passes } = useChecked()
  if (me.data) return <EntryScreen title="You’re already on this team" line={`You’re signed in as ${me.data.user.email}.`}>
    <Button size="entry" onClick={() => navigate('/', true)}>Open OpenHut</Button>
  </EntryScreen>
  if (invite.error && refused(invite.error)) return <EntryScreen title="This link doesn’t work" line={invite.error.message} foot={<a className={QUIET} href="/login">Sign in</a>} />
  if (!invite.data) return <Unreachable title="Join your team" of={invite} />
  if (!setup.data || me.isPending) return <Unreachable title="Join your team" of={setup} />
  if (setup.data.cloudUrl) return <CloudInvite invite={invite.data} token={token} url={setup.data.cloudUrl} />
  const password = setup.data.passwordSignIn
  return <AuthForm title={invited(invite.data)} line={`You’ll join as ${invite.data.role === 'admin' ? 'an admin' : 'a member'}. ${password ? 'Pick your name and password.' : 'Enter your details, then sign in to continue.'}`} error={invalid ?? createPerson.error}
    fields={['name', 'email', 'password']} busy={createPerson.isPending} button="Join"
    foot={<span>Have an account? <a className={QUIET} href="/login">Sign in</a></span>}
    onSubmit={(event) => {
      if (!passes(event.currentTarget)) return
      const field = formValues(event)
      createPerson.mutate({ inviteToken: token, name: field('name'), email: field('email').trim(), password: password ? field('password') : undefined })
    }}>
    <Field strong label="Your name" error={fieldError(invalid ?? createPerson.error, 'name')}>{(control) => <Input {...control} name="name" required autoComplete="name" maxLength={80} placeholder="Sam Lee" />}</Field>
    {password ? <CredentialFields error={invalid ?? createPerson.error} email={invite.data.email} /> : <Field strong label="Email" error={fieldError(invalid ?? createPerson.error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" defaultValue={invite.data?.email} placeholder="you@company.com" />}</Field>}
  </AuthForm>
}

const refused = (error: Error) => error instanceof RequestError && error.status >= 400 && error.status < 500 && error.status !== 429

function invited({ team, invitedBy }: Invite) {
  if (!invitedBy) return `Join ${team ?? 'your team'}`
  return `${invitedBy} invited you to ${team ?? 'OpenHut'}`
}

function CloudInvite({ invite, token, url }: { invite: Invite; token: string; url: string }) {
  const account = useCloud()
  const join = useJoin()
  const role = invite.role === 'admin' ? 'an admin' : 'a member'
  if (account.isPending) return <EntryScreen title={invited(invite)} line="Checking your account…" />
  if (account.error instanceof CloudError && account.error.status === 401) return <EntryScreen title={invited(invite)}
    line={invite.email ? `Sign in as ${invite.email} to join as ${role}.` : `Sign in to join as ${role}.`}>
    <Button size="entry" onClick={() => location.assign(`${url}/#${location.pathname}`)}>Sign in to join</Button>
  </EntryScreen>
  if (!account.data) return <EntryScreen title="Couldn’t check your account" line="Check your connection and try again.">
    <Button size="entry" onClick={() => void account.refetch()}>Try again</Button>
  </EntryScreen>
  const { name, email } = account.data
  if (invite.email && invite.email !== email) return <EntryScreen title="This invite is for another account"
    line={`You’re signed in as ${email}. Open this link in a private window and sign in as ${invite.email}.`} />
  return <EntryScreen title={invited(invite)} line={`You’ll join as ${role} using ${email}.`}>
    <ErrorNote message={join.error?.message} />
    <Button size="entry" disabled={join.isPending} onClick={() => join.mutate({ inviteToken: token, name: name.trim().slice(0, 80) || email.split('@')[0]!, email })}>{join.isPending ? 'Joining…' : 'Join'}</Button>
  </EntryScreen>
}
