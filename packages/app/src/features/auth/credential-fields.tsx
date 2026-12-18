import { useState } from 'react'
import { PASSWORD_MIN } from '@openhut/common/team/team.ts'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { fieldError } from '@/lib/api-client'
import { cn } from '@/lib/utils'

const MIN_LENGTH = PASSWORD_MIN
const LONG = 12
const VERY_LONG = 16
const KINDS = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]
const TONE = ['bg-mid', 'bg-fail', 'bg-amber', 'bg-pass', 'bg-pass']
const LABELS = [`Use ${PASSWORD_MIN} or more characters.`, '', 'Okay. Longer is stronger.', 'Good.', 'Strong.']

export function CredentialFields({ error, email }: { error: Error | null; email?: string }) {
  const [password, setPassword] = useState('')
  const score = strength(password)
  const missing = MIN_LENGTH - password.length
  return <>
    <Field strong label="Email" error={fieldError(error, 'email')}>{(control) => <Input {...control} name="email" type="email" required autoComplete="email" maxLength={254} defaultValue={email} placeholder="you@company.com" />}</Field>
    <Field strong label="Password" error={fieldError(error, 'password')}>{(control) => <>
      <Input {...control} name="password" type="password" required autoComplete="new-password" maxLength={200} placeholder={`${PASSWORD_MIN}+ characters`} onInput={(event) => setPassword(event.currentTarget.value)} />
      <div className="mt-1 flex flex-col gap-1.5 text-xs text-mute" role="status">
        <div className="grid grid-cols-4 gap-1" aria-hidden="true">{[1, 2, 3, 4].map((bar) => <i key={bar} className={cn('h-1 rounded-full transition-colors duration-200', bar <= score ? TONE[score] : 'bg-soft')} />)}</div>
        <span>{score === 1 ? `${missing} more ${missing === 1 ? 'character' : 'characters'} to go.` : LABELS[score]}</span>
      </div>
    </>}</Field>
  </>
}

export function strength(password: string): number {
  if (!password) return 0
  if (password.length < MIN_LENGTH) return 1
  const varied = KINDS.filter((kind) => kind.test(password)).length >= 3
  const bonus = Number(password.length >= LONG) + Number(varied) + Number(password.length >= VERY_LONG)
  return Math.min(4, 2 + bonus)
}
