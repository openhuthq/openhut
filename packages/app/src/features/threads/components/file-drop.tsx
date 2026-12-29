import { useState, useSyncExternalStore, type DragEvent } from 'react'
import { Cancel01Icon, Csv02Icon, Doc02Icon, File01Icon, Image01Icon, MusicNote01Icon, Pdf02Icon, Ppt01Icon, SourceCodeIcon, Video01Icon, Xls02Icon, Zip02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ChatFile } from '@openhut/common/threads/thread.ts'
import { Press } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { I } from '@/components/ui/icon'
import { deleteUpload, uploadFile } from '@/features/threads/api/threads'
import { filesOf, keepFiles } from '@/lib/drafts'
import { attachmentBatch, filesIn, RASTER } from '@/features/threads/files'
import { cn } from '@/lib/utils'

const UPLOAD_MS = 15 * 60_000

type Attachment = { key: string; name: string; image: boolean; thumb?: string; file?: ChatFile; failure?: { source: File; reason: string } }
type Added = { files: File[]; folders?: string[] }

const lists = new Map<string, Attachment[]>()
const watchers = new Set<() => void>()
const watch = (tell: () => void) => {
  watchers.add(tell)
  return () => { watchers.delete(tell) }
}

const attached = (file: ChatFile): Attachment => ({ key: file.path, name: file.name, image: file.mediaType.startsWith('image/'), file })

function listOf(threadId: string): Attachment[] {
  const known = lists.get(threadId) ?? filesOf(threadId).map(attached)
  lists.set(threadId, known)
  return known
}

export function useAttachments({ botId, threadId }: { botId: string; threadId: string }) {
  const listed = () => listOf(threadId)
  const items = useSyncExternalStore(watch, listed)
  const [problem, setProblem] = useState('')
  const put = (next: Attachment[]) => {
    lists.set(threadId, next)
    keepFiles({ threadId, files: next.flatMap(({ file }) => file ?? []) })
    for (const tell of watchers) tell()
  }
  const change = (key: string, patch: Partial<Attachment>) => put(listed().map((each) => each.key === key ? { ...each, ...patch } : each))
  const forget = (path: string) => void deleteUpload({ botId, threadId, path }).catch(() => undefined)
  const upload = (key: string, file: File) => {
    const waiting = () => listed().some((each) => each.key === key)
    void uploadFile({ botId, threadId, file, signal: AbortSignal.timeout(UPLOAD_MS) }).then(
      (saved) => {
        if (waiting()) return change(key, { file: saved })
        if (!listed().some((each) => each.file?.path === saved.path)) forget(saved.path)
      },
      (error: unknown) => {
        const timedOut = error instanceof Error && error.name === 'TimeoutError'
        if (waiting()) change(key, { failure: { source: file, reason: timedOut || !(error instanceof Error) ? 'The upload took too long.' : error.message } })
      },
    )
  }
  const retry = (key: string) => {
    const source = listed().find((item) => item.key === key)?.failure?.source
    if (!source) return
    change(key, { failure: undefined })
    upload(key, source)
  }
  const add = ({ files, folders }: Added) => {
    const batch = attachmentBatch({ files, folders, taken: listed().length })
    setProblem(batch.problem)
    for (const file of batch.accepted) {
      const key = crypto.randomUUID()
      const raster = RASTER.includes(file.type)
      put([...listed(), { key, name: file.name, image: file.type.startsWith('image/'), thumb: raster ? URL.createObjectURL(file) : undefined }])
      upload(key, file)
    }
  }
  const remove = (key: string) => {
    const item = listed().find((each) => each.key === key)
    if (item?.thumb) URL.revokeObjectURL(item.thumb)
    setProblem('')
    put(listed().filter((each) => each.key !== key))
    if (item?.file && !listed().some((each) => each.file?.path === item.file?.path)) forget(item.file.path)
  }
  const restore = (files: ChatFile[]) => put([...listed(), ...files.map(attached)])
  const clear = () => {
    for (const item of listed()) if (item.thumb) URL.revokeObjectURL(item.thumb)
    setProblem('')
    put([])
  }
  const failed = items.filter((item) => item.failure)
  return { items, add, problem, failed, retry, uploading: items.some((each) => !each.file), remove, restore, clear }
}

export type Attachments = ReturnType<typeof useAttachments>

const KINDS: Record<string, string> = { md: 'Markdown', markdown: 'Markdown', txt: 'Text', pdf: 'PDF', png: 'PNG', jpg: 'JPG', jpeg: 'JPG', gif: 'GIF', webp: 'WebP', svg: 'SVG', csv: 'CSV', json: 'JSON', html: 'HTML', ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', py: 'Python', zip: 'Zip', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint' }

