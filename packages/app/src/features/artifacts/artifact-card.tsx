import type { MouseEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight01Icon, BrowserIcon, Download04Icon, File01Icon, File02Icon, GridTableIcon, Image01Icon, Link01Icon, SquareLock02Icon, TextAlignLeftIcon, UserMultipleIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { I } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { artifactPath } from '@/config/paths'
import { request, RequestError } from '@/lib/api-client'
import { PHONE } from '@/lib/media'
import { toastError } from '@/lib/toast'
import { usePath } from '@/lib/router'
import { cn } from '@/lib/utils'
import { CARD_SHELL } from '@/components/chat-card'
import { ArtifactCard, ArtifactView, metaOf, type ArtifactAccess, type ArtifactKind } from '@/features/artifacts/artifact'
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

export function ArtifactCardLink({ agentId, threadId, data }: { agentId: string; threadId: string; data: unknown }) {
  const parsed = ArtifactCard.safeParse(data)
  return parsed.success ? <CardLink agentId={agentId} threadId={threadId} card={parsed.data} /> : null
}

function CardLink({ agentId, threadId, card }: { agentId: string; threadId: string; card: ArtifactCard }) {
  const client = useQueryClient()
  const known = useQuery({ queryKey: artifactKey(card.id), queryFn: () => fetchArtifact(card.id), enabled: false }).data
  const shown = { ...card, title: known?.title ?? card.title, access: known?.access ?? card.access }
  const href = artifactPath({ agentId, threadId, artifactId: card.id })
  const open = usePath() === href
  const fetchSrc = () => client.fetchQuery({ queryKey: artifactKey(card.id), queryFn: () => fetchArtifact(card.id) }).then((view) => withBase(view.src))
  const download = () => fetchSrc().then((src) => {
    const link = document.createElement('a')
    link.href = src
    link.download = card.title
    link.click()
  }, toastError)
  const newTab = () => {
    const tab = window.open('', '_blank')
    fetchSrc().then((src) => { if (tab) tab.location.href = src }, (error: Error) => { tab?.close(); toastError(error) })
  }
  const click = (event: MouseEvent) => {
    if (card.kind !== 'pdf' || !matchMedia(PHONE).matches || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    newTab()
  }
  const body = <>
    <KindTile kind={shown.kind} title={shown.title} />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <b className="truncate text-[14px]/[20px] font-medium">{shown.title}</b>
      <span className="flex items-center gap-1 text-[12px]/[16px] font-medium text-mute"><I icon={ACCESS_ICON[shown.access]} size={11} />{metaOf(shown)}</span>
    </span>
    <I icon={card.kind === 'file' ? Download04Icon : ArrowRight01Icon} size={16} className="shrink-0 text-mute" />
  </>
  if (card.kind === 'file') return <Button type="button" variant="bare" onClick={() => void download()} aria-label={`Download ${shown.title}`} className={cn(CARD, 'cursor-pointer')}>{body}</Button>
  return <a href={href} onClick={click} aria-current={open || undefined} aria-label={`Open ${shown.title}`} className={CARD}>{body}</a>
}

const CARD = cn(CARD_SHELL, 'w-[440px] flex-row items-center gap-3 px-3.5 py-3 text-left no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)] aria-current:bg-tint')
