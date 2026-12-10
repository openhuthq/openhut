import { useRef, useState, type ReactNode } from 'react'
import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon, PlusSignIcon, GridViewIcon, Link01Icon, PencilEdit02Icon, UserGroupIcon, UserIcon } from '@hugeicons/core-free-icons'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CopyButton } from '@/components/copy-button'
import { copyText } from '@/lib/clipboard'
import { Face, lookOf } from '@/components/agent-face'
import { SWATCHES } from '@/lib/face'
import { PersonFace } from '@/components/custom/person-face'
import { useMe, usePeople } from '@/lib/queries/people'
import { Glyph } from '@/components/glyph'
import { isBrand } from '@/components/brand-icons'
import { CONNECTION_TITLES } from '@openhut/common/connections/connection.ts'
import { personName } from '@/lib/format'
import { I, Row, Rows } from '@/components/kit'
import { BackButton, SheetTitle, useEdgeBack } from '@/components/push-list'
import { PHONE, useMedia } from '@/lib/media'
import { open } from '@/lib/router'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { CATEGORIES, fromTeam, inCategory, TEMPLATES, type Category, type Template } from '@/features/templates/catalog'
import { useCreateFromTemplate, useRemoveTemplate, useTeamTemplates } from '@/features/templates/api'

const BLANK = { title: 'Blank agent', note: 'Name it and tell it its job.' }

const shown = (template: Template) => ({ id: template.id, instructions: '', face: template.face })

export function TemplatesDialog({ opened, onClose, onScratch }: { opened: string; onClose: () => void; onScratch: () => void }) {
  const team = (useTeamTemplates().data ?? []).map(fromTeam)
  const detail = [...TEMPLATES, ...team].find((template) => template.id === opened.split(':')[1])
  const [category, setCategory] = useState<Category>('All')
  const body = useRef<HTMLDivElement>(null)
  const show = (id?: string) => { open(id ? `templates:${id}` : 'templates'); body.current?.scrollTo({ top: 0 }) }
  return <Dialog size="full" label="Templates" onClose={onClose} onEscape={detail ? () => show() : undefined} className="h-fit max-h-[calc(100vh-64px)] w-[min(920px,calc(100vw-32px))] flex-col pb-5 phone:bg-sidebar phone:pb-0">
    <Button variant="ghost" type="button" size="icon-sm" aria-label="Close" title="Close (Esc)" className="absolute top-3.5 right-4 z-10 rounded-full text-mute phone:hidden" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
    <Header detail={detail} onBack={() => show()} onClose={onClose} />
    {detail ? <Detail key={detail.id} template={detail} body={body} onBack={() => show()} /> : <Library templates={[...TEMPLATES, ...team]} category={category} onCategory={setCategory} body={body} onOpen={show} onScratch={onScratch} />}
  </Dialog>
}

function Header({ detail, onBack, onClose }: { detail?: Template; onBack: () => void; onClose: () => void }) {
  const phone = useMedia(PHONE)
  if (phone) return <header className="shrink-0">
    <div className="flex h-12 items-center px-2">
      {detail ? <BackButton label="Templates" onBack={onBack} className="ml-0" /> : <Button variant="ghost" type="button" size="icon" className="text-ink" aria-label="Close" title="Close" onClick={onClose}><I icon={Cancel01Icon} size={20} /></Button>}
      {detail && <Button variant="ghost" type="button" size="icon" className="ml-auto text-ink" aria-label="Close" title="Close" onClick={onClose}><I icon={Cancel01Icon} size={20} /></Button>}
    </div>
    <SheetTitle title={detail?.name ?? 'Templates'} done={false} />
    <DialogTitle className="sr-only">{detail?.name ?? 'Templates'}</DialogTitle>
  </header>
  return <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-hair px-4 pr-14">
    {detail
      ? <Button variant="ghost" type="button" data-back size="icon-sm" aria-label="Back to Templates" title="Back" onClick={onBack}><I icon={ArrowLeft01Icon} size={16} /></Button>
      : <span className="grid size-7 shrink-0 place-items-center text-mute"><I icon={GridViewIcon} size={16} /></span>}
    {detail
      ? <>
        <Button type="button" variant="bare" onClick={onBack} className="text-sm text-mute hover:text-ink">Templates</Button>
        <I icon={ArrowRight01Icon} size={13} className="shrink-0 text-mute-2" />
        <DialogTitle className="truncate text-sm font-medium">{detail.name}</DialogTitle>
      </>
      : <>
        <DialogTitle className="text-sm font-medium">Templates</DialogTitle>
      </>}
  </header>
}