function kindOf(name: string): string {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return KINDS[ext] ?? (ext ? ext.toUpperCase() : 'File')
}

type FileType = { icon: IconSvgElement; tone: string }

const TYPES: Record<string, FileType> = {
  pdf: { icon: Pdf02Icon, tone: 'text-[oklch(62%_.2_25)]' },
  doc: { icon: Doc02Icon, tone: 'text-[oklch(62%_.17_255)]' },
  sheet: { icon: Xls02Icon, tone: 'text-[oklch(62%_.16_150)]' },
  csv: { icon: Csv02Icon, tone: 'text-[oklch(62%_.16_150)]' },
  slides: { icon: Ppt01Icon, tone: 'text-[oklch(68%_.17_50)]' },
  archive: { icon: Zip02Icon, tone: 'text-[oklch(72%_.15_80)]' },
  code: { icon: SourceCodeIcon, tone: 'text-[oklch(62%_.18_295)]' },
  image: { icon: Image01Icon, tone: 'text-[oklch(65%_.19_350)]' },
  audio: { icon: MusicNote01Icon, tone: 'text-[oklch(65%_.13_200)]' },
  video: { icon: Video01Icon, tone: 'text-[oklch(60%_.19_320)]' },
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
export function FileChip({ name, image, detail, busy, press = 'Open', onOpen, onRemove, className }: { name: string; image: boolean; detail?: string; busy?: boolean; press?: 'Open' | 'Download'; onOpen?: () => void; onRemove?: () => void; className?: string }) {
  const type = image && typeOf(name) === TYPES.other ? TYPES.image! : typeOf(name)
  const body = <>
    <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg bg-soft', type.tone)}>{busy ? <Spinner className="size-3.5" /> : <I icon={type.icon} size={18} />}</span>
    <span className="flex min-w-0 flex-col gap-0.5 text-left leading-tight"><span className="truncate text-sm text-ink">{name}</span><span className="truncate text-xs text-mute">{detail ?? kindOf(name)}</span></span>
  </>
  const card = cn('flex h-14 w-[280px] max-w-full items-center gap-3 rounded-xl border border-hair bg-card px-3 font-sans font-normal', className)
  if (onOpen) return <Press className={cn(card, 'cursor-pointer justify-start hover:bg-hover focus-visible:no-underline')} title={`${press} ${name}`} aria-busy={busy} onClick={onOpen}>{body}</Press>
  return <span className={cn(card, 'group relative', onRemove && 'pr-8 phone:pr-12')} title={name}>{body}{onRemove && <Remove name={name} onRemove={onRemove} />}</span>
}

export function FileTile({ name, thumb, detail, busy, onRemove }: { name: string; thumb: string; detail?: string; busy?: boolean; onRemove?: () => void }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <FileChip name={name} image detail={detail} busy={busy} className="w-[220px] shrink-0" onRemove={onRemove} />
  return <span className="group relative mt-2 mr-2 size-14 shrink-0" title={name}>
    <img src={thumb} alt={name} onError={() => setBroken(true)} className="size-full rounded-lg border border-hair bg-soft object-cover" />
    {busy && <span className="absolute inset-0 grid place-items-center rounded-lg bg-black/25 text-white"><Spinner className="size-[18px]" /></span>}
    {onRemove && <span className="absolute -top-3.5 -right-3.5 size-8 phone:-top-5 phone:-right-5 phone:size-12"><Remove name={name} onRemove={onRemove} /></span>}
  </span>
}

function Remove({ name, onRemove }: { name: string; onRemove: () => void }) {
  return <Press className="absolute top-1.5 right-1.5 grid size-5 cursor-pointer place-items-center phone:top-0.5 phone:right-0.5 phone:size-11 focus-visible:brightness-75" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><span className="grid size-5 place-items-center rounded-full bg-ink text-card"><I icon={Cancel01Icon} size={10} /></span></Press>
}

export function fileDrop(onFiles?: (added: Added) => void) {
  const hasFiles = ({ dataTransfer }: DragEvent) => dataTransfer.types.includes('Files')
  const show = ({ currentTarget }: DragEvent<HTMLElement>, on: boolean) => currentTarget.toggleAttribute('data-dropping', on)
  return {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      if (onFiles) show(event, true)
      else event.dataTransfer.dropEffect = 'none'
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) show(event, false)
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      show(event, false)
      if (!hasFiles(event)) return
      event.preventDefault()
      onFiles?.(filesIn(event.dataTransfer))
    },
  }
}
