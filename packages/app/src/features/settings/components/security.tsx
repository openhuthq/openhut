import { afterPageChange } from '@/components/push-list'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SecurityCheckIcon, SquareLock02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ConfirmButton } from '@/components/confirm-button'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote, LoadError } from '@/components/error-note'
import { ListNote, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { Step } from '@/components/window'
import { QrCode } from '@/components/qr-code'
import { authCall } from '@/lib/auth-call'
import { formValues } from '@/lib/form'
import { AUTH_SESSION_KEY } from '@/lib/query-keys'

type AuthSession = { user: { twoFactorEnabled: boolean } } | null
type Enabled = { totpURI: string; backupCodes: string[] }
type Action = 'enable' | 'disable' | 'codes'

const ACTION_LABEL: Record<Action, string> = { enable: 'Continue', disable: 'Turn off', codes: 'Make new codes' }

const OFF_NOTE = 'Ask for a code from your phone each time you sign in on a new browser'

async function readAccount() {
  const session = await authCall<AuthSession>('/get-session')
  return { session, accounts: session ? await authCall<{ providerId: string }[]>('/list-accounts') : [] }
}

export function SecuritySettings() {
  const session = useQuery({ queryKey: AUTH_SESSION_KEY, queryFn: readAccount })
  const client = useQueryClient()
  const [setup, setSetup] = useState<Enabled>()
  const codesButton = useRef<HTMLButtonElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  const [asking, setAsking] = useState<Action>()
  const [codes, setCodes] = useState<string[]>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const nextStep = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (setup || codes) return afterPageChange(() => nextStep.current?.focus())
  }, [setup, codes])
  const user = session.data?.session?.user
  if (session.data && !user) return <Section title="Two-factor authentication"><ListNote>Sign in with your email to set up two-factor authentication.</ListNote></Section>
  if (!user) return session.error ? <LoadError of={session} /> : <Section title="Two-factor authentication"><SettingsSkeleton rows={[{ icon: <I icon={SquareLock02Icon} size={20} className="text-hue-slate" />, title: 'Authenticator app', note: OFF_NOTE, action: 'button' }]} /></Section>
  const hasPassword = !!session.data?.accounts.some((account) => account.providerId === 'credential')
  const refresh = () => client.invalidateQueries({ queryKey: AUTH_SESSION_KEY })
  const failed = (err: Error) => setError(err.message)
  const run = (action: Action, password?: string) => {
    setError(undefined)
    setBusy(true)
    return send(action, password).then(() => setAsking(undefined), failed).finally(() => setBusy(false))
  }
  const send = (action: Action, password?: string): Promise<unknown> => {
    if (action === 'enable') return authCall<Enabled>('/two-factor/enable', { password }).then(setSetup)
    if (action === 'codes') return authCall<{ backupCodes: string[] }>('/two-factor/generate-backup-codes', { password }).then(({ backupCodes }) => setCodes(backupCodes))
    return authCall('/two-factor/disable', { password }).then(refresh)
  }
  const start = (action: Action) => {
    setError(undefined)
    if (hasPassword) setAsking(action)
    else void run(action)
  }
  return <Section title="Two-factor authentication">
    {!asking && <ErrorNote message={error} />}
    {(codes || setup) && <div tabIndex={-1} ref={nextStep} role="group" aria-label={codes ? 'Save your backup codes' : 'Set up authenticator app'}>
      {codes && <BackupCodes codes={codes} onDone={() => { setCodes(undefined); void refresh(); afterPageChange(() => toggleButton.current?.focus()) }} />}
      {!codes && !asking && setup && <ScanStep enabled={setup} onCancel={() => { setSetup(undefined); afterPageChange(() => toggleButton.current?.focus()) }} onVerified={() => { setCodes(setup.backupCodes); setSetup(undefined) }} />}
    </div>}
    {!codes && asking && <PasswordStep action={ACTION_LABEL[asking]} busy={busy} error={error} onCancel={() => { setAsking(undefined); setError(undefined); afterPageChange(() => (asking === 'codes' ? codesButton : toggleButton).current?.focus()) }} onPassword={(password) => void run(asking, password)} />}
    {!codes && !asking && !setup && <Rows>
      <Row wide={user.twoFactorEnabled} icon={<I icon={user.twoFactorEnabled ? SecurityCheckIcon : SquareLock02Icon} size={20} className={user.twoFactorEnabled ? 'text-hue-green' : 'text-hue-slate'} />}
        title={user.twoFactorEnabled ? 'Authenticator app · On' : 'Authenticator app'}
        note={user.twoFactorEnabled ? 'Signing in asks for a code from your phone, or a backup code' : OFF_NOTE}>
        {user.twoFactorEnabled
          ? <>
            <Button size="sm" variant="ghost" className="phone:min-w-[9.5rem]!" ref={codesButton} disabled={busy} onClick={() => start('codes')}>New backup codes</Button>
            {hasPassword
              ? <Button size="sm" variant="destructive-ghost" ref={toggleButton} disabled={busy} onClick={() => start('disable')}>Turn off</Button>
              : <ConfirmButton size="sm" variant="destructive-ghost" question="Turn off two-factor?" detail="Signing in will only need your email again. Your backup codes stop working." action="Turn off"
                onConfirm={() => run('disable')}>Turn off</ConfirmButton>}
          </>
          : <Button size="sm" variant="ghost" ref={toggleButton} disabled={busy} onClick={() => start('enable')}>{busy ? 'Starting…' : 'Turn on'}</Button>}
      </Row>
    </Rows>}
  </Section>
}

