import { Children, isValidElement, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { artifactPath } from '@/config/paths'
import { ArrowExpand01Icon } from '@hugeicons/core-free-icons'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { sizeOf } from '@/lib/format'
import { fileUrl, saveFile, useFileSize, useThumb } from '@/features/threads/api/threads'
import { homeFile, linkedFile, mediaTypeOf, playable, RASTER } from '@/features/threads/files'
import { AudioPlayer, VideoThumb } from '@/features/threads/components/player'
import { useMutation } from '@tanstack/react-query'
import { Feedback } from '@/components/feedback'
import { fileId, opensInPane } from '@/features/threads/components/file-pane'
import { withBase } from '@/lib/base'
import { OutLink, WideTable } from '@/components/markdown'
import { FileChip } from '@/features/threads/components/file-drop'
import { ZoomImage } from '@/features/threads/components/image-viewer'
import { tableId, TABLE_PREFIX } from '../table'
import { navigate } from '@/lib/router'
import { SHORT, fitColumns, staysWhole, wholeColumn } from '@/features/threads/table-fit'
import { ChatFiles, ChatParts, ShownFiles } from '@/features/threads/components/messages'

export function SentFile({ name, path, mediaType }: { name: string; path: string; mediaType: string }) {
  const { agentId: botId, threadId, messageId } = useContext(ChatFiles)
  const file = { botId, threadId, path, messageId }
  const download = useMutation({ mutationFn: () => saveFile(file) })
  const [broken, setBroken] = useState<string>()
  const media = mediaTypeOf(path)
  const plays = playable(media) && broken !== path
  const show = () => {
    if (opensInPane(path)) navigate(artifactPath({ botId, threadId, artifactId: fileId({ path, messageId }) }))
    else if (!download.isPending) download.mutate()
  }
  const raster = RASTER.includes(mediaType)
  const thumb = useThumb({ ...file, mediaType })
  const size = useFileSize({ ...file, path: (raster && !thumb.isError && broken !== path) || plays ? '' : path })
  if (plays) return <MediaPlayer src={withBase(fileUrl(file))} mediaType={media} name={name} onOpen={show} onError={() => setBroken(path)} />
  if (raster && thumb.isPending) return <span role="img" aria-label={`Loading ${name}`} className="thumb block aspect-[4/3] h-60 max-w-[70vw] rounded-lg border-[0.5px] border-hair bg-soft motion-safe:animate-pulse" />
  return <>
    {thumb.data && broken !== path ? <Thumb src={thumb.data} name={name} onOpen={show} onError={() => setBroken(path)} /> :
      <FileChip className="[li>&]:my-1.5" name={name} image={mediaType.startsWith('image/')} detail={size === undefined ? undefined : sizeOf(size)} busy={download.isPending} press={opensInPane(path) ? 'Open' : 'Download'} onOpen={show} />}
    <Feedback error={download.error} message="Couldn’t download the file. Open it again to retry." />
  </>
}

function Thumb({ src, name, onOpen, onError }: { src: string; name: string; onOpen: () => void; onError: () => void }) {
  return <Press aria-label={`Open ${name}`} onClick={onOpen} className="thumb block h-60 w-fit max-w-full cursor-pointer overflow-hidden rounded-lg border-[0.5px] border-hair bg-transparent p-0"><img src={src} alt={name} onError={onError} className="!m-0 block h-full w-auto max-w-[min(420px,70vw)] !rounded-none object-cover" /></Press>
}

// Words that are still fading in each have a span of their own.
const wordsIn = (node: ReactNode): string => Children.toArray(node).map((each) => isValidElement<{ children?: ReactNode }>(each) ? wordsIn(each.props.children) : each).join('')

export function FileCode({ children, className }: { children?: ReactNode; className?: string }) {
  const shows = useContext(ShownFiles)
  const path = homeFile(wordsIn(children))
  if (path && shows(path)) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  return <code className={className}>{children}</code>
}

function MediaPlayer({ mediaType, ...props }: { src: string; mediaType: string; name: string; onOpen: () => void; onError: () => void }) {
  return mediaType.startsWith('video/') ? <VideoThumb key={props.src} {...props} /> : <AudioPlayer {...props} />
}

export function OutMedia({ href, mediaType, children }: { href: string; mediaType: string; children?: ReactNode }) {
  const [broken, setBroken] = useState<string>()
  if (broken === href) return <OutLink href={href}>{children}</OutLink>
  return <MediaPlayer src={href} mediaType={mediaType} name={nameOf(href.split(/[?#]/)[0]!)} onOpen={() => window.open(href, '_blank', 'noopener')} onError={() => setBroken(href)} />
}

export function ChatImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const shows = useContext(ShownFiles)
  const path = typeof src === 'string' ? linkedFile(src) : undefined
  if (path && !shows(path)) return <code>{path}</code>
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
    const outer = box.current
    const scroller = outer?.lastElementChild
    const table = scroller?.querySelector('table')
    if (!outer || !(scroller instanceof HTMLElement) || !table) return
    const [head, ...body] = table.rows
    const whole = [...head?.cells ?? []].map((_, index) => wholeColumn(body.map((row) => row.cells[index]?.textContent.trim() ?? '')))
    const long = whole.map((_, index) => [...table.rows].some((row) => row.cells[index]?.textContent.split(/\s+/).some((word) => word.length > SHORT)))
    for (const row of table.rows) for (const cell of row.cells) if (whole[cell.cellIndex] && staysWhole(cell.textContent.trim())) cell.style.whiteSpace = 'nowrap'
    const measure = () => {
      const heads = [...table.rows[0]?.cells ?? []]
      table.style.tableLayout = ''
      heads.forEach((cell) => { cell.style.width = '' })
      const wide = table.offsetWidth > scroller.clientWidth
      outer.toggleAttribute('data-wide', wide)
      if (!wide) return
      const pads = heads.map((cell) => parseFloat(getComputedStyle(cell).paddingLeft) + parseFloat(getComputedStyle(cell).paddingRight))
      const inner = () => heads.map((cell, index) => Math.ceil(cell.getBoundingClientRect().width) - pads[index]!)
      const wanted = inner()
      table.style.width = 'min-content'
      const words = inner().map((width, index) => long[index] ? 0 : width)
      table.style.width = 'max-content'
      const natural = inner()
      table.style.width = ''
      const widths = fitColumns({ widths: wanted, natural, whole, words, room: pads.reduce((room, pad) => room - pad, scroller.clientWidth) })
      heads.forEach((cell, index) => { cell.style.width = `${widths[index]! + pads[index]!}px` })
      table.style.tableLayout = 'fixed'
    }
    const fit = () => {
      outer.style.minHeight = `${outer.offsetHeight}px`
      measure()
      outer.style.minHeight = ''
    }
    const observer = new ResizeObserver(fit)
    observer.observe(scroller)
    return () => observer.disconnect()
  })
  const { keepTable } = useContext(ChatParts)
  const shows = useContext(ShownFiles)
  const open = () => {
    const id = tableId(children)
    keepTable?.({ botId, threadId, id, shows, table: children })
    navigate(artifactPath({ botId, threadId, artifactId: `${TABLE_PREFIX}${id}` }))
  }
  return <div ref={box} className="chat-table group/table">
    <div className="mb-0.5 hidden justify-end group-data-wide/table:flex"><Button variant="quiet" title="Open table" onClick={open}><I icon={ArrowExpand01Icon} size={12} />Expand</Button></div>
    <WideTable>{children}</WideTable>
  </div>
}
