import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Key01Icon } from '@hugeicons/core-free-icons'
import { FIRST_BOT } from '@openhut/common/bots/first-bot.ts'
import { ProviderId } from '@openhut/common/models/provider.ts'
import { ChatGPTForm, ClaudeForm, GoogleForm, KeyForm, type Stage } from '@/app/routes/brain-forms'
import { lookOf } from '@/components/bot-face'
import { Creature } from '@/components/creature'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { botPath } from '@/config/paths'
import { useBots, useUpdateBot } from '@/db/bots'
import { useProviders } from '@/db/models'
import { useMe } from '@/db/people'
import { EntryScreen } from '@/features/auth'
import { useReportAttempt } from '@/features/models'
import { meetBot } from '@/lib/meet-bot'
import { firstModel } from '@/lib/models'
import { RequestError } from '@/lib/api-client'
import { navigate } from '@/lib/router'
import { cn } from '@/lib/utils'

const ALIVE_MS = 700

const BRAINS: { id: ProviderId; name: string; plan: string; mark: ReactNode }[] = [
  { id: 'claude', name: 'Claude', plan: 'Claude', mark: <Glyph name="claude" size={28} /> },
  { id: 'codex', name: 'ChatGPT', plan: 'ChatGPT', mark: <Glyph name="openai" size={28} /> },
  { id: 'antigravity', name: 'Google', plan: 'Google', mark: <Glyph name="google_sign_in" size={28} /> },
  { id: 'openrouter', name: 'API key', plan: 'your own key', mark: <Icon icon={Key01Icon} size={28} className="text-hue-violet" /> },
]
const tileOf = (id?: ProviderId) => BRAINS.find((brain) => brain.id === id) ?? (id ? BRAINS[3] : undefined)

export function Welcome() {
  const [picked, setPicked] = useState<ProviderId>()
  const [stage, setStage] = useState<Stage | 'alive'>('trying')
  const face = useRef<HTMLDivElement>(null)
  const saving = useRef(false)
  const me = useMe()
  const providers = useProviders()
  const bots = useBots()
  const first = bots.data?.[0]
  const update = useUpdateBot(first?.id ?? '')
  const { mutate: report } = useReportAttempt()
  const brain = tileOf(picked)
  const name = first?.name ?? FIRST_BOT.name
  const alive = stage === 'alive'
  const model = picked && alive ? firstModel(providers.data, picked) : undefined
  const botId = first?.id
  const pick = (id: ProviderId) => {
    setPicked(id)
    report({ id })
    setStage(firstModel(providers.data, id) ? 'alive' : 'trying')
  }
  const fail = (error: Error) => {
    setStage('failed')
    if (picked) report({ id: picked, failed: error instanceof RequestError && error.status < 500 ? 'refused' : 'unreachable' })
  }
  const start = () => {
    if (!botId || !model || saving.current) return
    saving.current = true
    const shown = new Promise((resolve) => setTimeout(resolve, ALIVE_MS))
    update.mutate({ model }, {
      onSuccess: async () => {
        await Promise.all([me.refetch(), shown])
        meetBot({ from: face.current, open: () => navigate(botPath({ botId }), true) })
      },
      onError: () => { saving.current = false },
    })
  }
  useEffect(start, [botId, model])
  const missing = alive && ((!botId && !bots.isFetching) || (!model && !providers.isFetching))
  const problem = update.error?.message ?? (missing ? `${name} isn’t ready yet. Try again in a moment.` : undefined)
  const forms = { onStage: setStage, onFail: fail, onDone: () => setStage('alive') }
  return <EntryScreen title="Give your bots a brain" line={`Pick one, then put ${name} to work.`}
    side={(wide) => <Sleeper face={face} bot={first} name={name} wide={wide} stage={stage} brain={brain} />}>
    <ToggleGroup variant="tile" aria-label="Brain" value={brain?.id ?? ''} disabled={stage === 'waking' || alive} onPick={(value) => { const id = ProviderId.safeParse(value); if (id.success) pick(id.data) }}>
      {BRAINS.map((each) => <ToggleGroupItem key={each.id} value={each.id}>{each.mark}{each.name}</ToggleGroupItem>)}
    </ToggleGroup>
    {picked && !alive && <div key={brain?.id} data-moves className="flex animate-arrive flex-col gap-3.5">
      {picked === 'claude' && <ClaudeForm {...forms} />}
      {picked === 'codex' && <ChatGPTForm {...forms} />}
      {picked === 'antigravity' && <GoogleForm {...forms} />}
      {brain === BRAINS[3] && <KeyForm {...forms} id={picked} onPick={pick} />}
    </div>}
    {alive && !problem && <Button variant="success" size="entry" role="status" disabled>It’s alive</Button>}
    <ErrorNote message={problem} />
    {problem && <Button size="entry" onClick={() => { update.reset(); void Promise.all([bots.refetch(), providers.refetch()]).then(start) }}>Try again</Button>}
  </EntryScreen>
}

type SleeperBot = Parameters<typeof lookOf>[0]

function Sleeper({ face, bot, name, wide, stage, brain }: { face: RefObject<HTMLDivElement | null>; bot?: SleeperBot; name: string; wide: boolean; stage: Stage | 'alive'; brain?: typeof BRAINS[number] }) {
  const alive = stage === 'alive'
  const says = {
    trying: brain ? `Trying on ${brain.plan}` : 'Asleep. Needs a brain.',
    waiting: 'Waiting for your code',
    waking: 'Waking up',
    failed: 'Still asleep',
    alive: `Thinking with ${brain?.plan}`,
  }[stage]
  return <div className="flex flex-col items-center text-center">
    <div aria-hidden className={cn('relative', wide ? 'size-55' : 'size-28')}>
      <div ref={face} data-moves className={cn('size-full transition-[filter,opacity] duration-500', !alive && 'opacity-55 grayscale', stage === 'waking' && 'opacity-80', alive && 'animate-hop')}>
        <Creature look={lookOf(bot ?? { ...FIRST_BOT, instructions: '' })} state={alive ? 'done' : 'sleep'} />
      </div>
      <span className={cn('absolute grid place-items-center rounded-full border border-dashed border-mute-2 bg-card', brain && 'border-solid border-hair', wide ? 'right-1 bottom-1 size-16' : '-right-1.5 -bottom-1.5 size-12')}>
        {brain && <span key={brain.id} className="animate-pop">{brain.mark}</span>}
      </span>
    </div>
    <b className={cn('text-base font-semibold', wide ? 'mt-6' : 'mt-3')}>{name}</b>
    <span role="status" className={cn('text-base text-mute', alive && 'text-tone-green')}>{says}</span>
  </div>
}
