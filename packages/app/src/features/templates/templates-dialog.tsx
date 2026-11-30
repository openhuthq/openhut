import { useRef, useState, type ReactNode } from 'react'
import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon, CheckmarkBadge01Icon, Idea01Icon, PencilEdit02Icon, Search01Icon, UserGroupIcon, UserIcon } from '@hugeicons/core-free-icons'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { Face } from '@/components/agent-face'
import { Glyph } from '@/components/glyph'
import { I, Status } from '@/components/kit'
import { useAgents } from '@/lib/queries/agents'
import { useConnections } from '@/lib/queries/connections'
import { useTeamTemplates } from '@/lib/team-templates'
import { isBrand } from '@/components/brand-icons'
import { agentPath } from '@/config/paths'
import { navigate, open } from '@/lib/router'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { CATEGORIES, IDEAS, matching, TEMPLATES, type Category, type Template } from '@/features/templates/catalog'
import { useCreateFromTemplate } from '@/features/templates/api'

const shown = (template: Template) => ({ id: template.id, instructions: '', face: template.face })

export function TemplatesDialog({ opened, onClose }: { opened: string; onClose: () => void }) {
  const detail = TEMPLATES.find((template) => template.id === opened.split(':')[1])
  const body = useRef<HTMLDivElement>(null)
  const show = (id?: string) => { open(id ? `templates:${id}` : 'templates'); body.current?.scrollTo({ top: 0 }) }
  return <Dialog size="window" label="Templates" onClose={onClose} onEscape={detail ? () => show() : undefined} className="h-[min(780px,calc(100vh-64px))] w-[min(1040px,calc(100vw-32px))] flex-col">
    <Button type="button" size="icon-sm" aria-label="Close" title="Close (Esc)" className="absolute top-4 right-4 z-10 rounded-full text-mute" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
    {detail ? <Detail key={detail.id} template={detail} body={body} onBack={() => show()} onOpen={show} /> : <Library body={body} onOpen={show} />}
  </Dialog>
}

