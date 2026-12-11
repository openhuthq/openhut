import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowExpand01Icon, ArrowShrink01Icon, Cancel01Icon, Download01Icon, File01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { I, TABS_HEAD } from '@/components/kit'
import { LoadingState } from '@/components/loading-state'
import { Md } from '@/components/markdown'
import { requestBlob, RequestError } from '@/lib/api-client'
import { homeFileKey, thumbKey } from '@/lib/query-keys'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useAgent } from '@/lib/queries/agents'
import { saveFile, threadPath } from '@/features/threads/api/threads'

const IMAGES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }
const TEXT = new Set(['md', 'markdown', 'txt', 'json', 'csv', 'log', 'yaml', 'yml', 'toml', 'xml', 'html', 'css', 'js', 'ts', 'tsx', 'py', 'sh', 'sql'])
const MAX_TEXT = 200_000
const WAKE_TRIES = 8
const WAKE_RETRY_MS = 3000

export const FILE_PREFIX = 'file:'

const extOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()

export function opensInPane(path: string): boolean {
  const ext = extOf(path)
  return ext in IMAGES || TEXT.has(ext)
}

export function FilePane({ agentId, threadId, path, sheet, still, enlarged, tabs, onEnlarge, onClose }: { agentId: string; threadId: string; path: string; sheet?: boolean; still?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  const ext = extOf(path)
  const image = IMAGES[ext]
  const client = useQueryClient()
  const thumb = image ? client.getQueryData<string>(thumbKey({ agentId, path })) : undefined
  const file = useQuery({
    queryKey: homeFileKey({ agentId, path }),
    queryFn: async ({ signal }) => {
      if (thumb) return { kind: 'image' as const, url: thumb }
      const blob = await requestBlob({ of: agentId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}`, signal })
      if (image) return { kind: 'image' as const, url: URL.createObjectURL(new Blob([blob], { type: image })) }
      return { kind: 'text' as const, text: blob.size > MAX_TEXT ? `${await blob.slice(0, MAX_TEXT).text()}\n…` : await blob.text() }
    },
    staleTime: 30_000,
    retry: (count, error) => count < WAKE_TRIES && error instanceof RequestError && error.status >= 500,
    retryDelay: WAKE_RETRY_MS,
  })
  const name = path.slice(path.lastIndexOf('/') + 1)
  const agent = useAgent(agentId).data
  const [wasAsleep] = useState(!!agent?.asleep)
  const data = file.data
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card">
    <header className={cn('flex shrink-0 items-center gap-2 border-b border-hair', sheet ? 'h-12 px-2' : cn(TABS_HEAD, !tabs && 'pl-3'))}>
      {sheet && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label="Close" title="Close" onClick={onClose}><I icon={Cancel01Icon} size={20} /></Button>}
      {tabs ?? <span className="min-w-0 truncate font-medium">{name}</span>}
      <span className="flex-1" />
      <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label="Download" title="Download" onClick={() => void saveFile({ agentId, threadId, path }).catch(toastError)}><I icon={Download01Icon} size={16} /></Button>
      {onEnlarge && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label={enlarged ? 'Shrink' : 'Enlarge'} title={enlarged ? 'Shrink' : 'Enlarge'} onClick={() => onEnlarge(!enlarged)}><I icon={enlarged ? ArrowShrink01Icon : ArrowExpand01Icon} size={16} /></Button>}
      {!sheet && <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label={tabs ? 'Close the split' : 'Close'} title={tabs ? 'Close the split' : 'Close'} onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>}
    </header>
    <div className={cn('relative min-h-0 flex-1 overflow-auto', still && 'pointer-events-none')}>
      {file.isPending && (wasAsleep && agent ? <LoadingState asleep icon={File01Icon} line="Waking up the computer…" sub={`${agent.name}’s computer was asleep. The file opens once it’s up.`} /> : <LoadingState icon={File01Icon} line={`Loading ${name}…`} />)}
      {file.error && <LoadingState failed icon={File01Icon} line={`Couldn’t load ${name}`} sub={file.error.message} onRetry={() => void file.refetch()} />}
      {data?.kind === 'image' && <div className="grid min-h-full place-items-center p-6"><img src={data.url} alt={name} className="block max-h-full max-w-full rounded-lg object-contain" /></div>}
      {data?.kind === 'text' && (ext === 'md' || ext === 'markdown'
        ? <div className="mx-auto max-w-[760px] px-8 py-7"><Md text={data.text} className="doc" /></div>
        : <pre className="m-0 px-5 py-4 font-mono text-xs/[18px] whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{data.text}</pre>)}
    </div>
  </div>
}

