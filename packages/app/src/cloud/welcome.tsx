import { useState } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { KEY_PROVIDERS, PROVIDERS, type ProviderId } from '@openhut/common/models/provider.ts'
import { Claude, ChatGPT } from '@/cloud/team-sign-in'
import { ErrorNote } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FacePicker } from '@/features/agents/components/face-picker'
import { BIG, EntryScreen } from '@/features/auth/entry'
import { useConnectProvider } from '@/features/models/api'
import { agentPath } from '@/config/paths'
import { formValues } from '@/lib/form'
import { firstModel } from '@/lib/models'
import { useAgents, useUpdateAgent } from '@/lib/queries/agents'
import { useMe } from '@/lib/queries/people'
import { useProviders } from '@/lib/queries/models'
import { navigate } from '@/lib/router'

const choices = [...PROVIDERS.filter((provider) => provider.kind === 'subscription'), ...KEY_PROVIDERS]

export function Welcome() {
  const [picked, pick] = useState<ProviderId>()
  const [connected, finish] = useState<ProviderId>()
  const [face, setFace] = useState<string>()
  const me = useMe()
  const providers = useProviders()
  const agents = useAgents()
  const hut = agents.data?.find((agent) => agent.profile === EGGHEAD.profile)
  const update = useUpdateAgent(hut?.id ?? '')
  const back = { label: 'Choose another model', onClick: () => { finish(undefined); pick(undefined) } }
  if (connected) {
    const model = firstModel(providers.data, connected)
    return <form onSubmit={(event) => {
      const field = formValues(event)
      const name = field('name').trim()
      if (hut && model && name) update.mutate({ name, face: field('face'), model }, { onSuccess: async () => { await me.refetch(); navigate(agentPath({ agentId: hut.id }), true) } })
    }}>
      <EntryScreen title="Meet your first agent" back={back}
        panel={{ mood: 'done', face }}
        icon={<div className="mb-5 flex h-24 items-center justify-center min-[900px]:order-last min-[900px]:mt-4 min-[900px]:mb-0 min-[900px]:h-20"><FacePicker initial={EGGHEAD.face} onFaceChange={setFace} compact /></div>}>
        <label htmlFor="agent-name" className="-mb-1.5 text-[13px] font-medium phone:sr-only">Agent name</label>
        <Input id="agent-name" name="name" required maxLength={40} defaultValue={EGGHEAD.name} autoComplete="off" className="h-10 text-base phone:h-12 phone:text-center" />
        <ErrorNote message={update.error?.message ?? agents.error?.message ?? providers.error?.message} />
        {!hut && !agents.isFetching && <Button type="button" variant="link" onClick={() => void agents.refetch()}>Check for your agent</Button>}
        {!model && !providers.isFetching && <Button type="button" variant="link" onClick={() => void providers.refetch()}>Check for models again</Button>}
        <Button type="submit" className={BIG} disabled={!hut || !model || update.isPending}>Start chatting</Button>
      </EntryScreen>
    </form>
  }
  return <EntryScreen title="How your agent thinks" panel={{ mood: picked ? 'working' : 'thinking' }}>
    <div className="divide-y divide-hair border-y border-hair">{choices.map((provider) => {
      const { id, short, blurb } = provider
      const active = picked === id
      const ready = firstModel(providers.data, id)
      return <div key={id}>
        <Button type="button" variant="bare" aria-expanded={active} className="flex min-h-14 w-full items-center gap-3 py-2 text-left" onClick={() => ready ? finish(id) : pick(active ? undefined : id)}>
          <Glyph name={id} size={20} />
          <span className="grid flex-1 whitespace-normal"><b className="text-sm font-medium">{short}</b>
            <span className="text-[13px]/[18px] font-normal text-mute">{blurb}</span>
          </span>
          <I icon={ArrowRight01Icon} size={16} className={active ? 'rotate-90' : 'text-mute'} />
        </Button>
        {active && <div className="pt-1 pb-4">
          {id === 'claude' ? <Claude onFinish={() => finish(id)} /> : id === 'codex' ? <ChatGPT onFinish={() => finish(id)} /> : <KeyForm provider={provider} onFinish={finish} />}
        </div>}
      </div>
    })}</div>
  </EntryScreen>
}

function KeyForm({ provider, onFinish }: { provider: typeof KEY_PROVIDERS[number]; onFinish: (id: ProviderId) => void }) {
  const connect = useConnectProvider()
  return <form className="grid gap-3" onSubmit={(event) => {
    const field = formValues(event)
    connect.mutate({ id: provider.id, apiKey: field('key').trim(), baseUrl: field('baseUrl').trim() || undefined }, { onSuccess: () => onFinish(provider.id) })
  }}>
    {provider.id === 'compatible' && <Input type="url" required name="baseUrl" placeholder="Base URL" aria-label="Base URL" className="h-10" />}
    <Input mono name="key" type="password" autoComplete="off" required placeholder={provider.keyHint ?? 'API key'} aria-label="API key" className="h-10" />
    {provider.keysAt && <a className="w-fit text-[13px] text-mute underline-offset-4 hover:text-ink hover:underline" href={`https://${provider.keysAt}`} target="_blank" rel="noreferrer">Get a key at {provider.keysAt}</a>}
    <ErrorNote message={connect.error?.message} />
    <Button className={BIG} type="submit" disabled={connect.isPending}>{connect.isPending ? 'Connecting…' : 'Connect'}</Button>
  </form>
}
