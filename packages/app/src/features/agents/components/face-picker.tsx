import { useEffect, useState, type ReactNode } from 'react'
import { DiceFaces03Icon } from '@hugeicons/core-free-icons'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { I } from '@/components/kit'
import { Face, lookOf, photoOf } from '@/components/agent-face'
import { lookFor, PICKABLE_HEADS } from '@/lib/face'
import { COLORS, HEADS } from '@openhut/common/brand/avatars.js'
import { Creature } from '@/components/creature'
import { cn } from '@/lib/utils'

const tileClass = (on: boolean) => cn('grid size-10 place-items-center rounded-lg phone:size-11', on ? 'bg-card shadow-[inset_0_0_0_1.5px_var(--ink)]' : 'bg-sidebar hover:bg-picked')

const shown = (face: string) => ({ id: '', instructions: '', face })

export function FacePicker({ initial, compact = false, children, onFaceChange }: { onFaceChange?: (face: string) => void; initial: string | null; compact?: boolean; children?: (head: string) => ReactNode }) {
  const [look, setLook] = useState(() => initial ? lookOf(shown(initial)) : lookFor('new', HEADS[1 + Math.floor(Math.random() * (HEADS.length - 1))].id))
  const [pictureUrl, setPicture] = useState(photoOf(initial))
  const [photo, setUsePhoto] = useState(!!pictureUrl)
  const phone = useMedia(PHONE)
  const [original, setOriginal] = useState<typeof look>()
  const cancel = () => {
    if (original) setLook(original)
    setOriginal(undefined)
  }
  const [spin, setSpin] = useState(0)
  const face = photo && pictureUrl ? pictureUrl : JSON.stringify(look)
  useEffect(() => onFaceChange?.(face), [face, onFaceChange])
  const choose = (id: string, color?: string) => {
    setLook(lookFor(look.seed, id, color))
    setUsePhoto(false)
    setSpin((n) => n + 1)
  }
  const shuffle = () => {
    const choices = PICKABLE_HEADS.filter((head) => head.id !== look.head)
    choose(choices[Math.floor(Math.random() * choices.length)].id)
  }
  const removePhoto = () => { setPicture(null); setUsePhoto(false) }
  const tiles = <div className="grid w-[min(270px,100%)] gap-3 phone:w-[min(284px,100%)] phone:gap-1">
    <div className="grid grid-cols-6 gap-1.5 phone:gap-1" role="group" aria-label="Creature">
      {PICKABLE_HEADS.map(({ id, name }) => {
        const on = !photo && look.head === id
        return <Button key={id} type="button" variant="bare" aria-pressed={on} aria-label={name} title={name} className={tileClass(on)} onClick={() => choose(id)}>
          <Creature look={on ? look : lookFor(id, id)} size={32} />
        </Button>
      })}
    </div>
    <div className="grid grid-cols-6 place-items-center gap-1.5 phone:gap-1" role="group" aria-label="Color">
      {COLORS.map(({ name, value }) => <Button variant="bare" key={name} type="button" aria-pressed={!photo && look.color === value} title={name} aria-label={name}
        className="group grid size-[22px] place-items-center rounded-full phone:size-11" onClick={() => choose(look.head, value)}>
        <span className="size-[17px] rounded-full group-aria-pressed:ring-2 group-aria-pressed:ring-ink group-aria-pressed:ring-offset-2 group-aria-pressed:ring-offset-card" style={{ background: value }} />
      </Button>)}
    </div>
  </div>
  const picture = pictureUrl && !photo && <Button type="button" variant="secondary" size="sm" onClick={() => setUsePhoto(true)}>Use picture</Button>
  const stage = (size: number) => <span key={spin} className={cn('block', spin > 0 && 'animate-hop')}><Face agent={shown(face)} size={size} label="Agent face" /></span>
  if (compact) return <>
    <span className="relative">
      <Input type="hidden" name="face" value={face} />
      {phone ? <>
        <Button type="button" variant="bare" aria-label="Change face" className="grid size-20 place-items-center rounded-xl bg-sidebar shadow-[inset_0_0_0_1px_var(--hair)]" onClick={() => setOriginal(look)}>{stage(64)}</Button>
        {original && <Dialog size="full" nested label="Change face" onClose={cancel} className="flex-col">
          <PhoneHeader title="Change face" label="Change face" onClose={cancel} action={<Button type="button" variant="ghost" className="px-2 text-action" onClick={() => setOriginal(undefined)}>Done</Button>} />
          <div className="flex min-h-0 flex-col items-center gap-6 overflow-y-auto px-4 pb-4">{stage(84)}{tiles}</div>
        </Dialog>}
      </> : <Popover>
        <PopoverTrigger render={<Button type="button" variant="bare" aria-label="Change face" title="Change face" className="grid size-20 place-items-center rounded-xl shadow-[inset_0_0_0_1px_var(--hair)]" style={{ background: 'var(--sidebar)' }} />}>{stage(64)}</PopoverTrigger>
        <PopoverContent align="center" className="w-[296px] items-center gap-3 p-3">
          {tiles}
          {pictureUrl && <span className="flex gap-2">{picture}{photo && <Button type="button" variant="secondary" size="sm" className="rounded-full px-3" onClick={removePhoto}>Remove picture</Button>}</span>}
        </PopoverContent>
      </Popover>}
      <Button type="button" variant="secondary" size="icon-sm" aria-label="Shuffle" title="Shuffle" className="absolute -right-2 -bottom-2 rounded-full bg-card shadow-menu" onClick={shuffle}><I icon={DiceFaces03Icon} size={14} /></Button>
    </span>
    {children?.(look.head)}
  </>
  return <>
    <Input type="hidden" name="face" value={face} />
    <span className="relative">
      <span className="grid size-[104px] place-items-center rounded-xl shadow-[inset_0_0_0_1px_var(--hair)]" style={{ background: 'var(--sidebar)' }}>{stage(84)}</span>
      <Tooltip label="Shuffle"><Button type="button" variant="secondary" size="icon-sm" aria-label="Shuffle" className="absolute -right-2 -bottom-2 rounded-full bg-card shadow-menu" onClick={shuffle}><I icon={DiceFaces03Icon} size={14} /></Button></Tooltip>
    </span>
    {tiles}
    {pictureUrl && <span className="flex justify-center gap-2">
      {photo && <Button type="button" variant="secondary" size="sm" className="rounded-full px-3" onClick={removePhoto}>Remove picture</Button>}
      {picture}
    </span>}
  </>
}
