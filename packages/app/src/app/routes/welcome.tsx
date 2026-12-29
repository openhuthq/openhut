import { useState, type ReactNode } from 'react'
import { Key01Icon } from '@hugeicons/core-free-icons'
import { ProviderId, providerInfo } from '@openhut/common/models/provider.ts'
import { ChatGPTForm, ClaudeForm, GoogleForm, KeyForm, type Stage } from '@/app/routes/brain-forms'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useProviders } from '@/db/models'
import { useMe, useUpdateMe } from '@/db/people'
import { BotTrio, EntryScreen, useSignOut } from '@/features/auth'
import { useReportAttempt } from '@/features/models'
import { firstModel } from '@/lib/models'
import { RequestError } from '@/lib/api-client'
import { navigate, open, useOpen } from '@/lib/router'

const BRAINS: { id: ProviderId; name: string; needs: string; mark: ReactNode }[] = [
  { id: 'claude', name: 'Claude', needs: providerInfo('claude').blurb, mark: <Glyph name="claude" size={28} /> },
  { id: 'codex', name: 'ChatGPT', needs: providerInfo('codex').blurb, mark: <Glyph name="openai" size={28} /> },
  { id: 'antigravity', name: 'Google', needs: providerInfo('antigravity').blurb, mark: <Glyph name="google_sign_in" size={28} /> },
  { id: 'openrouter', name: 'API key', needs: 'Pay for what you use', mark: <Icon icon={Key01Icon} size={28} className="text-hue-violet" /> },
]
const GALLERY = '/?open=templates'
const tileOf = (id?: ProviderId) => BRAINS.find((brain) => brain.id === id) ?? (id ? BRAINS[3] : undefined)

export function Welcome() {
  const [opened, codexSignIn] = (useOpen() ?? '').split(':')
  const picked = ProviderId.safeParse(opened).data
  const [stage, setStage] = useState<Stage>('trying')
  const [problem, setProblem] = useState(false)
  const me = useMe()
  const providers = useProviders()
  const { mutate: report } = useReportAttempt()
  const later = useUpdateMe()
  const signOut = useSignOut()
  const brain = tileOf(picked)
  const finish = async () => {
    setProblem(false)
    setStage('waking')
    const result = await me.refetch()
    if (result.isSuccess && !result.data.needsModel) return navigate(GALLERY, true)
    setStage('failed')
    setProblem(true)
  }
  const pick = (id: ProviderId) => {
    open(id)
    setProblem(false)
    report({ id })
    if (firstModel(providers.data, id)) return void finish()
    setStage('trying')
  }
  const fail = (error: Error) => {
    setStage('failed')
    if (picked) report({ id: picked, failed: error instanceof RequestError && error.status < 500 ? 'refused' : 'unreachable' })
  }
  const forms = { onStage: setStage, onFail: fail, onDone: finish }
  return <EntryScreen centered icon={<div className="mb-5"><BotTrio /></div>} title="Connect a model" line="Your bots run on an AI plan you already pay for, or an API key." foot={<>
    <Button variant="quiet" disabled={later.isPending || stage === 'waking'} onClick={() => later.mutate({ needsModel: false }, { onSuccess: () => navigate(GALLERY, true) })}>I’ll do this later</Button>
    <Button variant="quiet" href="/apps">Deploy an app instead</Button>
    <div className="flex w-full flex-wrap items-center justify-center gap-x-2">Signed in as {me.data?.user.email}<Button variant="quiet" className="underline underline-offset-2" disabled={signOut.isPending} onClick={() => signOut.mutate()}>Sign out</Button></div>
  </>}>
    <ToggleGroup variant="tile" aria-label="Provider" value={brain?.id ?? ''} disabled={stage === 'waking'} onPick={(value) => { const id = ProviderId.safeParse(value); if (id.success) pick(id.data) }}>
      {BRAINS.map((each) => <ToggleGroupItem key={each.id} value={each.id}>{each.mark}<span className="flex flex-col items-center">{each.name}<span className="text-caption font-normal text-mute">{each.needs}</span></span></ToggleGroupItem>)}
    </ToggleGroup>
    {picked && !problem && <div key={brain?.id} data-moves className="flex animate-arrive flex-col gap-3.5">
      {picked === 'claude' && <ClaudeForm {...forms} />}
      {picked === 'codex' && <ChatGPTForm {...forms} resume={codexSignIn} onStarted={(id) => open(`codex:${id}`)} />}
      {picked === 'antigravity' && <GoogleForm {...forms} />}
      {brain === BRAINS[3] && <KeyForm {...forms} id={picked} onPick={pick} />}
    </div>}
    {problem && <>
      <ErrorNote message="Couldn’t confirm the connection. Try again." />
      <Button size="entry" onClick={finish}>Try again</Button>
    </>}
    <ErrorNote message={(later.error ?? signOut.error)?.message} />
  </EntryScreen>
}