function Library({ body, onOpen }: { body: React.RefObject<HTMLDivElement | null>; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category>('All')
  const found = matching({ templates: TEMPLATES, query, category })
  const filtering = query.trim() !== '' || category !== 'All'
  return <>
    <header className="flex shrink-0 flex-col gap-4 border-b border-hair px-8 pt-6">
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
      <ToggleGroup value={category} onPick={(value) => setCategory(value as Category)} aria-label="Category" className="-mb-px">
        {CATEGORIES.map((each) => <ToggleGroupItem key={each} value={each} className="text-[13px]">{each}</ToggleGroupItem>)}
      </ToggleGroup>
    </header>
    <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-8 pt-6 pb-10">
      {filtering
        ? found.length
          ? <Group title={`${found.length} ${found.length === 1 ? 'template' : 'templates'}`}><Grid>{found.map((template) => <SmallCard key={template.id} template={template} onOpen={onOpen} />)}</Grid></Group>
          : <EmptyState mood="looking" line={query.trim() ? `No templates match “${query.trim()}”.` : 'No templates here yet.'} action={<Button type="button" variant="text" onClick={() => { setQuery(''); setCategory('All') }}>Show all templates</Button>} />
        : <>
          <Group title="Featured"><Grid>{TEMPLATES.filter((template) => template.featured).map((template) => <BigCard key={template.id} template={template} onOpen={onOpen} />)}</Grid></Group>
          <FromTeam />
          <Group title="All templates"><Grid>{TEMPLATES.filter((template) => !template.featured).map((template) => <SmallCard key={template.id} template={template} onOpen={onOpen} />)}</Grid></Group>
          <Ideas />
        </>}
    </div>
  </>
}

function Group({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-3 [&+&]:mt-9">
    <h3 className="m-0 flex items-center text-[14px]/[20px] font-medium text-ink">{title}{action && <span className="ml-auto">{action}</span>}</h3>
    {children}
  </section>
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-3 gap-3 phone:grid-cols-1">{children}</div>
}

function Byline({ by }: { by?: string }) {
  return <span className="flex items-center gap-1 text-[12.5px] text-mute">by <span className="text-body">{by ?? 'OpenHut'}</span>{!by && <I icon={CheckmarkBadge01Icon} size={13} className="text-hue-blue" />}</span>
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-[22px] w-fit items-center rounded-md bg-soft px-2 text-[12px] text-body">{children}</span>
}

function BigCard({ template, onOpen }: { template: Template; onOpen: (id: string) => void }) {
  return <article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-hair bg-card">
    <Button type="button" variant="bare" aria-label={`About ${template.name}`} onClick={() => onOpen(template.id)} className="group grid h-[180px] place-items-center bg-sidebar transition-colors hover:bg-hover">
      <span className="transition-transform duration-200 ease-(--ease-spring) group-hover:scale-105"><Face agent={shown(template)} size={128} /></span>
    </Button>
    <div className="flex flex-1 flex-col gap-1 p-4">
      <h4 className="m-0 text-[15px]/[20px] font-medium text-ink">{template.name}</h4>
      <Byline />
      <p className="m-0 mt-1.5 line-clamp-3 min-h-[60px] text-[13px]/[20px] text-body">{template.description}</p>
      <span className="mt-2"><Tag>{template.tag}</Tag></span>
      <Actions template={template} onOpen={onOpen} />
    </div>
  </article>
}

function SmallCard({ template, onOpen }: { template: Template; onOpen: (id: string) => void }) {
  return <article className="flex min-w-0 flex-col gap-1 rounded-xl border border-hair bg-card p-4">
    <Face agent={shown(template)} size={44} />
    <h4 className="m-0 mt-2 text-[14px]/[20px] font-medium text-ink">{template.name}</h4>
    <Byline />
    <p className="m-0 mt-1 line-clamp-2 min-h-[40px] text-[13px]/[20px] text-body">{template.summary}</p>
    <Actions template={template} onOpen={onOpen} />
  </article>
}

function Actions({ template, onOpen }: { template: Template; onOpen: (id: string) => void }) {
  return <div className="mt-auto flex items-center pt-3">
    <CreateButton template={template} />
    <Button type="button" variant="text" className="ml-auto font-normal text-mute hover:text-ink" onClick={() => onOpen(template.id)}>Learn more</Button>
  </div>
}

function CreateButton({ template, primary = false }: { template: Template; primary?: boolean }) {
  const create = useCreateFromTemplate()
  const make = (shared: boolean, customize = false) => create.mutate({ template, shared, customize }, { onError: toastError })
  const variant = primary ? 'primary' : 'secondary'
  return <span className="inline-flex">
    <Button type="button" variant={variant} size={primary ? 'default' : 'sm'} className="rounded-r-none" disabled={create.isPending} onClick={() => make(false)}>{create.isPending ? 'Creating…' : 'Create'}</Button>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant={variant} size={primary ? 'icon' : 'icon-sm'} aria-label={`More ways to create ${template.name}`} disabled={create.isPending}
        className={cn('rounded-l-none border-l', primary ? 'border-primary-foreground/20' : 'border-hair')} />}><I icon={ArrowDown01Icon} size={14} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={() => make(false)}><I icon={UserIcon} size={16} />Just for me</DropdownMenuItem>
        <DropdownMenuItem onClick={() => make(true)}><I icon={UserGroupIcon} size={16} />For the whole team</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => make(false, true)}><I icon={PencilEdit02Icon} size={16} />Customize first</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </span>
}

function FromTeam() {
  const team = useTeamTemplates()
  if (!team.length) return null
  return <Group title="From your team"><Grid>{team.slice(0, 6).map((each) => {
    const template: Template = { id: each.id, name: each.name, face: each.face, summary: each.summary, description: each.summary, tag: 'Team', needs: [], does: ['', '', ''], sample: '', instructions: each.instructions }
    return <article key={each.id} className="flex min-w-0 flex-col gap-1 rounded-xl border border-hair bg-card p-4">
      <Face agent={shown(template)} size={44} />
      <h4 className="m-0 mt-2 text-[14px]/[20px] font-medium text-ink">{each.name}</h4>
      <Byline by={each.by} />
      <p className="m-0 mt-1 line-clamp-2 min-h-[40px] text-[13px]/[20px] text-body">{each.summary}</p>
      <div className="mt-auto flex items-center pt-3"><CreateButton template={template} />
        {each.needs.length > 0 && <span className="ml-auto flex items-center gap-1.5">{each.needs.map((kind) => isBrand(kind) && <Glyph key={kind} name={kind} size={14} />)}</span>}
      </div>
    </article>
  })}</Grid></Group>
}

