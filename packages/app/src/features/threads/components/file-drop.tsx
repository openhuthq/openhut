import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Cancel01Icon, Csv02Icon, Doc02Icon, File01Icon, Image01Icon, MusicNote01Icon, Pdf02Icon, Ppt01Icon, SourceCodeIcon, Video01Icon, Xls02Icon, Zip02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ChatFile } from '@openhut/common/threads/thread.ts'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { I } from '@/components/kit'
import { deleteUpload, uploadFile } from '@/features/threads/api/threads'
import { attachmentBatch, RASTER } from '@/features/threads/files'
import { cn } from '@/lib/utils'

const UPLOAD_MS = 15 * 60_000

type Attachment = { key: string; name: string; image: boolean; thumb?: string; file?: ChatFile; failure?: { source: File; timedOut: boolean } }

export function useAttachments({ botId, threadId }: { botId: string; threadId: string }) {
  const [items, setItems] = useState<Attachment[]>([])
  const [problem, setProblem] = useState('')
  const taken = useRef(new Set<string>())
  const current = useRef(items)
  current.current = items
  const forget = (path: string) => void deleteUpload({ botId, threadId, path }).catch(() => undefined)
  const drop = (key: string) => {
    taken.current.delete(key)
    const item = current.current.find((each) => each.key === key)
    if (item?.thumb) URL.revokeObjectURL(item.thumb)
    setItems((list) => list.filter((each) => each.key !== key))
    return item
  }
  const upload = (key: string, file: File) => {
    void uploadFile({ botId, threadId, file, signal: AbortSignal.timeout(UPLOAD_MS) }).then(
      (saved) => {
        if (!taken.current.has(key)) return current.current.some((each) => each.file?.path === saved.path) ? undefined : forget(saved.path)
        setItems((list) => list.map((each) => each.key === key ? { ...each, file: saved } : each))
      },
      (error: unknown) => {
        if (!taken.current.has(key)) return
        const failure = { source: file, timedOut: error instanceof Error && error.name === 'TimeoutError' }
        setItems((list) => list.map((each) => each.key === key ? { ...each, failure } : each))
      },
    )
  }
  const retry = (key: string) => {
    const source = current.current.find((item) => item.key === key)?.failure?.source
    if (!source) return
    setItems((list) => list.map((each) => each.key === key ? { ...each, failure: undefined } : each))
    upload(key, source)
  }
  const add = (files: File[]) => {
    const batch = attachmentBatch({ files, taken: taken.current.size })
    setProblem(batch.problem)
    for (const file of batch.accepted) {
      const key = crypto.randomUUID()
      const raster = RASTER.includes(file.type)
      taken.current.add(key)
      setItems((list) => [...list, { key, name: file.name, image: file.type.startsWith('image/'), thumb: raster ? URL.createObjectURL(file) : undefined }])
      upload(key, file)
    }
  }
  const remove = (key: string) => {
    const item = drop(key)
    if (item?.file && !current.current.some((each) => each.key !== key && each.file?.path === item.file?.path)) forget(item.file.path)
  }
  const clear = () => {
    for (const item of current.current) if (item.thumb) URL.revokeObjectURL(item.thumb)
    taken.current.clear()
    current.current = []
    setProblem('')
    setItems([])
  }
  useEffect(() => () => {
    taken.current.clear()
    for (const item of current.current) {
      if (item.file) forget(item.file.path)
      if (item.thumb) URL.revokeObjectURL(item.thumb)
    }
  }, [])
  const failed = items.filter((item) => item.failure)
  return { items, add, problem, failed, retry, uploading: items.some((each) => !each.file), remove, clear }
}

export type Attachments = ReturnType<typeof useAttachments>

const KINDS: Record<string, string> = { md: 'Markdown', markdown: 'Markdown', txt: 'Text', pdf: 'PDF', png: 'PNG', jpg: 'JPG', jpeg: 'JPG', gif: 'GIF', webp: 'WebP', svg: 'SVG', csv: 'CSV', json: 'JSON', html: 'HTML', ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', py: 'Python', zip: 'Zip', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint' }

export function kindOf(name: string): string {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return KINDS[ext] ?? (ext ? ext.toUpperCase() : 'File')
}

type FileType = { icon: IconSvgElement; tone: string }

