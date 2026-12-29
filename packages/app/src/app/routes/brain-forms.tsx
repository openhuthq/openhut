import { useEffect, useRef, useState, type ReactNode } from 'react'
import { KEY_MESSAGE, KEY_PATTERN, KEY_PROVIDERS, type ProviderId } from '@openhut/common/models/provider.ts'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/copy-button'
import { ErrorNote } from '@/components/error-note'
import { Spinner } from '@/components/ui/spinner'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useCodexSignIn, useCompleteAntigravitySignIn, useCompleteSeatSignIn, useConnectProvider, useStartAntigravitySignIn, useStartSeatSignIn } from '@/features/models'
import { formValues } from '@/lib/form'

export type Stage = 'trying' | 'waiting' | 'waking' | 'failed'
type Props = { onStage: (stage: Stage) => void; onFail: (error: Error) => void; onDone: () => void }

export function ClaudeForm(props: Props) {
  return <PasteForm {...props} name="Claude" start={useStartSeatSignIn()} complete={useCompleteSeatSignIn()} />
}

export function GoogleForm(props: Props) {
  return <PasteForm {...props} name="Google" start={useStartAntigravitySignIn()} complete={useCompleteAntigravitySignIn()} />
}

const CODE_MIN = 10
const WHOLE_CODE = /^(?!https?:)\S{10,}$/

type SignIn = { id: string; url: string | null }
type Start = { mutate: (body: undefined, on: { onError: (error: Error) => void }) => void; data?: SignIn; error: Error | null; isPending: boolean }
type Complete = { mutate: (body: { id: string; code: string }, on: { onSuccess: () => void; onError: (error: Error) => void }) => void; isPending: boolean; error: Error | null }

function PasteForm({ name, start, complete, onStage, onFail, onDone }: Props & { name: string; start: Start; complete: Complete }) {
  const started = useRef(false)
  const [code, setCode] = useState('')
  const begin = () => start.mutate(undefined, { onError: onFail })
  useEffect(() => {
    if (started.current) return
    started.current = true
    begin()
  })
  if (start.error) return <>
    <ErrorNote message={start.error.message} />
    <Button size="entry" onClick={() => { onStage('trying'); begin() }}>Try again</Button>
  </>
  const { url, id } = start.data ?? {}
  const connect = (text: string) => {
    if (!id || complete.isPending || text.length < CODE_MIN) return
    onStage('waking')
    complete.mutate({ id, code: text }, {
      onSuccess: onDone,
      onError: (error) => {
        onFail(error)
        setCode('')
        begin()
      },
    })
  }
  return <form className="flex flex-col gap-3.5" onSubmit={(event) => { event.preventDefault(); connect(code.trim()) }}>
    <ErrorNote message={complete.error?.message} />
    <Note>1. Open {name} and approve OpenHut.</Note>
    {url
      ? <Button variant={code ? 'secondary' : 'default'} size="entry" href={url} target="_blank" rel="noreferrer" onClick={() => onStage('waiting')}>Open {name}</Button>
      : <Button size="entry" role="status" disabled>Getting ready…</Button>}
    <Note>2. Copy the code it shows you and paste it here.</Note>
    <Input aria-label={`Code from ${name}`} autoComplete="off" spellCheck={false} placeholder="Paste the code" value={code} maxLength={4096} readOnly={complete.isPending} onChange={(event) => setCode(event.currentTarget.value)} onPaste={(event) => {
      const text = event.clipboardData.getData('text').trim()
      if (!WHOLE_CODE.test(text)) return
      event.preventDefault()
      setCode(text)
      connect(text)
    }} />
    {code && <Button size="entry" type="submit" disabled={!id || complete.isPending || code.trim().length < CODE_MIN}>{complete.isPending ? 'Connecting…' : 'Connect'}</Button>}
  </form>
}

export function ChatGPTForm({ onStage, onFail, onDone, resume, onStarted }: Props & { resume?: string; onStarted: (id: string) => void }) {
  const { signIn, error, restart } = useCodexSignIn({ onSignedIn: onDone, resume, onStarted })
  const [opened, setOpened] = useState(!!resume)
  useEffect(() => { if (error) onFail(error) }, [error])
  if (error) return <>
    <ErrorNote message={error.message} />
    <Button size="entry" onClick={() => { onStage('trying'); restart() }}>Try again</Button>
  </>
  return <>
    <Note>Enter this code on the page ChatGPT opens, then come back here.</Note>
    <div className="flex min-h-11 items-center justify-between gap-3 text-base text-mute">Your code
      {signIn ? <span className="flex items-center gap-2"><span data-selectable className="text-lg font-semibold tracking-wider whitespace-nowrap text-ink select-text">{signIn.userCode}</span><CopyButton text={signIn.userCode} label="Copy" /></span> : <span className="tracking-wider">····-····</span>}
    </div>
    {signIn
      ? <Button size="entry" href={signIn.url} target="_blank" rel="noreferrer" onClick={() => { setOpened(true); onStage('waiting') }}>Open ChatGPT</Button>
      : <Button size="entry" role="status" disabled>Getting a code…</Button>}
    {signIn && opened && <>
      <p className="m-0 flex items-center gap-2 text-base text-body"><Spinner />Waiting for ChatGPT…</p>
      <Note>Code refused? Turn on device code login in ChatGPT’s security settings, or ask your workspace admin to.</Note>
    </>}
  </>
}

const KEY_NAMES: Partial<Record<ProviderId, string>> = { compatible: 'Another' }

export function KeyForm({ id, onPick, onStage, onFail, onDone }: Props & { id: ProviderId; onPick: (id: ProviderId) => void }) {
  const connect = useConnectProvider()
  const [problem, setProblem] = useState<string>()
  const provider = KEY_PROVIDERS.find((each) => each.id === id) ?? KEY_PROVIDERS[0]
  return <form className="flex flex-col gap-3.5" onSubmit={(event) => {
    const field = formValues(event)
    const apiKey = field('key').trim()
    if (!KEY_PATTERN.test(apiKey)) return setProblem(KEY_MESSAGE)
    setProblem(undefined)
    onStage('waking')
    connect.mutate({ id: provider.id, apiKey, baseUrl: field('baseUrl').trim() || undefined }, { onSuccess: onDone, onError: onFail })
  }}>
    <ToggleGroup variant="line" aria-label="Where the key is from" value={provider.id} disabled={connect.isPending} onPick={(next) => {
      const picked = KEY_PROVIDERS.find((each) => each.id === next)
      if (!picked) return
      connect.reset()
      setProblem(undefined)
      onPick(picked.id)
    }}>
      {KEY_PROVIDERS.map((each) => <ToggleGroupItem key={each.id} value={each.id}>{KEY_NAMES[each.id] ?? each.short}</ToggleGroupItem>)}
    </ToggleGroup>
    {provider.id === 'compatible' && <Input type="url" required name="baseUrl" placeholder="Address, like https://api.x.ai/v1" aria-label="Address" />}
    <Input key={provider.id} name="key" type="password" autoComplete="off" required placeholder={provider.keyHint ?? 'Paste the key'} aria-label="API key" />
    <ErrorNote message={problem ?? connect.error?.message} />
    <Note>Billed to your API account. {provider.keysAt && <a className="text-body underline underline-offset-2 hover:text-ink" href={`https://${provider.keysAt}`} target="_blank" rel="noreferrer">Get a key</a>}</Note>
    <Button size="entry" type="submit" disabled={connect.isPending}>{connect.isPending ? 'Connecting…' : 'Connect'}</Button>
  </form>
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 text-base text-mute">{children}</p>
}