function Library({ templates, category, onCategory, body, onOpen, onScratch }: { templates: Template[]; category: Category; onCategory: (category: Category) => void; body: React.RefObject<HTMLDivElement | null>; onOpen: (id: string) => void; onScratch: () => void }) {
  const picked = inCategory({ templates, category })
  const phone = useMedia(PHONE)
  const big = category === 'All' ? picked.filter((template) => template.featured) : []
  const rest = picked.filter((template) => !big.includes(template))
  return <>
    <div className="no-scrollbar shrink-0 overflow-x-auto px-8 pt-4 phone:px-4 phone:[mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)]">
      <ToggleGroup variant={phone ? 'pill' : undefined} className={phone ? 'w-max flex-nowrap pr-4' : undefined} value={category} onPick={(value) => { onCategory(value as Category); body.current?.scrollTo({ top: 0 }) }} aria-label="Category">
        {CATEGORIES.map((each) => <ToggleGroupItem key={each} value={each} className="phone:h-9 phone:shrink-0 phone:px-4 phone:text-base">{each}</ToggleGroupItem>)}
      </ToggleGroup>
    </div>
    <div ref={body} className="h-[572px] max-h-[calc(100vh-220px)] min-h-0 overflow-y-auto px-8 pt-5 pb-3 phone:h-auto phone:max-h-none phone:flex-1 phone:px-4">
      {phone && <Rows>
        {category === 'All' && <Row icon={<span className="-m-1.5 grid size-10 place-items-center rounded-full border border-dashed border-mid text-body"><I icon={PlusSignIcon} size={20} /></span>} title={BLANK.title} note={BLANK.note} onClick={onScratch} />}
        {picked.map((template) => <Row key={template.id} icon={<span className="-m-1.5 grid"><Face agent={shown(template)} size={40} /></span>} title={template.name} note={template.summary} onClick={() => onOpen(template.id)} />)}
      </Rows>}
      {!phone && big.length > 0 && <div className="mb-4"><Grid><Scratch onClick={onScratch} />{big.map((template) => <Card key={template.id} template={template} onOpen={onOpen} big />)}</Grid></div>}
      {!phone && <Grid>{rest.map((template) => <Card key={template.id} template={template} onOpen={onOpen} by={template.team?.sharedBy} />)}</Grid>}
    </div>
  </>
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-3 gap-3 phone:grid-cols-1">{children}</div>
}

function Card({ template, onOpen, big = false, by }: { template: Template; onOpen: (id: string) => void; big?: boolean; by?: string }) {
  return <Button type="button" variant="bare" aria-label={`About ${template.name}`} onClick={() => onOpen(template.id)}
    className="group flex min-w-0 flex-col items-stretch overflow-hidden rounded-xl border border-hair bg-card text-left transition-colors duration-150 hover:border-mute-2 focus-visible:border-mute-2">
    {big
      ? <span className="grid h-[132px] place-items-center" style={{ background: backdrop(template) }}><span className="transition-transform duration-200 ease-(--ease-spring) group-hover:scale-105"><Face agent={shown(template)} size={84} /></span></span>
      : <span className="px-4 pt-4"><Face agent={shown(template)} size={40} /></span>}
    <span className={cn('flex flex-col gap-1 px-4 pb-4', big ? 'pt-3.5' : 'pt-3')}>
      <span className="text-sm font-medium text-ink">{template.name}</span>
      <span className="line-clamp-2 min-h-[36px] text-[13px]/[18px] font-book text-mute">{template.summary}</span>
      {by && <SharedBy email={by} className="mt-1" />}
    </span>
  </Button>
}