function Ideas() {
  const agents = useAgents().data ?? []
  const lead = agents.find((agent) => agent.profile === 'egghead') ?? agents[0]
  if (!lead) return null
  return <Group title="Ideas">
    <p className="m-0 -mt-1.5 text-[13px] text-mute">Tell {lead.name} what you need, and it sets up the agent.</p>
    <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 phone:grid-cols-1">
      {IDEAS.map((idea) => <li key={idea}><Button type="button" variant="bare" onClick={() => navigate(`${agentPath({ agentId: lead.id })}?${new URLSearchParams({ draft: idea })}`)}
        className="group flex h-11 w-full items-center gap-2.5 rounded-lg border border-hair px-3 text-[13.5px] text-ink hover:bg-hover">
        <I icon={Idea01Icon} size={16} className="shrink-0 text-hue-amber" /><span className="min-w-0 flex-1 truncate">{idea}</span>
        <I icon={ArrowRight01Icon} size={14} className="shrink-0 text-mute opacity-0 transition-opacity group-hover:opacity-100" />
      </Button></li>)}
    </ul>
  </Group>
}

function Detail({ template, body, onBack, onOpen }: { template: Template; body: React.RefObject<HTMLDivElement | null>; onBack: () => void; onOpen: (id: string) => void }) {
  const connections = useConnections().data ?? []
  const more = [...TEMPLATES.filter((each) => each.id !== template.id && each.tag === template.tag), ...TEMPLATES.filter((each) => each.id !== template.id && each.tag !== template.tag)].slice(0, 3)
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
        <Face agent={shown(template)} size={72} />
        <h2 className="m-0 mt-4 text-[22px]/[28px] font-semibold text-ink">{template.name}</h2>
        <span className="mt-1"><Byline /></span>
        <p className="m-0 mt-3 max-w-[600px] text-[14px]/[1.6] text-body">{template.description}</p>
        <div className="mt-5 flex items-center gap-2"><CreateButton template={template} primary /><CopyButton text={link} label="Copy link" variant="ghost" size="default" /></div>
        <Preview template={template} />
        {template.needs.length > 0 && <Section title="What it needs">
          <ul className="m-0 flex list-none flex-col divide-y divide-hair rounded-lg border border-hair p-0">
            {template.needs.map((need) => <li key={need.kind} className="flex h-11 items-center gap-3 px-3 text-[13.5px] text-ink">
              <Glyph name={need.kind} size={18} />{need.name}
              <span className="ml-auto">{'channel' in need
                ? <span className="text-[12.5px] text-mute">Set it up after you create it</span>
                : connections.some((connection) => connection.kind === need.kind) ? <Status tone="on">Connected</Status> : <span className="text-[12.5px] text-mute">Not connected yet</span>}</span>
            </li>)}
          </ul>
        </Section>}
        <Section title="What it does">
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[14px]/[1.55] text-ink marker:text-mute">{template.does.map((line) => <li key={line}>{line}</li>)}</ul>
        </Section>
        <Section title="More templates" action={<Button type="button" variant="text" className="font-normal text-mute hover:text-ink" onClick={onBack}>All templates<I icon={ArrowRight01Icon} size={12} /></Button>}>
          <div className="grid grid-cols-3 gap-3 phone:grid-cols-1">{more.map((each) => <SmallCard key={each.id} template={each} onOpen={onOpen} />)}</div>
        </Section>
      </div>
    </div>
  </>
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="mt-9 flex flex-col gap-3">
    <h3 className="m-0 flex items-center text-[14px]/[20px] font-medium text-ink">{title}{action && <span className="ml-auto">{action}</span>}</h3>
    {children}
  </section>
}

function Preview({ template }: { template: Template }) {
  return <div className="mt-8 grid min-h-[200px] place-items-center rounded-xl border border-hair bg-sidebar bg-[linear-gradient(var(--hair)_1px,transparent_1px),linear-gradient(90deg,var(--hair)_1px,transparent_1px)] bg-[size:22px_22px] px-8 py-10">
    <div className="flex w-full max-w-[520px] gap-3">
      <Face agent={shown(template)} size={34} />
      <span className="grid min-w-0 gap-1"><span className="text-[13px] text-body">{template.name}</span>
        <span className="rounded-[4px_12px_12px_12px] border border-hair bg-card px-3.5 py-2.5 text-[14px]/[1.5] text-ink">{template.sample}</span>
      </span>
    </div>
  </div>
}
