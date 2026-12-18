import { useEffect, useRef, useState } from 'react'
import { BIG } from '@/features/auth/entry'
import { ErrorNote } from '@/components/error-note'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCodexSignIn, useCompleteSeatSignIn, useStartSeatSignIn } from '@/features/models/api'
import { cn } from '@/lib/utils'

type Props = { onFinish: () => void }

const LINK = cn(buttonVariants({ variant: 'default' }), BIG)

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
    {error ? <Button type="button" className={BIG} onClick={() => mutate()}>Try again</Button> : data?.url ?
      <a href={data.url} target="_blank" rel="noreferrer" className={opened ? 'w-fit text-[13px] text-mute underline-offset-4 hover:text-ink hover:underline' : LINK} onClick={() => setOpened(true)}>{opened ? 'Reopen Claude' : 'Sign in with Claude'}</a>
      : <Button type="button" role="status" className={BIG} disabled>{isPending ? 'Getting ready…' : 'Waiting for Claude…'}</Button>}
    {opened && data && <>
      <Input mono aria-label="Claude authorization code" autoComplete="off" placeholder="Paste the code from Claude" value={code} maxLength={2000}
        className="h-10" onChange={(event) => setCode(event.currentTarget.value)} />
      <Button type="button" className={BIG} disabled={complete.isPending || code.trim().length < 10}
        onClick={() => complete.mutate({ id: data.id, code: code.trim() }, { onSuccess: onFinish })}>{complete.isPending ? 'Connecting…' : 'Connect Claude'}</Button>
    </>}
  </div>
}

export function ChatGPT({ onFinish }: Props) {
  const { signIn, error, restart } = useCodexSignIn(onFinish)
  return <div className="flex shrink-0 flex-col gap-3">
    <ErrorNote message={error?.message} />
    {error ? <Button type="button" className={BIG} onClick={restart}>Try again</Button> : <>
      <p className="m-0 text-[13px]/[18px] text-mute">Enter this code in ChatGPT, then come back.</p>
      <span data-selectable className="font-mono text-2xl tracking-wider select-text">{signIn?.userCode ?? '····-····'}</span>
      {signIn ? <a href={signIn.url} target="_blank" rel="noreferrer" className={LINK}>Sign in with ChatGPT</a> : <Button type="button" role="status" className={BIG} disabled>Getting a code…</Button>}
    </>}
  </div>
}