function Scratch({ onClick }: { onClick: () => void }) {
  return <Button type="button" variant="bare" onClick={onClick}
    className="group flex min-w-0 flex-col items-stretch overflow-hidden rounded-xl border border-dashed border-mid bg-card text-left transition-colors duration-150 hover:border-mute-2 focus-visible:border-mute-2">
    <span className="grid h-[132px] place-items-center bg-tint"><span className="grid size-14 place-items-center rounded-full border border-mid text-body transition-transform duration-200 ease-(--ease-spring) group-hover:scale-105"><I icon={PlusSignIcon} size={22} /></span></span>
    <span className="flex flex-col gap-1 px-4 pt-3.5 pb-4">
      <span className="text-sm font-medium text-ink">{BLANK.title}</span>
      <span className="line-clamp-2 min-h-[36px] text-[13px]/[18px] font-book text-mute">{BLANK.note}</span>
    </span>
  </Button>
}

function backdrop(template: Template) {
  if (template.face?.startsWith('data:') || template.face?.startsWith('http')) return 'var(--tint)'
  return `color-mix(in oklch, ${SWATCHES[lookOf(shown(template)).body].fill} 16%, var(--card))`
}

function PhoneActions({ template, link }: { template: Template; link: string }) {
  const create = useCreateFromTemplate()
  const make = (shared: boolean, customize = false) => create.mutate({ template, shared, customize }, { onError: toastError })
  const [copied, setCopied] = useState(false)
  return <div className="mt-4 flex flex-col gap-4">
    <Button type="button" size="lg" className="w-full" disabled={create.isPending} onClick={() => make(false)}>Create</Button>
    <Rows>
      <Row icon={<I icon={UserGroupIcon} size={20} className="text-hue-blue" />} title="Create for the team" disabled={create.isPending} onClick={() => make(true)} />
      <Row icon={<I icon={PencilEdit02Icon} size={20} className="text-hue-blue" />} title="Customize first" disabled={create.isPending} onClick={() => make(false, true)} />
      <Row icon={<I icon={Link01Icon} size={20} className="text-hue-blue" />} title={copied ? 'Copied' : 'Copy link'} onClick={() => void copyText(link).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500) } })} />
    </Rows>
  </div>
}

function CreateButton({ template }: { template: Template }) {
  const create = useCreateFromTemplate()
  const make = (shared: boolean, customize = false) => create.mutate({ template, shared, customize }, { onError: toastError })
  return <span className="inline-flex">
    <Button type="button" className="rounded-r-none" disabled={create.isPending} onClick={() => make(false)}>Create</Button>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" size="icon" aria-label={`More ways to create ${template.name}`} disabled={create.isPending}
        className="rounded-l-none border-l border-primary-foreground/20" />}><I icon={ArrowDown01Icon} size={14} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={() => make(false)}><I icon={UserIcon} size={16} />Just for me</DropdownMenuItem>
        <DropdownMenuItem onClick={() => make(true)}><I icon={UserGroupIcon} size={16} />For the whole team</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => make(false, true)}><I icon={PencilEdit02Icon} size={16} />Customize first</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </span>
}

