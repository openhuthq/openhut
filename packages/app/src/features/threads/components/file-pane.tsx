import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download01Icon, File01Icon, MusicNote01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { PHONE, useMedia } from '@/lib/media'
import { I } from '@/components/ui/icon'
import { Pdf } from '@/components/pdf'
import { PaneHead } from '@/components/window'
import { LoadingState } from '@/components/loading-state'
import { extOf, isText, MAX_TEXT, TextView } from '@/components/text-view'
import { requestBlob, RequestError } from '@/lib/api-client'
import { homeFileKey, thumbKey } from '@/lib/query-keys'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { withBase } from '@/lib/base'
import { fileUrl, saveFile } from '@/features/threads/api/threads'
import { PAPER } from '@openhut/common/page-paper.ts'
import { wakeBot } from '@/db/bots'
import { mediaTypeOf, playable, unplayable } from '@/features/threads/files'
import { AudioPlayer } from '@/features/threads/components/player'

const TRIES = 2

export const FILE_PREFIX = 'file:'

export const fileId = ({ path, messageId }: { path: string; messageId?: string }) => `${FILE_PREFIX}${path}${messageId ? `#${messageId}` : ''}`

const refOf = (id: string) => {
  const [, path = '', messageId] = /^file:(.*?)(?:#(msg_[^#]+))?$/s.exec(id) ?? []
  return { path, messageId }
}

export function opensInPane(path: string): boolean {
  return Boolean(mediaTypeOf(path)) || isText(path) || extOf(path) === 'pdf'
}

export function FilePane({ botId, botName, asleep, threadId, id, sheet, still, enlarged, onEnlarge, onClose }: { botId: string; botName: string; asleep: boolean; threadId: string; id: string; sheet?: boolean; still?: boolean; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  const { path, messageId } = refOf(id)
  const phone = useMedia(PHONE)
  const ext = extOf(path)
  const type = mediaTypeOf(path)
  const image = type.startsWith('image/') ? type : undefined
  const video = type.startsWith('video/')
  const media = playable(type)
  const [broken, setBroken] = useState(false)
  const url = fileUrl({ threadId, path, messageId })
  const client = useQueryClient()
  const thumb = image ? client.getQueryData<string>(thumbKey({ botId, path, messageId })) : undefined
  const file = useQuery({
    queryKey: [...homeFileKey({ botId, path, messageId }), asleep],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      if (thumb) return { kind: 'image' as const, url: thumb }
      const blob = await requestBlob({ of: botId, path: url, signal })
      if (image) return { kind: 'image' as const, url: URL.createObjectURL(new Blob([blob], { type: image })) }
      if (ext === 'pdf') return { kind: 'pdf' as const, url: URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })) }
      if (ext === 'html') return { kind: 'page' as const, html: await blob.text() }
      return { kind: 'text' as const, text: await blob.slice(0, MAX_TEXT).text(), cut: blob.size > MAX_TEXT }
    },
    enabled: !media,
    staleTime: 30_000,
    retry: (count, error) => count < TRIES && !(error instanceof RequestError),
  })
  const name = path.slice(path.lastIndexOf('/') + 1)
  const data = file.data
  const download = useMutation({ mutationFn: () => saveFile({ botId, threadId, path, messageId }) })
  const probe = useMutation({ mutationFn: () => requestBlob({ of: botId, path: url, headers: { range: 'bytes=0-0' } }) })
  const wake = useMutation({ mutationFn: () => wakeBot({ botId }) })
  const { mutate: wakeUp } = wake
  // The saved copy opens while the computer sleeps. Only a file without one has to wake it.
  const waking = asleep && (media ? broken : file.isError)
  useEffect(() => { if (waking) wakeUp() }, [waking, wakeUp])
  useEffect(() => setBroken(false), [asleep])
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    <PaneHead sheet={sheet} title={<span title={name} className="min-w-0 truncate font-medium">{name}</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose}>
      <Button variant={phone ? 'float' : 'ghost'} size="icon" round={phone} aria-label="Download" title="Download" disabled={download.isPending} onClick={() => download.mutate()}><I icon={Download01Icon} size={16} className="phone:size-5" /></Button>
    </PaneHead>
    <Feedback className="px-4" error={download.error} message="Couldn’t download the file. Try Download again." />
    <div className={cn('relative min-h-0 flex-1 overflow-auto', still && 'pointer-events-none')}>
      {waking && wake.error && <LoadingState failed icon={File01Icon} line={`Couldn’t wake ${botName}’s computer`} sub={wake.error.message} onRetry={() => wake.mutate()} />}
      {waking && !wake.error && <LoadingState asleep icon={File01Icon} line={`Waking ${botName}’s computer…`} sub={`${name} opens once it’s awake. This can take up to a minute.`} />}
      {media && !waking && (broken
        ? <LoadingState failed icon={File01Icon} line={`Couldn’t play ${name}`} sub={probe.isSuccess || probe.isError ? unplayable({ name, error: probe.error }) : undefined} onRetry={() => { probe.reset(); setBroken(false) }} />
        : <div className="absolute inset-0 flex items-center justify-center p-6">{video
          ? <video key={path} src={withBase(url)} controls playsInline preload="metadata" onError={() => { setBroken(true); probe.mutate() }} className="block max-h-full max-w-full rounded-lg" />
          : <div className="flex flex-col items-center gap-4"><span className="grid size-20 place-items-center rounded-lg bg-soft text-mute"><I icon={MusicNote01Icon} size={32} /></span><AudioPlayer key={path} src={withBase(url)} name={name} onError={() => { setBroken(true); probe.mutate() }} /></div>}</div>)}
      {!media && file.isPending && <LoadingState icon={File01Icon} line={`Loading ${name}…`} />}
      {file.error && !waking && <LoadingState failed icon={File01Icon} line={`Couldn’t load ${name}`} sub={file.error.message} onRetry={() => void file.refetch()} />}
      {data?.kind === 'image' && <div className="grid min-h-full place-items-center p-6"><img src={data.url} alt={name} className="block max-h-full max-w-full rounded-lg object-contain" /></div>}
      {data?.kind === 'pdf' && <Pdf title={name} src={data.url} />}
      {data?.kind === 'page' && <iframe title={name} srcDoc={data.html + PAPER} sandbox="allow-scripts" className="block size-full border-0 bg-white" />}
      {data?.kind === 'text' && <TextView name={name} text={data.text} cut={data.cut} />}
    </div>
  </div>
}
