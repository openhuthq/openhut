import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Cancel01Icon, File01Icon, Image01Icon } from '@hugeicons/core-free-icons'
import { MAX_FILE_BYTES, MAX_FILES, type ChatFile } from '@openhut/common/threads/thread.ts'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { I } from '@/components/kit'
import { deleteUpload, uploadFile } from '@/features/threads/api/threads'
import { RASTER } from '@/features/threads/files'
import { toastError, toastFailed } from '@/lib/toast'
import { cn } from '@/lib/utils'

type Attachment = { key: string; name: string; image: boolean; thumb?: string; file?: ChatFile }

export function useAttachments({ agentId, threadId }: { agentId: string; threadId: string }) {
  const [items, setItems] = useState<Attachment[]>([])
  const taken = useRef(new Set<string>())
  const current = useRef(items)
  current.current = items
  const forget = (path: string) => void deleteUpload({ agentId, threadId, path }).catch(() => undefined)
  const drop = (key: string) => {
    taken.current.delete(key)
    const item = current.current.find((each) => each.key === key)
    if (item?.thumb) URL.revokeObjectURL(item.thumb)
    setItems((list) => list.filter((each) => each.key !== key))
    return item
  }
  const add = (files: File[]) => {
    for (const file of files) {
      if (taken.current.size >= MAX_FILES) return toastFailed('Too many files', `Attach up to ${MAX_FILES} per message.`)
      if (file.size > MAX_FILE_BYTES) {
        toastFailed(`${file.name} is too big`, `Attach files up to ${MAX_FILE_BYTES >> 20} MB.`)
        continue
      }
      const key = crypto.randomUUID()
      const raster = RASTER.includes(file.type)
      taken.current.add(key)
      setItems((list) => [...list, { key, name: file.name, image: file.type.startsWith('image/'), thumb: raster ? URL.createObjectURL(file) : undefined }])
      uploadFile({ agentId, threadId, file }).then(
        (saved) => {
          if (!taken.current.has(key)) return forget(saved.path)
          setItems((list) => list.map((each) => each.key === key ? { ...each, file: saved } : each))
        },
        (error: Error) => {
          drop(key)
          toastError(error)
        },
      )
    }
  }
  const remove = (key: string) => {
    const item = drop(key)
    if (item?.file) forget(item.file.path)
  }
  const clear = () => {
    for (const item of current.current) if (item.thumb) URL.revokeObjectURL(item.thumb)
    taken.current.clear()
    current.current = []
    setItems([])
  }
  useEffect(() => () => {
    taken.current.clear()
    for (const item of current.current) if (item.file) forget(item.file.path)
  }, [])
  return { items, add, uploading: items.some((each) => !each.file), remove, clear }
}

export type Attachments = ReturnType<typeof useAttachments>

const KINDS: Record<string, string> = { md: 'Markdown', markdown: 'Markdown', txt: 'Text', pdf: 'PDF', png: 'PNG', jpg: 'JPG', jpeg: 'JPG', gif: 'GIF', webp: 'WebP', svg: 'SVG', csv: 'CSV', json: 'JSON', html: 'HTML', ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', py: 'Python', zip: 'Zip', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint' }

export function kindOf(name: string): string {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return KINDS[ext] ?? (ext ? ext.toUpperCase() : 'File')
}

// As ChatGPT shows attachments: a wide card with the name and kind once sent, a square tile in the composer.
export function FileChip({ name, image, onOpen }: { name: string; image: boolean; onOpen?: () => void }) {
  const body = <>
    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-soft text-sky-500"><I icon={image ? Image01Icon : File01Icon} size={18} /></span>
    <span className="flex min-w-0 flex-col text-left leading-snug"><span className="truncate text-sm font-semibold text-ink">{name}</span><span className="truncate text-[13px] text-mute">{kindOf(name)}</span></span>
  </>
  const card = 'inline-flex h-auto w-[320px] max-w-full items-center gap-3 rounded-2xl border-[0.5px] border-hair bg-card p-3 align-middle font-sans font-normal'
  if (onOpen) return <Button type="button" variant="bare" className={cn(card, 'cursor-pointer hover:bg-hover')} title={`Open ${name}`} onClick={onOpen}>{body}</Button>
  return <span className={card} title={name}>{body}</span>
}

export function FileTile({ name, image, thumb, busy, onRemove }: { name: string; image: boolean; thumb?: string; busy?: boolean; onRemove?: () => void }) {
  return <span className="group relative grid size-[120px] shrink-0 overflow-hidden rounded-2xl border-[0.5px] border-hair bg-soft" title={name}>
    {thumb && <img src={thumb} alt={name} className={cn('size-full object-cover', busy && 'opacity-60')} />}
    {!thumb && <>
      <span className="grid place-items-center pt-4 text-mute">{busy ? <Spinner className="size-4" /> : <I icon={image ? Image01Icon : File01Icon} size={20} />}</span>
      <span className="flex min-w-0 items-center gap-1 self-end px-2.5 pb-2.5 text-xs text-ink"><I icon={image ? Image01Icon : File01Icon} size={12} className="shrink-0 text-sky-500" /><span className="truncate">{name}</span></span>
    </>}
    {onRemove && <Button type="button" variant="bare" className="absolute top-1.5 right-1.5 grid size-6 cursor-pointer place-items-center rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><I icon={Cancel01Icon} size={12} /></Button>}
  </span>
}

export function fileDrop(onFiles?: (files: File[]) => void) {
  return {
    onDragOver: (event: DragEvent) => {
      if (onFiles && event.dataTransfer.types.includes('Files')) event.preventDefault()
    },
    onDrop: (event: DragEvent) => {
      if (!onFiles || !event.dataTransfer.files.length) return
      event.preventDefault()
      onFiles(Array.from(event.dataTransfer.files))
    },
  }
}
