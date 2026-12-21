import { useContext, useLayoutEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react'
import * as z from 'zod/mini'
import { artifactPath } from '@/config/paths'
import { ArrowExpand01Icon } from '@hugeicons/core-free-icons'
import { fileInHome } from '@openhut/common/threads/thread.ts'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { sizeOf } from '@/lib/format'
import { threadPath } from '@/db/threads'
import { saveFile, useFileSize, useThumb } from '@/features/threads/api/threads'
import { homeFile, mediaTypeOf, playable, RASTER } from '@/features/threads/files'
import { AudioPlayer, VideoThumb } from '@/features/threads/components/player'
import { media } from '@/lib/markdown'
import { useMutation } from '@tanstack/react-query'
import { Feedback } from '@/components/feedback'
import { FILE_PREFIX, opensInPane } from '@/features/threads/components/file-pane'
import { withBase } from '@/lib/base'
import { OutLink, WideTable } from '@/components/markdown'
import { FileChip } from '@/features/threads/components/file-drop'
import { ZoomImage } from '@/features/threads/components/image-viewer'
import { keepTable, TABLE_PREFIX } from '@/features/threads/components/table-pane'
import { navigate } from '@/lib/router'
import { fitColumns } from '@/features/threads/table-fit'
import { ChatFiles } from '@/features/threads/components/messages'

export function SentFile({ name, path, mediaType }: { name: string; path: string; mediaType: string }) {
  const { agentId: botId, threadId } = useContext(ChatFiles)
  const download = useMutation({ mutationFn: () => saveFile({ botId, threadId, path }) })
  const [broken, setBroken] = useState<string>()
  const media = mediaTypeOf(path)
  const plays = playable(media) && broken !== path
  const show = () => {
    if (opensInPane(path)) navigate(artifactPath({ botId, threadId, artifactId: `${FILE_PREFIX}${path}` }))
    else if (!download.isPending) download.mutate()
  }
  const raster = RASTER.includes(mediaType)
  const thumb = useThumb({ botId, threadId, path, mediaType })
  const size = useFileSize({ botId, threadId, path: (raster && !thumb.isError) || plays ? '' : path })
  if (plays) return <MediaPlayer src={withBase(`${threadPath(threadId)}/files?${new URLSearchParams({ path })}`)} mediaType={media} name={name} onOpen={show} onError={() => setBroken(path)} />
  if (raster && thumb.isPending) return <span role="img" aria-label={`Loading ${name}`} className="thumb block aspect-[4/3] h-60 max-w-[70vw] rounded-2xl border-[0.5px] border-hair bg-soft motion-safe:animate-pulse" />
  return <>
    {thumb.data ? <Thumb src={thumb.data} name={name} onOpen={show} /> :
      <FileChip name={name} image={mediaType.startsWith('image/')} detail={size === undefined ? undefined : sizeOf(size)} onOpen={show} />}
    <Feedback error={download.error} message="Couldn’t download the file. Open it again to retry." />
  </>
}

export function Thumb({ src, name, onOpen }: { src: string; name: string; onOpen: () => void }) {
  return <Press aria-label={`Open ${name}`} onClick={onOpen} className="thumb block h-60 w-fit max-w-full cursor-pointer overflow-hidden rounded-2xl border-[0.5px] border-hair bg-transparent p-0"><img src={src} alt={name} className="!m-0 block h-full w-auto max-w-[min(420px,70vw)] !rounded-none object-cover" /></Press>
}

export function FileCode({ children, className }: { children?: ReactNode; className?: string }) {
  const path = typeof children === 'string' ? homeFile(children) : undefined
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  return <code className={className}>{children}</code>
}

export function MediaPlayer({ mediaType, ...props }: { src: string; mediaType: string; name: string; onOpen: () => void; onError: () => void }) {
  return mediaType.startsWith('video/') ? <VideoThumb key={props.src} {...props} /> : <AudioPlayer {...props} />
}

export function OutMedia({ href, mediaType, children }: { href: string; mediaType: string; children?: ReactNode }) {
  const [broken, setBroken] = useState<string>()
  if (broken === href) return <OutLink href={href}>{children}</OutLink>
  return <MediaPlayer src={href} mediaType={mediaType} name={nameOf(href.split(/[?#]/)[0]!)} onOpen={() => window.open(href, '_blank', 'noopener')} onError={() => setBroken(href)} />
}

export function ChatImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const path = typeof src === 'string' ? homeFile(src) : undefined
  if (!path) return typeof src === 'string' ? <ZoomImage src={src} name={alt ?? nameOf(src)} className="max-w-[520px]" /> : null
  return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
}

export function nameOf(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function ChatTable({ children }: { children?: ReactNode }) {
  const { agentId: botId, threadId } = useContext(ChatFiles)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const scroller = box.current?.lastElementChild
    const table = scroller?.querySelector('table')
    if (!(scroller instanceof HTMLElement) || !table) return
    const fit = () => {
      const heads = [...table.rows[0]?.cells ?? []]
      table.style.tableLayout = ''
      heads.forEach((cell) => { cell.style.width = '' })
      if (table.offsetWidth <= scroller.clientWidth) return
      const pads = heads.map((cell) => parseFloat(getComputedStyle(cell).paddingLeft) + parseFloat(getComputedStyle(cell).paddingRight))
      const widths = fitColumns({ widths: heads.map((cell, index) => cell.offsetWidth - pads[index]!), room: pads.reduce((room, pad) => room - pad, scroller.clientWidth) })
      heads.forEach((cell, index) => { cell.style.width = `${widths[index]! + pads[index]!}px` })
      table.style.tableLayout = 'fixed'
    }
    const observer = new ResizeObserver(fit)
    observer.observe(scroller)
    return () => observer.disconnect()
  })
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const id = keepTable({ text: box.current?.lastElementChild?.textContent ?? '', table: children })
    navigate(artifactPath({ botId, threadId, artifactId: `${TABLE_PREFIX}${id}` }))
  }
  return <div ref={box} className="chat-table">
    <div className="flex justify-end"><Button variant="quiet" title="Open table" onClick={open}><I icon={ArrowExpand01Icon} size={12} />Expand</Button></div>
    <WideTable>{children}</WideTable>
  </div>
}
