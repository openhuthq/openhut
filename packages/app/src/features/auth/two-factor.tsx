import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AuthForm } from '@/features/auth/entry'
import { authCall } from '@/lib/auth-call'
import { formValues } from '@/lib/form'
import { withBase } from '@/lib/base'

const QUIET = 'h-auto p-0 text-[13px] font-normal text-mute'

export function TwoFactorPage({ home = '/' }: { home?: string }) {
  const [backup, setBackup] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [busy, setBusy] = useState(false)
  return <AuthForm key={String(backup)} title="Two-factor authentication" mood="looking"
    line={backup ? 'Enter one of the backup codes you saved when you turned this on. Each works once.' : 'Enter the 6-digit code from your authenticator app.'}
    error={error} fields={['code']} busy={busy} button="Verify"
    foot={<Button type="button" variant="link" className={QUIET} onClick={() => { setError(null); setBackup(!backup) }}>{backup ? 'Use your authenticator app' : 'Lost your phone? Use a backup code'}</Button>}
    onSubmit={(event) => {
      const field = formValues(event)
      setBusy(true)
      authCall(backup ? '/two-factor/verify-backup-code' : '/two-factor/verify-totp', { code: field('code').replace(/\s/g, ''), trustDevice: field('trust') === 'on' })
        .then(() => location.assign(withBase(home)), (err: Error) => { setError(err); setBusy(false) })
    }}>
    {backup
      ? <Input name="code" aria-label="Backup code" required autoFocus autoComplete="off" spellCheck={false} placeholder="xxxxx-xxxxx" className="h-11 text-center font-mono text-base tracking-wider" />
      : <Input name="code" aria-label="Code" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="000 000" className="h-12 text-center font-mono text-[22px] tracking-[.3em]" />}
    <label className="flex items-center gap-2 text-[13px] text-body"><Input type="checkbox" name="trust" className="size-4 shrink-0 p-0 accent-ink" />Trust this browser for 30 days</label>
  </AuthForm>
}
