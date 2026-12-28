import { useState, type MouseEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight01Icon, BrowserIcon, Download04Icon, File01Icon, File02Icon, GridTableIcon, Image01Icon, Link01Icon, SquareLock02Icon, TextAlignLeftIcon, UserMultipleIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { appState } from '@openhut/common/team-app.ts'
import { useAppForPage, useTeamApps } from '@/db/team-apps'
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
  page: { icon: BrowserIcon, tone: 'text-[oklch(57%_.14_255)] bg-[color-mix(in_oklch,oklch(57%_.14_255)_13%,var(--card))]' },
  pdf: { icon: File02Icon, tone: 'text-[oklch(58%_.17_27)] bg-[color-mix(in_oklch,oklch(58%_.17_27)_13%,var(--card))]' },
  image: { icon: Image01Icon, tone: 'text-[oklch(55%_.15_295)] bg-[color-mix(in_oklch,oklch(55%_.15_295)_13%,var(--card))]' },
  md: { icon: TextAlignLeftIcon, tone: 'text-[oklch(50%_.03_255)] bg-[color-mix(in_oklch,oklch(50%_.03_255)_13%,var(--card))]' },
  file: { icon: File01Icon, tone: 'text-[oklch(56%_.13_150)] bg-[color-mix(in_oklch,oklch(56%_.13_150)_13%,var(--card))]' },
}

export const ACCESS_ICON: Record<ArtifactAccess, IconSvgElement> = { private: SquareLock02Icon, team: UserMultipleIcon, link: Link01Icon }

export const artifactKey = (id: string) => ['artifacts', id]

export function fetchArtifact(id: string) {
  return request({ schema: ArtifactView, path: `/api/artifacts/${encodeURIComponent(id)}` })
}

export const retryUnlessGone = (count: number, error: Error) => !(error instanceof RequestError && error.status === 404) && count < 2

export function kindIcon({ kind, title }: { kind: ArtifactKind; title: string }) {
  return kind === 'file' && /\.(csv|tsv|xlsx?)$/i.test(title) ? GridTableIcon : KIND[kind].icon
}

export function KindTile({ kind, title, small, large }: { kind: ArtifactKind; title: string; small?: boolean; large?: boolean }) {
  const icon = kindIcon({ kind, title })
  return <span className={cn('grid shrink-0 place-items-center', small && 'size-[22px] rounded-md', large && 'size-10 rounded-[10px]', !small && !large && 'size-9 rounded-[9px]', KIND[kind].tone)}><I icon={icon} size={small ? 13 : 18} /></span>
}

export function ArtifactCardLink({ botId, threadId, data }: { botId: string; threadId: string; data: unknown }) {
  const parsed = ArtifactCard.safeParse(data)
  if (parsed.success) return <CardLink botId={botId} threadId={threadId} card={parsed.data} />
  const id = (data as { id?: unknown } | null)?.id
  return typeof id === 'string' ? <LinkedCard botId={botId} threadId={threadId} id={id} /> : null
}

// An artifact a reply links to: its card, from what the artifact is now.
function LinkedCard({ botId, threadId, id }: { botId: string; threadId: string; id: string }) {
  const view = useQuery({ queryKey: artifactKey(id), queryFn: () => fetchArtifact(id), retry: retryUnlessGone }).data
  return view ? <CardLink botId={botId} threadId={threadId} card={{ id: view.id, title: view.title, kind: view.kind, access: view.access, size: view.size }} /> : null
}

// A link to an artifact reads as its title in the sentence; its card shows under the message.
export function ArtifactName({ id, href, fallback }: { id: string; href: string; fallback: ReactNode }) {
  const view = useQuery({ queryKey: artifactKey(id), queryFn: () => fetchArtifact(id), retry: retryUnlessGone }).data
  const app = useAppForPage(view?.kind === 'page' ? id : undefined)
  const base = useTeamApps(!!app).data?.base
  const url = app && appState(app, base).url
  return view ? <a href={url || href} target={url ? '_blank' : undefined} rel="noopener noreferrer" className="text-ink underline decoration-mute-2 underline-offset-2">{view.title}</a> : fallback
}

function CardLink({ botId, threadId, card }: { botId: string; threadId: string; card: ArtifactCard }) {
  const client = useQueryClient()
  const [failure, setFailure] = useState<string>()
  const known = useQuery({ queryKey: artifactKey(card.id), queryFn: () => fetchArtifact(card.id), enabled: false }).data
  const shown = { ...card, title: known?.title ?? card.title, access: known?.access ?? card.access }
  const { start, end } = titleParts(shown.title)
  const href = artifactPath({ botId, threadId, artifactId: card.id })
  const open = usePath() === href
  const app = useAppForPage(card.kind === 'page' ? card.id : undefined)
  if (app) return <TeamAppCard app={app} />
  const fetchSrc = () => client.fetchQuery({ queryKey: artifactKey(card.id), queryFn: () => fetchArtifact(card.id) }).then((view) => withBase(view.src))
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
  const body = <>
    <KindTile kind={shown.kind} title={shown.title} />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <b className="text-sm font-medium text-balance wrap-anywhere">{start}{end && <span className="inline-block max-w-full">{end}</span>}</b>
      <span className="flex items-center gap-1 text-xs font-medium text-mute"><I icon={ACCESS_ICON[shown.access]} size={11} />{metaOf(shown)}</span>
      <Feedback error message={failure} />
    </span>
    <I icon={card.kind === 'file' ? Download04Icon : ArrowRight01Icon} size={16} className="shrink-0 text-mute" />
  </>
  if (card.kind === 'file') return <Press onClick={() => void download()} aria-label={`Download ${shown.title}`} className={cn(CARD, 'cursor-pointer')}>{body}</Press>
  return <a href={href} onClick={click} aria-current={open || undefined} aria-label={`Open ${shown.title}`} className={CARD}>{body}</a>
}

const CARD = cn('flex min-w-0 flex-col overflow-hidden rounded-lg border border-hair bg-card text-ink w-[440px] max-w-full flex-row items-center gap-3 px-3.5 py-3 text-left no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)] aria-current:bg-tint')
