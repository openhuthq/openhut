import { useRef, useState, type ReactNode } from 'react'
import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon, PencilEdit02Icon, Search01Icon, UserGroupIcon, UserIcon } from '@hugeicons/core-free-icons'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { Face } from '@/components/agent-face'
import { PersonFace } from '@/components/custom/person-face'
import { useMe, usePeople } from '@/lib/queries/people'
import { Glyph } from '@/components/glyph'
import { isBrand } from '@/components/brand-icons'
import { CONNECTION_TITLES } from '@openhut/common/connections/connection.ts'
import { personName } from '@/lib/format'
import { I } from '@/components/kit'
import { open } from '@/lib/router'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { fromTeam, matching, TEMPLATES, type Template } from '@/features/templates/catalog'
import { useCreateFromTemplate, useRemoveTemplate, useTeamTemplates } from '@/features/templates/api'

const shown = (template: Template) => ({ id: template.id, instructions: '', face: template.face })

export function TemplatesDialog({ opened, onClose }: { opened: string; onClose: () => void }) {
  const team = (useTeamTemplates().data ?? []).map(fromTeam)
  const detail = [...TEMPLATES, ...team].find((template) => template.id === opened.split(':')[1])
  const body = useRef<HTMLDivElement>(null)
  const show = (id?: string) => { open(id ? `templates:${id}` : 'templates'); body.current?.scrollTo({ top: 0 }) }
  return <Dialog size="window" label="Templates" onClose={onClose} onEscape={detail ? () => show() : undefined} className="h-[min(780px,calc(100vh-64px))] w-[min(1040px,calc(100vw-32px))] flex-col">
    <Button type="button" size="icon-sm" aria-label="Close" title="Close (Esc)" className="absolute top-4 right-4 z-10 rounded-full text-mute" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
    {detail ? <Detail key={detail.id} template={detail} body={body} onBack={() => show()} /> : <Library team={team} body={body} onOpen={show} />}
  </Dialog>
}

