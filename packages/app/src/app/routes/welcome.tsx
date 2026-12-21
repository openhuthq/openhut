import { useState } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { EGGHEAD } from '@openhut/common/bots/profiles.ts'
import { KEY_PROVIDERS, PROVIDERS, type ProviderId } from '@openhut/common/models/provider.ts'
import { Antigravity, Claude, ChatGPT } from '@/app/routes/team-sign-in'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { ListRow } from '@/components/rows'
import { Input } from '@/components/ui/input'
import { botPath } from '@/config/paths'
import { formValues } from '@/lib/form'
import { firstModel } from '@/lib/models'
import { useBots, useUpdateBot } from '@/db/bots'
import { useMe } from '@/db/people'
import { useProviders } from '@/db/models'
import { navigate } from '@/lib/router'
import { EntryScreen } from '@/features/auth'
import { FacePicker } from '@/features/bots'
import { useConnectProvider } from '@/features/models'

const choices = [...PROVIDERS.filter((provider) => provider.kind === 'subscription'), ...KEY_PROVIDERS]

export function Welcome() {
  const [picked, pick] = useState<ProviderId>()
  const [connected, finish] = useState<ProviderId>()
  const [face, setFace] = useState<string>()
  const me = useMe()
  const providers = useProviders()
  const bots = useBots()
  const hut = bots.data?.find((bot) => bot.profile === EGGHEAD.profile)
  const update = useUpdateBot(hut?.id ?? '')
  const back = { label: 'Choose another model', onClick: () => { finish(undefined); pick(undefined) } }
  if (connected) {
    const model = firstModel(providers.data, connected)
    return <form onSubmit={(event) => {
      const field = formValues(event)
      const name = field('name').trim()
      if (hut && model && name) update.mutate({ name, face: field('face'), model }, { onSuccess: async () => { await me.refetch(); navigate(botPath({ botId: hut.id }), true) } })
    }}>
      <EntryScreen title="Meet your first bot" back={back}
        panel={{ mood: 'done', face }}
        icon={<div className="mb-5 flex h-24 items-center justify-center min-[900px]:order-last min-[900px]:mt-4 min-[900px]:mb-0 min-[900px]:h-20"><FacePicker initial={EGGHEAD.face} onFaceChange={setFace} compact /></div>}>
        <label htmlFor="bot-name" className="-mb-1.5 text-caption font-medium phone:sr-only">Bot name</label>
        <Input id="bot-name" name="name" required maxLength={40} defaultValue={EGGHEAD.name} autoComplete="off" className="h-10 text-base phone:h-12 phone:text-center" />
        <ErrorNote message={update.error?.message ?? bots.error?.message ?? providers.error?.message} />
        {!hut && !bots.isFetching && <Button variant="link" onClick={() => void bots.refetch()}>Check for your bot</Button>}
        {!model && !providers.isFetching && <Button variant="link" onClick={() => void providers.refetch()}>Check for models again</Button>}
        <Button size="block" type="submit" disabled={!hut || !model || update.isPending}>Start chatting</Button>
      </EntryScreen>
    </form>
  }
  return <EntryScreen title="How your bot thinks" panel={{ mood: picked ? 'working' : 'thinking' }}>
    <div className="divide-y divide-hair border-y border-hair">{choices.map((provider) => {
      const { id, short, blurb } = provider
      const active = picked === id
      const ready = firstModel(providers.data, id)
      return <div key={id}>
        <ListRow size="lg" aria-expanded={active} onClick={() => ready ? finish(id) : pick(active ? undefined : id)}>
          <Glyph name={id} size={20} />
          <span className="grid flex-1 whitespace-normal"><b className="text-sm font-medium">{short}</b>
            <span className="text-caption font-normal text-mute">{blurb}</span>
          </span>
          <I icon={ArrowRight01Icon} size={16} className={active ? 'rotate-90' : 'text-mute'} />
        </ListRow>
        {active && <div className="pt-1 pb-4">
          <ConnectProvider provider={provider} onFinish={finish} />
        </div>}
      </div>
    })}</div>
  </EntryScreen>
}

function ConnectProvider({ provider, onFinish }: { provider: typeof choices[number]; onFinish: (id: ProviderId) => void }) {
  if (provider.id === 'claude') return <Claude onFinish={() => onFinish(provider.id)} />
  if (provider.id === 'codex') return <ChatGPT onFinish={() => onFinish(provider.id)} />
  if (provider.id === 'antigravity') return <Antigravity onFinish={() => onFinish(provider.id)} />
  return <KeyForm provider={provider} onFinish={onFinish} />
}

function KeyForm({ provider, onFinish }: { provider: typeof KEY_PROVIDERS[number]; onFinish: (id: ProviderId) => void }) {
  const connect = useConnectProvider()
  return <form className="grid gap-3" onSubmit={(event) => {
    const field = formValues(event)
    connect.mutate({ id: provider.id, apiKey: field('key').trim(), baseUrl: field('baseUrl').trim() || undefined }, { onSuccess: () => onFinish(provider.id) })
  }}>
    {provider.id === 'compatible' && <Input type="url" required name="baseUrl" placeholder="Base URL" aria-label="Base URL" className="h-10" />}
    <Input mono name="key" type="password" autoComplete="off" required placeholder={provider.keyHint ?? 'API key'} aria-label="API key" className="h-10" />
    {provider.keysAt && <a className="w-fit text-caption text-mute underline-offset-4 hover:text-ink hover:underline" href={`https://${provider.keysAt}`} target="_blank" rel="noreferrer">Get a key at {provider.keysAt}</a>}
    <ErrorNote message={connect.error?.message} />
    <Button size="block" type="submit" disabled={connect.isPending}>{connect.isPending ? 'Connecting…' : 'Connect'}</Button>
  </form>
}