function Detail({ template, body, onBack }: { template: Template; body: React.RefObject<HTMLDivElement | null>; onBack: () => void }) {
  const phone = useMedia(PHONE)
  const link = `${location.origin}${location.pathname}?open=${encodeURIComponent(`templates:${template.id}`)}`
  useEdgeBack({ page: body, onBack })
  return <>
    <div ref={body} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 phone:px-4">
      <div className="mx-auto my-auto flex w-full max-w-[720px] flex-col py-8 animate-[fadein_160ms_ease-out] phone:my-0 phone:pt-2">
        <div className="flex items-center gap-8 overflow-hidden rounded-xl border border-hair bg-sidebar p-6 phone:gap-3.5 phone:rounded-2xl phone:border-0 phone:bg-card phone:p-4 dark:phone:bg-raised/75">
          <span className="shrink-0"><Face agent={shown(template)} size={phone ? 56 : 96} /></span>
          <div className="flex min-w-0 flex-col phone:w-full">
            <h2 className="m-0 text-[24px]/[32px] font-semibold text-ink phone:sr-only">{template.name}</h2>
            <p className="m-0 mt-2 text-base/[1.55] text-body phone:mt-0 phone:text-base/[20px]">{template.summary}</p>
            {!phone && <div className="mt-5 flex items-center gap-2"><CreateButton template={template} /><CopyButton text={link} label="Copy link" variant="ghost" size="default" /></div>}
            {template.apps.length > 0 && <p className="m-0 mt-4 flex items-center gap-2 text-[13px] text-mute">Works with
              {template.apps.filter(isBrand).map((kind) => <span key={kind} role="img" aria-label={CONNECTION_TITLES[kind]} title={CONNECTION_TITLES[kind]} className="inline-flex"><Glyph name={kind} size={16} /></span>)}</p>}
            {template.team && <Shared team={template.team} onRemoved={onBack} />}
          </div>
        </div>
        {phone && <PhoneActions template={template} link={link} />}
        {template.about && <Section title="What it does"><p className="m-0 text-base/[1.6] text-body phone:text-base/[21px]">{template.about}</p></Section>}
        {template.examples.length > 0 && <Section title="Examples"><Examples template={template} /></Section>}
      </div>
    </div>
  </>
}

function SharedBy({ email, className }: { email: string; className?: string }) {
  const name = usePeople().data?.find((person) => person.email === email)?.name || personName(email)
  return <span className={cn('text-[13px] text-mute', className)}>Shared by {name}</span>
}

function Shared({ team, onRemoved }: { team: NonNullable<Template['team']>; onRemoved: () => void }) {
  const remove = useRemoveTemplate()
  return <p className="m-0 mt-4 flex items-center gap-2 text-[13px]">
    <SharedBy email={team.sharedBy} className="text-[13px]" />
    {team.canRemove && <Button type="button" variant="link" disabled={remove.isPending} onClick={() => remove.mutate(team.id, { onSuccess: onRemoved, onError: toastError })}>Remove</Button>}
  </p>
}

function Examples({ template }: { template: Template }) {
  const me = useMe().data?.user
  return <div className="flex flex-col gap-6 rounded-xl border border-hair px-5 py-5">
    {template.examples.map((example) => <div key={example.ask} className="flex flex-col gap-4">
      <div className="flex gap-3">
        {me ? <PersonFace name={me.name} email={me.email} size={28} /> : <span className="size-7 shrink-0" />}
        <div className="flex min-w-0 flex-col items-start gap-1"><span className="text-[13px] text-body">{me?.name ?? 'You'}</span>
          <span className="rounded-[4px_14px_14px_14px] bg-soft px-3.5 py-2 text-sm text-ink">{example.ask}</span></div>
      </div>
      <div className="flex gap-3">
        <span className="-mx-[3px] -mt-[3px]"><Face agent={shown(template)} size={34} /></span>
        <div className="flex min-w-0 flex-col gap-1"><span className="text-[13px] text-body">{template.name}</span>
          <span className="text-sm text-ink">{example.answer}</span></div>
      </div>
    </div>)}
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-9 flex flex-col gap-3">
    <h3 className="m-0 flex items-center text-sm font-medium text-ink phone:text-[17px]/[22px] phone:font-semibold">{title}</h3>
    {children}
  </section>
}