function Library({ team, body, onOpen }: { team: Template[]; body: React.RefObject<HTMLDivElement | null>; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const found = matching({ templates: [...TEMPLATES, ...team], query })
  const filtering = query.trim() !== ''
  return <>
    <header className="flex shrink-0 flex-col gap-4 px-8 pt-6 pb-2">
      <div className="flex items-start gap-4 pr-10">
        <div className="flex min-w-0 flex-1 flex-col">
          <DialogTitle className="text-[17px]/[24px] font-semibold">Templates</DialogTitle>
          <p className="m-0 text-[13px] text-mute">Start from one, then make it yours.</p>
        </div>
        <span className="relative w-[280px] max-w-[45%]">
          <I icon={Search01Icon} size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
          <Input type="text" role="searchbox" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" aria-label="Search templates" className="h-8 pl-8 text-[13px]" />
        </span>
      </div>
    </header>
    <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-8 pt-8 pb-12">
      {filtering
        ? found.length
          ? <Group title={`${found.length} ${found.length === 1 ? 'template' : 'templates'}`}><Grid>{found.map((template) => <Card key={template.id} template={template} onOpen={onOpen} />)}</Grid></Group>
          : <EmptyState mood="looking" line={`No templates match “${query.trim()}”.`} action={<Button type="button" variant="text" onClick={() => setQuery('')}>Show all templates</Button>} />
        : <>
          <Grid>{TEMPLATES.filter((template) => template.featured).map((template) => <Card key={template.id} template={template} onOpen={onOpen} big />)}</Grid>
          {team.length > 0 && <div className="mt-9"><Group title="From your team"><Grid>{team.map((template) => <Card key={template.id} template={template} onOpen={onOpen} by={template.team?.sharedBy} />)}</Grid></Group></div>}
          <div className="mt-4"><Grid>{TEMPLATES.filter((template) => !template.featured).map((template) => <Card key={template.id} template={template} onOpen={onOpen} />)}</Grid></div>
        </>}
    </div>
  </>
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-3 [&+&]:mt-9">
    <h3 className="m-0 flex items-center text-[14px]/[20px] font-medium text-ink">{title}</h3>
    {children}
  </section>
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-3 gap-4 phone:grid-cols-1">{children}</div>
}

function Card({ template, onOpen, big = false, by }: { template: Template; onOpen: (id: string) => void; big?: boolean; by?: string }) {
  return <Button type="button" variant="bare" aria-label={`About ${template.name}`} onClick={() => onOpen(template.id)}
    className="group flex min-w-0 flex-col items-stretch overflow-hidden rounded-2xl border border-hair bg-card text-left transition-[border-color,transform] duration-200 ease-(--ease-spring) hover:-translate-y-0.5 hover:border-hair-strong">
    {big
      ? <span className="grid h-[200px] place-items-center bg-sidebar"><span className="transition-transform duration-200 ease-(--ease-spring) group-hover:scale-105"><Face agent={shown(template)} size={128} /></span></span>
      : <span className="px-6 pt-6"><Face agent={shown(template)} size={56} /></span>}
    <span className={cn('flex flex-col gap-1.5 px-6 pb-6', big ? 'pt-5' : 'pt-4')}>
      <span className="text-[15px]/[20px] font-medium text-ink">{template.name}</span>
      <span className="line-clamp-2 text-[13.5px]/[20px] text-mute">{template.summary}</span>
      {by && <SharedBy email={by} className="mt-1" />}
    </span>
  </Button>
}

function CreateButton({ template }: { template: Template }) {
  const create = useCreateFromTemplate()
  const make = (shared: boolean, customize = false) => create.mutate({ template, shared, customize }, { onError: toastError })
  return <span className="inline-flex">
    <Button type="button" variant="primary" className="rounded-r-none" disabled={create.isPending} onClick={() => make(false)}>{create.isPending ? 'Creating…' : 'Create'}</Button>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="primary" size="icon" aria-label={`More ways to create ${template.name}`} disabled={create.isPending}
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
  const link = `${location.origin}${location.pathname}?open=${encodeURIComponent(`templates:${template.id}`)}`
  return <>
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-hair px-4 pr-14">
      <Button type="button" data-back size="icon-sm" aria-label="Back to Templates" title="Back" onClick={onBack}><I icon={ArrowLeft01Icon} size={16} /></Button>
      <Button type="button" variant="bare" onClick={onBack} className="text-[14px] text-mute hover:text-ink">Templates</Button>
      <I icon={ArrowRight01Icon} size={13} className="text-mute-2" />
      <DialogTitle className="truncate text-[14px] font-medium">{template.name}</DialogTitle>
    </header>
    <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-8 pb-10">
      <div className="mx-auto flex max-w-[720px] flex-col pt-8 animate-[fadein_160ms_ease-out]">
        <div className="flex items-center gap-8 overflow-hidden rounded-2xl border border-hair bg-sidebar p-8 phone:flex-col phone:items-start">
          <span className="shrink-0"><Face agent={shown(template)} size={144} /></span>
          <div className="flex min-w-0 flex-col">
            <h2 className="m-0 text-[24px]/[30px] font-semibold text-ink">{template.name}</h2>
            <p className="m-0 mt-2 text-[15px]/[1.55] text-body">{template.summary}</p>
            <div className="mt-5 flex items-center gap-2"><CreateButton template={template} /><CopyButton text={link} label="Copy link" variant="ghost" size="default" /></div>
            {template.apps.length > 0 && <p className="m-0 mt-4 flex items-center gap-2 text-[13px] text-mute">Works with
              {template.apps.filter(isBrand).map((kind) => <span key={kind} role="img" aria-label={CONNECTION_TITLES[kind]} title={CONNECTION_TITLES[kind]} className="inline-flex"><Glyph name={kind} size={16} /></span>)}</p>}
            {template.team && <Shared team={template.team} onRemoved={onBack} />}
          </div>
        </div>
        {template.examples.length > 0 && <Section title="Examples"><Examples template={template} /></Section>}
      </div>
    </div>
  </>
}

function SharedBy({ email, className }: { email: string; className?: string }) {
  const name = usePeople().data?.find((person) => person.email === email)?.name || personName(email)
  return <span className={cn('text-[12.5px] text-mute', className)}>Shared by {name}</span>
}

function Shared({ team, onRemoved }: { team: NonNullable<Template['team']>; onRemoved: () => void }) {
  const remove = useRemoveTemplate()
  return <p className="m-0 mt-4 flex items-center gap-2 text-[13px]">
    <SharedBy email={team.sharedBy} className="text-[13px]" />
    {team.canRemove && <Button type="button" variant="text" disabled={remove.isPending} onClick={() => remove.mutate(team.id, { onSuccess: onRemoved, onError: toastError })}>Remove</Button>}
  </p>
}

function Examples({ template }: { template: Template }) {
  const me = useMe().data?.user
  return <div className="flex flex-col gap-7 rounded-2xl border border-hair px-6 py-6">
    {template.examples.map((example) => <div key={example.ask} className="flex flex-col gap-4">
      <div className="flex gap-3">
        {me ? <PersonFace name={me.name} email={me.email} size={28} /> : <span className="size-7 shrink-0" />}
        <div className="flex min-w-0 flex-col items-start gap-1"><span className="text-[13px] text-body">{me?.name ?? 'You'}</span>
          <span className="rounded-[4px_14px_14px_14px] bg-soft px-3.5 py-2 text-[14px]/[1.5] text-ink">{example.ask}</span></div>
      </div>
      <div className="flex gap-3">
        <span className="-mx-[3px] -mt-[3px]"><Face agent={shown(template)} size={34} /></span>
        <div className="flex min-w-0 flex-col gap-1"><span className="text-[13px] text-body">{template.name}</span>
          <span className="text-[14px]/[1.6] text-ink">{example.answer}</span></div>
      </div>
    </div>)}
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-9 flex flex-col gap-3">
    <h3 className="m-0 flex items-center text-[14px]/[20px] font-medium text-ink">{title}</h3>
    {children}
  </section>
}