function PasswordStep({ action, busy, error, onPassword, onCancel }: { action: string; busy: boolean; error?: string; onPassword: (password: string) => void; onCancel: () => void }) {
  return <form className="flex max-w-[360px] flex-col gap-3 px-2.5 phone:px-4" onSubmit={(event) => { event.preventDefault(); onPassword(formValues(event)('password')) }}>
    <label className="flex flex-col gap-1.5 text-caption font-medium">Your password<Input name="password" type="password" required autoFocus autoComplete="current-password" aria-invalid={error ? true : undefined} />{error && <FieldError>{error}</FieldError>}</label>
    <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy}>{busy ? 'Checking…' : action}</Button><Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>Cancel</Button></div>
  </form>
}

function ScanStep({ enabled, onVerified, onCancel }: { enabled: Enabled; onVerified: () => void; onCancel: () => void }) {
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const secret = new URL(enabled.totpURI).searchParams.get('secret') ?? ''
  return <div className="flex flex-col gap-6 px-2.5 phone:px-4">
    <Step n={1} state="now" title="Scan this code with an authenticator app">
      <p className="m-0 text-caption text-mute">1Password, Google Authenticator, Authy or your iPhone’s Passwords app all work.</p>
      <div className="flex items-center gap-5 max-[840px]:flex-col">
        <div className="grid size-[176px] shrink-0 place-items-center overflow-hidden rounded-lg border border-hair bg-white p-1.5 [&_canvas]:block [&_canvas]:size-[164px]!"><QrCode text={enabled.totpURI} label="Authenticator QR code" /></div>
        <div className="flex min-w-0 flex-col gap-2 text-caption text-mute">
          <span>Can’t scan it? Enter this key.</span>
          <code className="rounded-md bg-sunken px-2 py-1.5 font-mono text-caption tracking-wider break-all text-ink">{secret.match(/.{1,4}/g)?.join(' ')}</code>
          <CopyButton text={secret} label="Copy key" variant="ghost" className="-ml-3 self-start" />
        </div>
      </div>
    </Step>
    <Step n={2} state="now" title="Enter the 6-digit code it shows">
      <ErrorNote message={error} />
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
        event.preventDefault()
        setBusy(true)
        setError(undefined)
        authCall('/two-factor/verify-totp', { code: formValues(event)('code').replace(/\s/g, '') }).then(onVerified, (err: Error) => { setError(err.message); setBusy(false) })
      }}>
        <Input name="code" aria-label="Code" aria-invalid={error ? true : undefined} required inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="000 000" className="h-9 w-[140px] text-center font-mono text-base tracking-[.2em]" />
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Checking…' : 'Turn on'}</Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
      </form>
    </Step>
  </div>
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return <div className="flex flex-col gap-4 px-2.5 phone:px-4">
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium">Save your backup codes</span>
      <span className="text-caption text-mute">If you lose your phone, each code signs you in once. Keep them in your password manager. You won’t see them again.</span>
    </div>
    <ol className="m-0 grid max-w-[420px] grid-cols-2 gap-x-6 max-[380px]:grid-cols-1 gap-y-1.5 rounded-lg border border-hair bg-sunken px-5 py-4 font-mono text-sm tracking-wide">{codes.map((code) => <li key={code} className="list-none">{code}</li>)}</ol>
    <div className="flex flex-wrap gap-2"><CopyButton text={codes.join('\n')} label="Copy codes" /><Button size="sm" onClick={onDone}>I saved them</Button></div>
  </div>
}
