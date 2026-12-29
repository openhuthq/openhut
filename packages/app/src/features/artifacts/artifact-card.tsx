import { useState, type MouseEvent, type ReactNode } from 'react'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { BrowserIcon, Download04Icon, File01Icon, File02Icon, GridTableIcon, Image01Icon, Link01Icon, SquareLock02Icon, TextAlignLeftIcon, UserMultipleIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useAppForPage } from '@/db/team-apps'
import { CardHead, ChatCard } from '@/components/chat-card'
import { TeamAppCard } from '@/components/team-app-card'
import { I } from '@/components/ui/icon'
import { Press } from '@/components/ui/button'
import { artifactPath } from '@/config/paths'
import { request, RequestError } from '@/lib/api-client'
import { PHONE } from '@/lib/media'
import { Feedback } from '@/components/feedback'
import { usePath } from '@/lib/router'
import { cn } from '@/lib/utils'
import { ArtifactCard, ArtifactView, metaOf, titleParts, type ArtifactAccess, type ArtifactKind } from '@/features/artifacts/artifact'
import { withBase } from '@/lib/base'

const KIND: Record<ArtifactKind, { icon: IconSvgElement; tone: string }> = {
  page: { icon: BrowserIcon, tone: 'text-[oklch(57%_.14_255)]' },
  pdf: { icon: File02Icon, tone: 'text-[oklch(58%_.17_27)]' },
  image: { icon: Image01Icon, tone: 'text-[oklch(55%_.15_295)]' },
  md: { icon: TextAlignLeftIcon, tone: 'text-[oklch(50%_.03_255)]' },
  file: { icon: File01Icon, tone: 'text-[oklch(56%_.13_150)]' },
}

export const ACCESS_ICON: Record<ArtifactAccess, IconSvgElement> = { private: SquareLock02Icon, team: UserMultipleIcon, link: Link01Icon }

export const artifactKey = (id: string) => ['artifacts', id]

export const retryUnlessGone = (count: number, error: Error) => !(error instanceof RequestError && error.status === 404) && count < 2

export const artifactQuery = (id: string) => queryOptions({
  queryKey: artifactKey(id),
  queryFn: () => request({ schema: ArtifactView, path: `/api/artifacts/${encodeURIComponent(id)}` }),
  retry: retryUnlessGone,
})

export function kindIcon({ kind, title }: { kind: ArtifactKind; title: string }) {
  return kind === 'file' && /\.(csv|tsv|xlsx?)$/i.test(title) ? GridTableIcon : KIND[kind].icon
}

export function KindTile({ kind, title, small, large }: { kind: ArtifactKind; title: string; small?: boolean; large?: boolean }) {
  const icon = kindIcon({ kind, title })
  return <span className={cn('grid shrink-0 place-items-center bg-soft', small && 'size-[22px] rounded-md', large && 'size-10 rounded-lg', !small && !large && 'size-8 rounded-lg', KIND[kind].tone)}><I icon={icon} size={small ? 13 : 18} /></span>
}

export function ArtifactCardLink({ botId, threadId, data }: { botId: string; threadId: string; data: unknown }) {
  const parsed = ArtifactCard.safeParse(data)
  if (parsed.success) return <CardLink botId={botId} threadId={threadId} card={parsed.data} />
  const id = (data as { id?: unknown } | null)?.id
  return typeof id === 'string' ? <LinkedCard botId={botId} threadId={threadId} id={id} /> : null
}

// An artifact a reply links to: its card, from what the artifact is now.
function LinkedCard({ botId, threadId, id }: { botId: string; threadId: string; id: string }) {
  const view = useQuery(artifactQuery(id)).data
  return view ? <CardLink botId={botId} threadId={threadId} card={{ id: view.id, title: view.title, kind: view.kind, access: view.access, size: view.size }} /> : null
}

// A link to an artifact reads as its title in the sentence; its card shows under the message.
export function ArtifactName({ id, href, fallback }: { id: string; href: string; fallback: ReactNode }) {
  const view = useQuery(artifactQuery(id)).data
  return view ? <a href={href} className="text-ink underline decoration-mute-2 underline-offset-2">{view.title}</a> : fallback
}

function CardLink({ botId, threadId, card }: { botId: string; threadId: string; card: ArtifactCard }) {
  const client = useQueryClient()
  const [failure, setFailure] = useState<string>()
  const known = useQuery({ ...artifactQuery(card.id), enabled: false }).data
  const shown = { ...card, title: known?.title ?? card.title, access: known?.access ?? card.access }
  const { start, end } = titleParts(shown.title)
  const href = artifactPath({ botId, threadId, artifactId: card.id })
  const open = usePath() === href
  const app = useAppForPage(card.kind === 'page' ? card.id : undefined)
  if (app) return <TeamAppCard app={app} />
  const fetchSrc = () => client.fetchQuery(artifactQuery(card.id)).then((view) => withBase(view.src))
  const download = async () => {
    setFailure(undefined)
    try {
      const src = await fetchSrc()
      const link = document.createElement('a')
      link.href = src
      link.download = card.title
      link.click()
    } catch {
      setFailure('Couldn’t download this file. Try again.')
    }
  }
  const newTab = () => {
    setFailure(undefined)
    const tab = window.open('', '_blank')
    if (!tab) return setFailure('Couldn’t open a tab. Allow pop-ups and try again.')
    fetchSrc().then((src) => { tab.location.href = src }).catch(() => { tab.close(); setFailure('Couldn’t open this file. Try again.') })
  }
  const click = (event: MouseEvent) => {
    if (card.kind !== 'pdf' || !matchMedia(PHONE).matches || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    newTab()
  }
  const body = <CardHead icon={<KindTile kind={shown.kind} title={shown.title} />} title={<>{start}{end && <span className="inline-block max-w-full">{end}</span>}</>}
    status={<>{metaOf(shown)}<Feedback error message={failure} /></>} opens={card.kind !== 'file'} aside={card.kind === 'file' && <I icon={Download04Icon} size={16} className="text-mute" />} />
  if (card.kind === 'file') return <ChatCard className={CARD} render={<Press onClick={() => void download()} aria-label={`Download ${shown.title}`} />}>{body}</ChatCard>
  return <ChatCard className={CARD} render={<a href={href} onClick={click} aria-current={open || undefined} aria-label={`Open ${shown.title}`}>{body}</a>} />
}

const CARD = 'cursor-pointer text-left no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)] aria-current:bg-tint'
