import { useEffect, useState } from 'react'
import { useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { History, Pages, type Change, type Page } from '@openhut/common/team/memory.ts'
import { ArrowLeft01Icon, ArrowRight01Icon, BookOpen01Icon, File02Icon, Folder01Icon, HistoryIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { Button, Press } from '@/components/ui/button'
import { LoadError } from '@/components/error-note'
import { SettingsSkeleton } from '@/components/rows'
import { Md } from '@/components/markdown'
import { Face, FaceStack } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { useBots } from '@/db/bots'
import { useOwner, usePeople } from '@/db/people'
import { request } from '@/lib/api-client'
import { MEMORY_KEY } from '@/lib/query-keys'
import { useSearch, navigate } from '@/lib/router'
import { ago } from '@/lib/format'
import { cn } from '@/lib/utils'

const path = '/api/memory'
const noImages = { img: () => null }

function articleText(page: Page) {
  const first = page.body.split('\n', 1)[0]!
  return first.replace(/^#{1,6}\s+/, '').trim() === page.title && first.startsWith('#')
    ? page.body.slice(first.length).trimStart() : page.body
}
const hues = ['text-hue-amber', 'text-hue-violet', 'text-hue-sky', 'text-hue-green', 'text-hue-red']
type Author = Pick<Change, 'actorId' | 'author' | 'createdAt' | 'source'>

function Byline({ record, large }: { record: Author; large?: boolean }) {
  const bot = useBots().data?.find((b) => b.id === record.actorId)
  const person = usePeople().data?.find((p) => p.email === record.author)
  const name = useOwner() === record.author ? 'You' : person?.name || record.author
  const size = large ? 30 : 21
  return <span className="flex min-w-0 items-center gap-2 text-caption text-mute">
    {bot ? <Face bot={bot} size={size} still /> : <PersonFace name={name} email={record.author} size={size} />}
    <span className="truncate font-medium text-ink">{name}</span>
    <span>·</span>
    <time className="shrink-0" title={new Date(record.createdAt).toLocaleString()} dateTime={record.createdAt}>{ago(record.createdAt)} ago</time>
    {large && <span className="truncate" title={record.source}>· {record.source.split(' · ')[0]}</span>}
  </span>
}

function Chevron({ open }: { open: boolean }) {
  return <I icon={ArrowRight01Icon} size={14} className={cn('text-mute transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
}

function Topic({ name, pages, active, hue, open }: {
  name: string; pages: Page[]; active?: string; hue: string; open: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(true)
  const selected = pages.find((p) => p.id === active)?.id
  useEffect(() => { if (selected) setExpanded(true) }, [selected])
  return <div className="mb-1">
    <Press aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="flex h-[30px] w-full items-center gap-1.5 rounded-md px-2 font-medium hover:bg-soft phone:h-11">
      <Chevron open={expanded} />
      <I icon={Folder01Icon} size={16} className={hue} />
      <span className="truncate">{name}</span>
    </Press>
    {expanded && <div className="relative before:absolute before:inset-y-1 before:left-[32px] before:border-l before:border-hair">
      {pages.map((page) => <Press aria-current={page.id === active ? 'page' : undefined} key={page.id}
        onClick={() => open(page.id)} title={page.title}
        className="flex h-[30px] w-full items-center gap-2 rounded-md pr-2 pl-10 text-body hover:bg-soft aria-[current=page]:bg-picked aria-[current=page]:font-medium aria-[current=page]:text-ink phone:h-11">
        <I icon={File02Icon} size={14} className="text-mute" />
        <span className="truncate">{page.title}</span>
      </Press>)}
    </div>}
  </div>
}

export function MemorySettings() {
  const params = new URLSearchParams(useSearch())
  const requested = params.get('page')
  const revision = Number(params.get('revision')) || undefined
  const [menu, setMenu] = useState(false)
  const showHistory = !!revision || params.has('history')
  const pages = useQuery({ queryKey: [...MEMORY_KEY, 'pages'], queryFn: () => request({ schema: Pages, path }) })
  const bots = useBots().data ?? []
  const all = new Map(pages.data?.map((p) => [p.id, p]))
  const active = [...all.values()].filter((p) => !p.redirect)
  const topics = new Map<string, Page[]>()
  for (const item of active) {
    if (!topics.has(item.topic)) topics.set(item.topic, [])
    topics.get(item.topic)!.push(item)
  }
  const resolve = (id: string) => all.get(all.get(id)?.redirect ?? id)
  const page = requested ? resolve(requested) : active[0]
  const related = page ? active.filter((p) => p.id !== page.id && (page.links.some((id) => resolve(id)?.id === p.id) || p.links.some((id) => resolve(id)?.id === page.id))) : []
  function open(id?: string, history?: number | true) {
    setMenu(false)
    const query = new URLSearchParams()
    if (id) query.set('page', id)
    if (history) query.set(history === true ? 'history' : 'revision', String(history))
    navigate('/settings/memory' + (query.size ? '?' + query : ''))
  }
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col text-sm text-ink">
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-hair pr-14 pl-6 phone:gap-1 phone:px-2">
      <Button className="hidden phone:flex" variant="ghost" size="icon" aria-label="Back" title="Back to Settings" onClick={() => navigate('/settings')}><I icon={ArrowLeft01Icon} /></Button>
      <h2 className="m-0 text-xl font-semibold tracking-tight phone:text-base">Memory</h2>
      <FaceStack size={25} max={6} faces={bots.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={25} still /> }))} className="max-[860px]:hidden" />
      <div className="ml-auto flex items-center gap-1">
        <Button aria-label="Pages" variant={!showHistory ? 'secondary' : 'quiet'} size="default" onClick={() => { open(page?.id); setMenu(!menu && !showHistory) }}><I icon={BookOpen01Icon} /><span className="phone:hidden">Pages</span></Button>
        <Button aria-label="History" variant={showHistory ? 'secondary' : 'quiet'} size="default" onClick={() => open(page?.id, true)}><I icon={HistoryIcon} /><span className="phone:hidden">History</span></Button>
      </div>
    </header>
    <LoadError of={[pages]} />
    {pages.isPending ? <SettingsSkeleton count={4} />
      : showHistory ? <Timeline key={revision} revision={revision} resolve={resolve} open={open} />
      : !active.length ? <div className="m-auto p-7 text-center">
        <I icon={BookOpen01Icon} size={32} className="mx-auto mb-4 text-hue-violet" />
        <h3 className="text-lg font-semibold">Your team’s first page</h3>
        <p className="mt-2 text-body">Tell a bot what to remember. It will create a page here for your team.</p>
      </div> : <div className="flex min-h-0 flex-1">
        <nav className={cn('no-scrollbar w-[206px] shrink-0 overflow-y-auto border-r border-hair px-2.5 py-5 max-[840px]:w-[178px] phone:w-full phone:border-0', !menu && 'phone:hidden')} aria-label="Memory pages">
          {[...topics].map(([name, items], index) => <Topic key={name} name={name} pages={items} active={page?.id} hue={hues[index % hues.length]!} open={open} />)}
        </nav>
        <div key={page?.id} className={cn('no-scrollbar min-w-0 flex-1 overflow-y-auto px-8 py-7 max-[840px]:px-5 phone:px-5 phone:py-4', menu && 'phone:hidden')}>
          {!page ? <p className="text-mute">This page is no longer available.</p> : <article className="mx-auto max-w-[680px]">
            <Press aria-label="All pages" onClick={() => setMenu(true)} className="hidden items-center gap-2 text-caption text-mute phone:flex">
              <I icon={Folder01Icon} className={hues[[...topics.keys()].indexOf(page.topic) % hues.length]} />
              <span className="truncate">{page.topic}</span><Chevron open={false} />
            </Press>
            <h3 className="mt-0 phone:mt-4 mb-2.5 text-[28px]/[36px] font-semibold tracking-tight wrap-anywhere">{page.title}</h3>
            <Press className="mb-7 flex max-w-full items-center hover:underline" title="View this change" onClick={() => open(page.id, page.revision)}><Byline record={page} /></Press>
            {page.question && <div className="mb-5 rounded-lg bg-soft p-4"><strong>Needs clarification</strong><p>{page.question}</p></div>}
            <Md text={articleText(page)} components={noImages} className="text-[15px] leading-7 wrap-anywhere [&_h3]:text-lg [&_h3]:tracking-tight" />
            {!!related.length && <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-hair pt-5 text-caption text-mute">
              <span className="mr-1">Related</span>
              {related.map((p) => <Button key={p.id} size="sm" variant="secondary" onClick={() => open(p.id)}><I icon={File02Icon} />{p.title}</Button>)}
            </div>}
          </article>}
        </div>
      </div>}
  </section>
}

function Timeline({ revision, resolve, open }: { revision?: number; resolve: (id: string) => Page | undefined; open: (id: string) => void }) {
  const history = useInfiniteQuery({
    queryKey: [...MEMORY_KEY, 'history', revision], initialPageParam: revision ? revision + 1 : 0,
    queryFn: ({ pageParam }) => request({ schema: History, path: path + '/history' + (pageParam ? `?before=${pageParam}` : '') }),
    getNextPageParam: (last) => last.length === 30 ? last.at(-1)?.revision : undefined,
  })
  const versions = history.data?.pages.flat() ?? []
  return <div className="no-scrollbar flex-1 overflow-y-auto px-8 phone:px-5">
    <LoadError of={history} />
    {history.isPending ? <SettingsSkeleton count={4} /> : !versions.length && <p className="py-8 text-center text-mute">No changes yet.</p>}
    {versions.map((v) => <article className="border-b border-hair py-6" key={v.revision}>
      <Byline record={v} large />
      <div className="ml-[38px]">
        <h3 className="mt-1 mb-2 text-base font-medium wrap-anywhere">{v.summary}</h3>
        {v.changes.map(({ before, after }) => {
          const p = (after ?? before)!
          return <details className="group mb-1" open={v.revision === revision || undefined} key={p.id}>
            <summary className="flex cursor-pointer list-none items-center gap-2 text-caption text-mute hover:text-ink [&::-webkit-details-marker]:hidden">
              <I icon={ArrowRight01Icon} size={14} className="group-open:rotate-90" /> {p.topic} / {p.title}
            </summary>
            <div className="mt-4 grid gap-5 border-l-2 border-hair pl-5">
              {[before, after].map((item, i) => item && <div key={i}>
                <div className={cn('mb-1.5 text-caption font-medium', i ? 'text-hue-green' : 'text-mute')}>{i ? 'After' : 'Before'}{before && after && (before.title !== after.title || before.topic !== after.topic) && ` · ${item.topic} / ${item.title}`}</div>
                <Md components={noImages} className="wrap-anywhere" text={changedText(item.body, (i ? before : after)?.body)} />
                {item.question && <p>{item.question}</p>}
                {before?.links.join() !== after?.links.join() && item.links.map((id) => <span key={id} className="mr-2 text-mute">{resolve(id)?.title ?? id}</span>)}
              </div>)}
              {resolve(p.id) && <Press className="w-fit text-caption text-action hover:underline" onClick={() => open(p.id)}>Open current page</Press>}
            </div>
          </details>
        })}
      </div>
    </article>)}
    {history.hasNextPage && <Button className="my-5" variant="secondary" disabled={history.isFetching} onClick={() => void history.fetchNextPage()}>Older changes</Button>}
  </div>
}

function changedText(body: string, other?: string) {
  if (!other) return body
  if (body === other) return ''
  const lines = body.split('\n')
  const previous = other.split('\n')
  while (lines.length && lines[0] === previous[0]) { lines.shift(); previous.shift() }
  while (lines.length && lines.at(-1) === previous.at(-1)) { lines.pop(); previous.pop() }
  return lines.join('\n')
}