const TYPES: Record<string, FileType> = {
  pdf: { icon: Pdf02Icon, tone: 'text-[oklch(62%_.2_25)] bg-[color-mix(in_oklab,oklch(62%_.2_25)_18%,var(--canvas))]' },
  doc: { icon: Doc02Icon, tone: 'text-[oklch(62%_.17_255)] bg-[color-mix(in_oklab,oklch(62%_.17_255)_18%,var(--canvas))]' },
  sheet: { icon: Xls02Icon, tone: 'text-[oklch(62%_.16_150)] bg-[color-mix(in_oklab,oklch(62%_.16_150)_18%,var(--canvas))]' },
  csv: { icon: Csv02Icon, tone: 'text-[oklch(62%_.16_150)] bg-[color-mix(in_oklab,oklch(62%_.16_150)_18%,var(--canvas))]' },
  slides: { icon: Ppt01Icon, tone: 'text-[oklch(68%_.17_50)] bg-[color-mix(in_oklab,oklch(68%_.17_50)_18%,var(--canvas))]' },
  archive: { icon: Zip02Icon, tone: 'text-[oklch(72%_.15_80)] bg-[color-mix(in_oklab,oklch(72%_.15_80)_18%,var(--canvas))]' },
  code: { icon: SourceCodeIcon, tone: 'text-[oklch(62%_.18_295)] bg-[color-mix(in_oklab,oklch(62%_.18_295)_18%,var(--canvas))]' },
  image: { icon: Image01Icon, tone: 'text-[oklch(65%_.19_350)] bg-[color-mix(in_oklab,oklch(65%_.19_350)_18%,var(--canvas))]' },
  audio: { icon: MusicNote01Icon, tone: 'text-[oklch(65%_.13_200)] bg-[color-mix(in_oklab,oklch(65%_.13_200)_18%,var(--canvas))]' },
  video: { icon: Video01Icon, tone: 'text-[oklch(60%_.19_320)] bg-[color-mix(in_oklab,oklch(60%_.19_320)_18%,var(--canvas))]' },
  other: { icon: File01Icon, tone: 'text-mute bg-soft' },
}

const TYPE_OF: Record<string, string> = Object.fromEntries(Object.entries({
  pdf: ['pdf'],
  doc: ['doc', 'docx', 'txt', 'md', 'markdown', 'rtf', 'odt', 'pages'],
  sheet: ['xls', 'xlsx', 'ods', 'numbers'],
  csv: ['csv', 'tsv'],
  slides: ['ppt', 'pptx', 'key', 'odp'],
  archive: ['zip', 'tar', 'gz', 'tgz', 'rar', '7z', 'bz2', 'xz'],
  code: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'sh', 'json', 'yaml', 'yml', 'toml', 'html', 'css', 'sql', 'xml'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'avif', 'bmp', 'ico'],
  audio: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi'],
}).flatMap(([type, exts]) => exts.map((ext) => [ext, type])))

function typeOf(name: string): FileType {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return TYPES[TYPE_OF[ext] ?? 'other']!
}

// As Grok Bot shows attachments: a wide card with a bordered icon tile, the name and its size.
export function FileChip({ name, image, detail, busy, onOpen, onRemove, className }: { name: string; image: boolean; detail?: string; busy?: boolean; onOpen?: () => void; onRemove?: () => void; className?: string }) {
  const type = image && typeOf(name) === TYPES.other ? TYPES.image! : typeOf(name)
  const body = <>
    <span className={cn('grid size-7 shrink-0 place-items-center rounded-md', type.tone)}>{busy ? <Spinner className="size-3.5" /> : <I icon={type.icon} size={16} />}</span>
    <span className="flex min-w-0 flex-col gap-0.5 text-left leading-tight"><span className="truncate text-sm text-ink">{name}</span><span className="truncate text-xs text-mute">{detail ?? kindOf(name)}</span></span>
  </>
  const card = cn('flex h-12 w-[280px] max-w-full items-center gap-2.5 rounded-xl border-[0.5px] border-hair bg-card px-3 font-sans font-normal', className)
  if (onOpen) return <Button type="button" variant="bare" className={cn(card, 'cursor-pointer justify-start hover:bg-hover')} title={`Open ${name}`} onClick={onOpen}>{body}</Button>
  return <span className={cn(card, 'group relative', onRemove && 'pr-8 phone:pr-12')} title={name}>{body}{onRemove && <Remove name={name} onRemove={onRemove} />}</span>
}

export function FileTile({ name, thumb, busy, onRemove }: { name: string; thumb: string; busy?: boolean; onRemove?: () => void }) {
  return <span className="group relative size-12 shrink-0 overflow-hidden rounded-xl border-[0.5px] border-hair bg-soft" title={name}>
    <img src={thumb} alt={name} className="size-full object-cover" />
    {busy && <span className="absolute inset-0 grid place-items-center bg-black/25 text-white"><Spinner className="size-[18px]" /></span>}
    {onRemove && <Remove name={name} onRemove={onRemove} />}
  </span>
}

function Remove({ name, onRemove }: { name: string; onRemove: () => void }) {
  return <Button type="button" variant="bare" className="absolute top-1.5 right-1.5 grid size-5 cursor-pointer place-items-center phone:top-0.5 phone:right-0.5 phone:size-11 focus-visible:brightness-75" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><span className="grid size-5 place-items-center rounded-full bg-black/60 text-white"><I icon={Cancel01Icon} size={10} /></span></Button>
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
