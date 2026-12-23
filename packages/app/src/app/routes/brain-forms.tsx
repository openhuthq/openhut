import { useEffect, useRef, useState, type ReactNode } from 'react'
import { KEY_PROVIDERS, type ProviderId } from '@openhut/common/models/provider.ts'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/copy-button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useCodexSignIn, useCompleteAntigravitySignIn, useCompleteSeatSignIn, useConnectProvider, useStartAntigravitySignIn, useStartSeatSignIn } from '@/features/models'
import { formValues } from '@/lib/form'

export type Stage = 'trying' | 'waiting' | 'waking' | 'failed'
type Props = { onStage: (stage: Stage) => void; onFail: (error: Error) => void; onDone: () => void }

export function ClaudeForm(props: Props) {
  return <PasteForm {...props} name="Claude" note="Uses your Claude plan. No API credits." start={useStartSeatSignIn()} complete={useCompleteSeatSignIn()} />
}

export function GoogleForm(props: Props) {
  return <PasteForm {...props} name="Google" note="Uses your Google AI plan. No API credits." start={useStartAntigravitySignIn()} complete={useCompleteAntigravitySignIn()} />
}

type SignIn = { id: string; url: string | null }
type Start = { mutate: (body: undefined, on: { onError: (error: Error) => void }) => void; data?: SignIn; error: Error | null; isPending: boolean }
type Complete = { mutate: (body: { id: string; code: string }, on: { onSuccess: () => void; onError: (error: Error) => void }) => void; isPending: boolean }

function PasteForm({ name, note, start, complete, onStage, onFail, onDone }: Props & { name: string; note: string; start: Start; complete: Complete }) {
  const started = useRef(false)
  const [opened, setOpened] = useState(false)
  const [refused, setRefused] = useState(false)
  const [code, setCode] = useState('')
  const begin = () => start.mutate(undefined, { onError: onFail })
  useEffect(() => {
    if (started.current) return
    started.current = true
    begin()
  })
  const url = start.isPending ? undefined : start.data?.url
  if (start.error) return <>
    <Problem>{start.error.message}</Problem>
    <Button size="entry" onClick={() => { onStage('trying'); begin() }}>Try again</Button>
  </>
  if (!opened) return <>
    {refused ? <Problem>That didn’t take. Try a fresh code.</Problem> : <Note>{note}</Note>}
    {url
      ? <Button size="entry" href={url} target="_blank" rel="noreferrer" onClick={() => { setOpened(true); onStage('waiting') }}>Open {name}</Button>
      : <Button size="entry" role="status" disabled>Getting ready…</Button>}
  </>
  return <form className="flex flex-col gap-3.5" onSubmit={(event) => {
    event.preventDefault()
    if (!start.data || complete.isPending || code.trim().length < 10) return
    onStage('waking')
    complete.mutate({ id: start.data.id, code: code.trim() }, {
      onSuccess: onDone,
      onError: (error) => {
        onFail(error)
        setRefused(true)
        setOpened(false)
        setCode('')
        begin()
      },
    })
  }}>
    <Input autoFocus aria-label={`Code from ${name}`} autoComplete="off" spellCheck={false} placeholder={`Paste the code from ${name}`} value={code} maxLength={4096} onChange={(event) => setCode(event.currentTarget.value)} />
    <Button size="entry" type="submit" disabled={complete.isPending || code.trim().length < 10}>{complete.isPending ? 'Waking up…' : 'Plug it in'}</Button>
    {url && <Button variant="quiet" size="text" className="self-start" href={url} target="_blank" rel="noreferrer">Open {name} again</Button>}
  </form>
}

export function ChatGPTForm({ onStage, onFail, onDone }: Props) {
  const { signIn, error, restart } = useCodexSignIn(onDone)
  useEffect(() => { if (error) onFail(error) }, [error])
  if (error) return <>
    <Problem>{error.message}</Problem>
    <Button size="entry" onClick={() => { onStage('trying'); restart() }}>Try again</Button>
  </>
  return <>
    <div className="flex min-h-11 items-center justify-between gap-3 text-base text-mute">Your code
      {signIn ? <span className="flex items-center gap-2"><span data-selectable className="text-lg font-semibold tracking-wider whitespace-nowrap text-ink select-text">{signIn.userCode}</span><CopyButton text={signIn.userCode} label="Copy" /></span> : <span className="tracking-wider">····-····</span>}
    </div>
    <Note>Uses your ChatGPT plan. No API credits.</Note>
    {signIn
      ? <Button size="entry" href={signIn.url} target="_blank" rel="noreferrer" onClick={() => onStage('waiting')}>Open ChatGPT</Button>
      : <Button size="entry" role="status" disabled>Getting a code…</Button>}
  </>
}

const KEY_NAMES: Partial<Record<ProviderId, string>> = { compatible: 'Another' }

export function KeyForm({ id, onPick, onStage, onFail, onDone }: Props & { id: ProviderId; onPick: (id: ProviderId) => void }) {
  const connect = useConnectProvider()
  const provider = KEY_PROVIDERS.find((each) => each.id === id) ?? KEY_PROVIDERS[0]
  return <form className="flex flex-col gap-3.5" onSubmit={(event) => {
    const field = formValues(event)
    onStage('waking')
    connect.mutate({ id: provider.id, apiKey: field('key').trim(), baseUrl: field('baseUrl').trim() || undefined }, { onSuccess: onDone, onError: onFail })
  }}>
    <ToggleGroup variant="line" aria-label="Where the key is from" value={provider.id} disabled={connect.isPending} onPick={(next) => {
      const picked = KEY_PROVIDERS.find((each) => each.id === next)
      if (!picked) return
      connect.reset()
      onPick(picked.id)
    }}>
      {KEY_PROVIDERS.map((each) => <ToggleGroupItem key={each.id} value={each.id}>{KEY_NAMES[each.id] ?? each.short}</ToggleGroupItem>)}
    </ToggleGroup>
    {provider.id === 'compatible' && <Input type="url" required name="baseUrl" placeholder="Address, like https://api.x.ai/v1" aria-label="Address" />}
    <Input key={provider.id} name="key" type="password" autoComplete="off" required placeholder={provider.keyHint ?? 'Paste the key'} aria-label="API key" />
    {connect.error && <Problem>{connect.error.message}</Problem>}
    <Note>Billed to your API account. {provider.keysAt && <a className="text-body underline underline-offset-2 hover:text-ink" href={`https://${provider.keysAt}`} target="_blank" rel="noreferrer">Get a key</a>}</Note>
    <Button size="entry" type="submit" disabled={connect.isPending}>{connect.isPending ? 'Waking up…' : 'Plug it in'}</Button>
  </form>
}

function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="m-0 text-base text-fail">{children}</p>
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 text-base text-mute">{children}</p>
}
