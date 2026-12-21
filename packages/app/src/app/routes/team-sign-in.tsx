import { useEffect, useRef, useState } from 'react'
import { ErrorNote } from '@/components/error-note'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useCodexSignIn, useCompleteAntigravitySignIn, useCompleteSeatSignIn, useStartAntigravitySignIn, useStartSeatSignIn } from '@/features/models'

type Props = { onFinish: () => void }

export function Claude({ onFinish }: Props) {
  const { mutate, data, error, isPending } = useStartSeatSignIn()
  const complete = useCompleteSeatSignIn()
  const started = useRef(false)
  const [opened, setOpened] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => {
    if (started.current) return
    started.current = true
    mutate()
  }, [mutate])
  return <div className="flex shrink-0 flex-col gap-3">
    <ErrorNote message={error?.message ?? complete.error?.message} />
    {error ? <Button size="block" onClick={() => mutate()}>Try again</Button> : data?.url ?
      <Button variant={opened ? 'quiet' : 'default'} size={opened ? 'text' : 'block'} className={opened ? 'w-fit' : undefined} href={data.url} target="_blank" rel="noreferrer" onClick={() => setOpened(true)}>{opened ? 'Reopen Claude' : 'Sign in with Claude'}</Button>
      : <Button size="block" role="status" disabled>{isPending ? 'Getting ready…' : 'Waiting for Claude…'}</Button>}
    {opened && data && <>
      <Input mono aria-label="Claude authorization code" autoComplete="off" placeholder="Paste the code from Claude" value={code} maxLength={2000}
        className="h-10" onChange={(event) => setCode(event.currentTarget.value)} />
      <Button size="block" disabled={complete.isPending || code.trim().length < 10}
        onClick={() => complete.mutate({ id: data.id, code: code.trim() }, { onSuccess: onFinish })}>{complete.isPending ? 'Connecting…' : 'Connect Claude'}</Button>
    </>}
  </div>
}

export function ChatGPT({ onFinish }: Props) {
  const { signIn, error, restart } = useCodexSignIn(onFinish)
  return <div className="flex shrink-0 flex-col gap-3">
    <ErrorNote message={error?.message} />
    {error ? <Button size="block" onClick={restart}>Try again</Button> : <>
      <p className="m-0 text-caption text-mute">Enter this code in ChatGPT, then come back.</p>
      <span data-selectable className="font-mono text-2xl tracking-wider select-text">{signIn?.userCode ?? '····-····'}</span>
      {signIn ? <Button size="block" href={signIn.url} target="_blank" rel="noreferrer">Sign in with ChatGPT</Button> : <Button size="block" role="status" disabled>Getting a code…</Button>}
    </>}
  </div>
}

export function Antigravity({ onFinish }: Props) {
  const { mutate, data, error, isPending } = useStartAntigravitySignIn()
  const complete = useCompleteAntigravitySignIn()
  const started = useRef(false)
  const [opened, setOpened] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => {
    if (started.current) return
    started.current = true
    mutate()
  }, [mutate])
  return <div className="flex shrink-0 flex-col gap-3">
    <ErrorNote message={error?.message ?? complete.error?.message} />
    {error ? <Button size="block" onClick={() => mutate()}>Try again</Button> : data?.url ?
      <Button variant={opened ? 'quiet' : 'default'} size={opened ? 'text' : 'block'} className={opened ? 'w-fit' : undefined} href={data.url} target="_blank" rel="noreferrer" onClick={() => setOpened(true)}>{opened ? 'Reopen Google' : 'Sign in with Google'}</Button>
      : <Button size="block" role="status" disabled>{isPending ? 'Getting ready…' : 'Waiting for Google…'}</Button>}
    {opened && data && <>
      <Input mono aria-label="Google authorization code" autoComplete="off" placeholder="Paste the code or page URL" value={code} maxLength={4096}
        className="h-10" onChange={(event) => setCode(event.currentTarget.value)} />
      <Button size="block" disabled={complete.isPending || code.trim().length < 10}
        onClick={() => complete.mutate({ id: data.id, code: code.trim() }, { onSuccess: onFinish })}>{complete.isPending ? 'Connecting…' : 'Connect Antigravity'}</Button>
    </>}
  </div>
}
