import { useEffect, useState } from 'react'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Glyph } from '@/components/glyph'
import { useCreatePerson, useCreateSession, useFinishReset, useInviteLink, useStartReset } from '@/features/auth/api'
import { useSetup } from '@/lib/queries/setup'
import { AuthForm, BIG, EntryScreen } from '@/features/auth/entry'
import { CredentialFields } from '@/features/auth/credential-fields'
import { fieldError } from '@/lib/api-client'
import { formValues } from '@/lib/form'
import { Redirect } from '@/lib/router'
import { authCall } from '@/lib/auth-call'

const query = (name: string) => new URLSearchParams(location.search).get(name) ?? ''
const QUIET = 'h-auto text-[13px] font-normal text-mute'

export function SetupPage() {
  const setup = useSetup()
  const createPerson = useCreatePerson()
  // The app sends a signed-out visitor on to /login ("Welcome back"); a signed-in one stays.
  if (setup.data?.open === false) return <Redirect to="/" />
  return <AuthForm title="Create your account" line="You’re first here, so this is the owner account." error={createPerson.error}
    fields={['email', 'password']} busy={createPerson.isPending} button="Create account" foot="After this, people join by invite link."
    onSubmit={(event) => {
      const field = formValues(event)
      createPerson.mutate({ email: field('email'), password: field('password') })
    }}>
    <CredentialFields error={createPerson.error} />
  </AuthForm>
}

const QUERY_ERRORS: Record<string, Error> = {
  google: new Error('That Google account can’t sign in here. Use one on the team, or your email and password.'),
  phone: new Error('That phone code expired or was already used. Make a new one in Settings › Phone, or sign in here.'),
}

export function SignInPage() {
  const setup = useSetup().data
  const createSession = useCreateSession()
  const [forgot, setForgot] = useState(false)
  const [linking, setLinking] = useState(false)
  if (setup?.open) return <Redirect to={`/setup${location.search}`} />
  if (setup?.cloudUrl) return <CloudSignIn to={setup.cloudUrl} />
  if (forgot) return <ForgotPassword onBack={() => setForgot(false)} />
  if (linking) return <EmailLink onBack={() => setLinking(false)} />
  return <AuthForm title="Welcome back" line="Sign in to OpenHut." error={createSession.error ?? QUERY_ERRORS[query('error') ?? ''] ?? null}
    fields={['email', 'password']} busy={createSession.isPending} button="Sign in"
    foot={<span>No account? Ask the owner for an invite.{setup?.passwordReset && <> · <Button type="button" variant="link" className={QUIET} onClick={() => setForgot(true)}>Forgot password</Button></>}</span>}
    onSubmit={(event) => {
      const field = formValues(event)
      createSession.mutate({ email: field('email'), password: field('password') })
    }}>
    {setup?.googleSignIn && <a href="/api/google-sign-in" className={`${BIG} inline-flex items-center rounded-lg border border-hair text-ink no-underline hover:bg-hover`}><Glyph name="google_sign_in" size={16} />Continue with Google</a>}
    {setup?.passwordReset && <Button type="button" variant="outline" className={`${BIG} text-ink`} onClick={() => setLinking(true)}>Email me a sign-in link</Button>}
    {(setup?.passwordReset || setup?.googleSignIn) && <div className="flex items-center gap-3 text-xs text-mute before:h-px before:flex-1 before:bg-hair after:h-px after:flex-1 after:bg-hair">or</div>}
    <Field strong label="Email" error={fieldError(createSession.error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" placeholder="you@company.com" />}</Field>
    <Field strong label="Password" error={fieldError(createSession.error, 'password')}>{(control) => <Input {...control} name="password" type="password" required autoComplete="current-password" />}</Field>
  </AuthForm>
}

function CloudSignIn({ to }: { to: string }) {
  useEffect(() => { location.replace(to) }, [to])
  return null
}

function EmailLink({ onBack }: { onBack: () => void }) {
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const back = <Button type="button" variant="link" className={QUIET} onClick={onBack}>Back to sign in</Button>
  if (sent) return <EntryScreen title="Check your email" mood="asleep" line={<>If <span className="text-ink">{sent}</span> is on the team, a sign-in link is on its way. It works once, for 10 minutes.</>} foot={back} />
  return <AuthForm title="Email me a link" line="No password needed. We’ll email you a link that signs you in." error={error} fields={['email']} busy={busy} button="Send link" foot={back}
    onSubmit={(event) => {
      const email = formValues(event)('email')
      setBusy(true)
      authCall('/sign-in/magic-link', { email, callbackURL: '/' }).then(() => setSent(email), setError).finally(() => setBusy(false))
    }}>
    <Field strong label="Email">{(control) => <Input {...control} name="email" type="email" required autoComplete="email" placeholder="you@company.com" />}</Field>
  </AuthForm>
}

function ForgotPassword({ onBack }: { onBack: () => void }) {
  const start = useStartReset()
  if (start.isSuccess) return <EntryScreen title="Check your email" line="If that email is on the team, a link to pick a new password is on its way. It works for an hour." foot={<Button type="button" variant="link" className={QUIET} onClick={onBack}>Back to sign in</Button>} />
  return <AuthForm title="Forgot password" line="We’ll email you a link to pick a new one." error={start.error} fields={['email']} busy={start.isPending} button="Send link"
    foot={<Button type="button" variant="link" className={QUIET} onClick={onBack}>Back to sign in</Button>}
    onSubmit={(event) => start.mutate({ email: formValues(event)('email') })}>
    <Field strong label="Email" error={fieldError(start.error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" placeholder="you@company.com" />}</Field>
  </AuthForm>
}

export function ResetPage() {
  const finish = useFinishReset()
  return <AuthForm title="Pick a new password" line="You’ll be signed in, and signed out everywhere else." error={finish.error} fields={['password']} busy={finish.isPending} button="Save password"
    onSubmit={(event) => finish.mutate({ token: query('token'), password: formValues(event)('password') })}>
    <Field strong label="New password" hint="8 or more characters." error={fieldError(finish.error, 'password')}>{(control) => <Input {...control} name="password" type="password" required autoComplete="new-password" />}</Field>
  </AuthForm>
}

export function InvitePage({ token }: { token: string }) {
  const invite = useInviteLink(token)
  const createPerson = useCreatePerson()
  if (invite.error) return <EntryScreen title="This link doesn’t work" line={invite.error.message} foot={<a className={QUIET} href="/login">Sign in</a>} />
  if (!invite.data) return <EntryScreen title="Join your team" />
  return <AuthForm title="Join your team" line={`You’re invited as ${invite.data.role === 'admin' ? 'an admin' : 'a member'}. Pick your name and password.`} error={createPerson.error}
    fields={['name', 'email', 'password']} busy={createPerson.isPending} button="Join"
    foot={<span>Have an account? <a className={QUIET} href="/login">Sign in</a></span>}
    onSubmit={(event) => {
      const field = formValues(event)
      createPerson.mutate({ inviteToken: token, name: field('name'), email: field('email'), password: field('password') })
    }}>
    <Field strong label="Your name" error={fieldError(createPerson.error, 'name')}>{(control) => <Input {...control} name="name" required autoComplete="name" maxLength={80} placeholder="Sam Lee" />}</Field>
    <CredentialFields error={createPerson.error} />
  </AuthForm>
}
