import { splitModelKey, type ProviderId } from '@openhut/common/models/provider.ts'
import { Face, FaceStack } from '@/components/bot-face'
import { useBots } from '@/db/bots'

const names = new Intl.ListFormat('en-US', { type: 'conjunction', style: 'long' })

export function ProviderBots({ id, fallback }: { id: ProviderId; fallback: string }) {
  const bots = useBots().data?.filter((bot) => splitModelKey(bot.model ?? '')?.provider === id) ?? []
  return <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
    {bots.length ? <>
      <FaceStack size={22} max={6} label={names.format(bots.map(({ name }) => name))}
        faces={bots.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={22} still /> }))} />
      <span>{bots.length === 1 ? '1 bot' : `${bots.length} bots`}</span>
    </> : fallback}
    {id === 'codex' && <a href="https://chatgpt.com" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">Check limits on ChatGPT</a>}
  </span>
}
