import { useEffect, useState } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { askTitle } from '@openhut/common/asks/words.ts'
import { Face } from '@/components/bot-face'
import { Button } from '@/components/ui/button'
import { ChatCard } from '@/components/chat-card'
import { Approve, AskFields, RequestCard } from '@/components/request-card'
import { usePath, useSearch } from '@/lib/router'
import { threadRoute } from '@/config/paths'
import { notice } from '@/lib/toast'
import type { AskKinds, PendingProps } from '@/lib/asks'
import { isLater, snooze, useAnswer, useAsks } from '@/db/asks'

function useChatAsks(botId: string) {
  const linked = new URLSearchParams(useSearch()).get('ask')
  const asks = useAsks(botId).data ?? []
  return { asks, linked: asks.find((each) => each.id === linked && each.status === 'open') }
}

export function AskCards({ bot, ids, kinds }: { bot: Bot; ids: string[]; kinds: AskKinds }) {
  const { asks, linked } = useChatAsks(bot.id)
  const shown = ids.flatMap((id) => asks.filter((each) => each.id === id && each !== linked))
  return <AskList bot={bot} asks={shown} kinds={kinds} />
}

const waited = new Set<string>()

export function PendingAsks({ bot, threadId, shown, here, kinds }: PendingProps & { kinds: AskKinds }) {
  const { asks, linked } = useChatAsks(bot.id)
  const path = usePath()
  const besides = ({ threadId: at }: Ask) => !!at && at !== threadId && path.startsWith(threadRoute({ botId: bot.id, threadId: at }))
  const mine = asks.filter((each) => !shown.has(each.id) && (threadId === bot.id ? !besides(each) : (each.threadId ?? bot.id) === threadId))
  for (const each of mine) if (each.status === 'open') waited.add(each.id)
  const listed = mine.filter((each) => each !== linked && waited.has(each.id)).concat(linked ?? []).filter((each) => here(each, each === linked))
  if (!listed.length) return null
  return <div className="mt-2 flex w-full flex-col gap-4 phone:mt-3"><AskList bot={bot} asks={listed} kinds={kinds} /></div>
}

function AskList({ bot, asks, kinds }: { bot: Bot; asks: Ask[]; kinds: AskKinds }) {
  const later = asks.filter(isLater)
  const [, wake] = useState(0)
  const back = Math.min(...later.map((each) => Date.parse(each.snoozedUntil ?? '')))
  useEffect(() => {
    if (!Number.isFinite(back)) return
    const timer = setTimeout(() => wake(back), back - Date.now() + 100)
    return () => clearTimeout(timer)
  }, [back])
  const now = asks.filter((each) => !later.includes(each))
  const rows = now.filter((each) => kinds.rows[each.kind])
  const done = rows.filter((each) => each.status !== 'open').length
  const listed = rows.length > 1 && done < rows.length ? rows : []
  return <>
    {listed.length > 0 && <ChatCard className="gap-3 p-4" data-checklist>
      {listed.map((ask) => {
        const Row = kinds.rows[ask.kind]
        return Row && <Row key={ask.id} bot={bot} ask={ask} row />
      })}
      <p className="m-0 text-xs text-mute tabular-nums">{done} of {rows.length} done</p>
    </ChatCard>}
    {now.filter((each) => !listed.includes(each)).map((ask) => <OneAsk key={ask.id} bot={bot} ask={ask} kinds={kinds} />)}
    {later.map((ask) => <div key={ask.id} className="max-w-[560px]"><LaterAsk bot={bot} ask={ask} /></div>)}
  </>
}

export function OneAsk({ bot, ask, kinds }: { bot: Bot; ask: Ask; kinds: AskKinds }) {
  const Card = kinds.rows[ask.kind] ?? kinds.cards[ask.kind] ?? AskCard
  return <Card bot={bot} ask={ask} />
}

function AskCard({ bot, ask }: { bot: Bot; ask: Ask }) {
  const answer = useAnswer(bot.id)
  return <RequestCard bot={bot} change={ask} error={answer.error?.message}
    actions={<Approve disabled={answer.isPending} onClick={() => answer.mutate({ id: ask.id, verb: 'approvals', body: {} })} />}>
    <AskFields ask={ask} />
  </RequestCard>
}

export function LaterAsk({ bot, ask }: { bot: Bot | undefined; ask: Ask }) {
  return <div className="flex min-h-11 w-full items-center gap-2.5 py-1 text-base text-body">
    {bot && <Face bot={bot} size={32} label={bot.name} />}
    <div className="min-w-0 flex-1 wrap-anywhere">{askTitle(ask)}
      <div className="text-xs text-mute">Back at {new Date(ask.snoozedUntil ?? '').toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
    </div>
    <Button size="sm" variant="quiet" onClick={() => snooze(ask.id, null).catch((error: Error) => notice({ title: 'Couldn’t restore request', note: error.message, failure: true }))}>Bring back</Button>
  </div>
}
