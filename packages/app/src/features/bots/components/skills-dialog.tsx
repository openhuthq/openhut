import { afterPageChange } from '@/components/push-list'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Delete02Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { SKILL_MAX_LENGTH, type Skill } from '@openhut/common/bots/skill.ts'
import { isBrand } from '@/config/brand-icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Line, Row, Rows, Section, SettingsSkeleton } from '@/components/rows'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ConfirmIcon } from '@/components/confirm-button'
import { CopyButton } from '@/components/copy-button'
import { AskBot } from '@/components/ask-bot'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { skillIcon } from '@/components/icons'
import { I } from '@/components/ui/icon'
import { Skeleton } from '@/components/ui/skeleton'
import { PaneBody } from '@/features/bots/components/pane-body'
import { useDeleteSkill, useSkill, useSkills, useUpdateSkill } from '@/features/bots/api/skills'
import { readable } from '@/features/bots/skill-text'
import { skillTitle } from '@/lib/format'
import { Feedback } from '@/components/feedback'

type View = 'rendered' | 'source'
type Drafts = Record<string, string>

let unsaved: Drafts = {}

const VIEWS: [View, string][] = [['rendered', 'Formatted'], ['source', 'Plain text']]
const PROSE = 'msg-t [&_:is(h1,h2,h3,h4)]:mt-5 [&_:is(h1,h2,h3,h4)]:mb-2 [&_:is(h1,h2,h3,h4)]:leading-snug [&_h1]:text-[17px] [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_:is(h3,h4)]:text-[14px] [&_:is(h3,h4)]:font-semibold'

export type Crumb = { label: string; action?: ReactNode; onBack: () => void }

export type SkillSelection = { id?: string; select: (id?: string) => void }

export function SkillsBrowser({ bot, head, selection }: { selection?: SkillSelection; bot: Bot; head: (crumb?: Crumb, count?: string) => ReactNode }) {
  const skills = useSkills(bot.id)
  const [local, setLocal] = useState<string>()
  const { id, select } = selection ?? { id: local, select: setLocal }
  const picked = skills.data?.find((skill) => skill.id === id)
  const detail = useRef<HTMLDivElement>(null)
  const previous = useRef(id)
  useLayoutEffect(() => {
    const saved = previous.current
    previous.current = id
    if (id) return afterPageChange(() => detail.current?.querySelector('button')?.focus({ preventScroll: true }))
    if (saved) return afterPageChange(() => {
      const row = document.querySelector<HTMLElement>(`[data-skill="${CSS.escape(saved)}"] button`)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }, [id])
  const [drafts, setDrafts] = useState(unsaved)
  useEffect(() => { unsaved = drafts }, [drafts])
  const all = skills.data ?? []
  const setDraft = (skillId: string, body: string | undefined) => setDrafts(({ [skillId]: _, ...rest }) => body === undefined ? rest : { ...rest, [skillId]: body })
  const back = () => select(undefined)
  if (id) return <>
    <div ref={detail}>{head({ label: picked ? skillTitle(picked.name) : 'Skills', onBack: back })}</div>
    {picked ? <SkillDetail key={id} bot={bot} skillId={id} draft={drafts[id]} setDraft={(body) => setDraft(id, body)} onDeleted={back} />
      : skills.error ? <LoadError of={skills} />
      : skills.data ? <p>This skill is no longer available.</p> : <SkillBones />}
  </>
  const teach = `Show ${bot.name} how to do something once, and it remembers how.`
  const ask = <AskBot bot={bot} text="Learn how to " />
  const groups = [{ label: 'Learned', skills: all.filter((skill) => !skill.builtIn) }, { label: 'Built in', skills: all.filter((skill) => skill.builtIn) }].filter((group) => group.skills.length || (all.length && group.label === 'Learned'))
  return <>
    {head(undefined, all.length ? `${all.length} ${all.length === 1 ? 'skill' : 'skills'}` : undefined)}
    <PaneBody>
      <LoadError of={skills} />
      {!skills.data && !skills.error && <Section title="Learned"><SettingsSkeleton plain count={4} /></Section>}
      {skills.data && !all.length && <EmptyState art="skills" title="No skills yet" line={teach} action={ask} />}
      {groups.map((group) => <Section key={group.label} title={group.label}>
        {!group.skills.length && <EmptyState inline line={teach} action={ask} />}
        <Rows>{group.skills.map((skill) => <div key={skill.id} data-skill={skill.id}>
          <Row icon={<SkillMark skill={skill} />} title={skillTitle(skill.name)} note={<Line>{skill.description || skill.path}</Line>} onClick={() => select(skill.id)}>
            {skill.id in drafts && <span className="text-caption text-mute">Not saved</span>}
          </Row>
        </div>)}</Rows>
      </Section>)}
    </PaneBody>
  </>
}

function SkillMark({ skill }: { skill: Skill }) {
  const brand = skill.name.split('-')[0]
  if (skill.builtIn && isBrand(brand)) return <Glyph name={brand} size={20} />
  return <I icon={skill.builtIn ? skillIcon(skill.path.split('/').at(-2) ?? '') : SparklesIcon} size={20} className="text-hue-amber" />
}

function SkillBones() {
  return <div role="status" aria-label="Loading skill" className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[78%]" /><Skeleton className="h-3.5 w-[92%]" /><Skeleton className="h-3.5 w-[64%]" /></div>
}

function SkillDetail({ bot, skillId, draft, setDraft, onDeleted }: { bot: Bot; skillId: string; draft: string | undefined; setDraft: (body: string | undefined) => void; onDeleted: () => void }) {
  const skill = useSkill({ skillId, botId: bot.id })
  const updateSkill = useUpdateSkill({ skillId, botId: bot.id })
  const deleteSkill = useDeleteSkill({ skillId, botId: bot.id })
  const [view, setView] = useState<View>(draft === undefined ? 'rendered' : 'source')
  const saved = skill.data?.body ?? ''
  const body = draft ?? saved
  const editable = !!skill.data && !skill.data.builtIn && bot.canEdit
  const changed = draft !== undefined && draft !== saved
  return <div className="flex min-h-0 flex-1 flex-col pr-8 phone:pr-0">
    <div className="mb-3 flex min-h-[26px] items-center gap-2 phone:mb-2 phone:flex-wrap phone:gap-y-0 phone:shrink-0">
      <ToggleGroup className="phone:gap-2 phone:[&>button]:h-11" aria-label="View" value={view} onPick={(value) => setView(VIEWS.find(([id]) => id === value)?.[0] ?? view)}>
        {VIEWS.map(([id, label]) => <ToggleGroupItem key={id} value={id}>{label}</ToggleGroupItem>)}
      </ToggleGroup>
      {skill.data?.builtIn && <Badge variant="secondary">Built in · read-only</Badge>}
      <span className="ml-auto flex items-center gap-1">
        {skill.data && skill.data.path !== skill.data.name && <CopyButton text={skill.data.path} label="Copy path" variant="ghost" size="xs" className="text-mute" />}
        {editable && <ConfirmIcon label="Delete skill" icon={Delete02Icon} danger question={`Delete ${skillTitle(skill.data?.name ?? 'this skill')}?`} action="Delete" busy={false}
          onConfirm={() => { deleteSkill.mutate(); setDraft(undefined); onDeleted() }} />}
      </span>
    </div>
    <LoadError of={skill} />
    <Feedback error={changed && updateSkill.error} message="Couldn’t save this skill. Check your changes and try again." />
    {!skill.data && !skill.error && <SkillBones />}
    {skill.data && (view === 'rendered'
      ? <div className="no-scrollbar min-h-0 flex-1 overflow-auto pb-4">
        {skill.data.description && <p className="m-0 mb-3 text-caption/[19px] text-body">{skill.data.description}</p>}
        {readable({ body, name: skill.data.name }).trim() && <div className={PROSE}><Markdown remarkPlugins={[remarkGfm]}>{readable({ body, name: skill.data.name })}</Markdown></div>}
      </div>
      : <Textarea variant="editor" aria-label="Skill" maxLength={SKILL_MAX_LENGTH} readOnly={!editable} value={body} onChange={(event) => setDraft(event.target.value === saved ? undefined : event.target.value)} className="min-h-0 flex-1 rounded-lg text-caption" />)}
    {editable && (view === 'source' || changed) && <div className="mt-3 flex items-center gap-2 phone:pb-2 phone:[&_button]:px-2">
      <span className="text-xs text-mute">{body.length.toLocaleString('en')} / {SKILL_MAX_LENGTH.toLocaleString('en')} characters</span>
      <span className="ml-auto flex gap-2">
        {changed && <Button variant="secondary" onClick={() => { updateSkill.reset(); setDraft(undefined) }}>Discard</Button>}
        <Button disabled={!changed || updateSkill.isPending} onClick={() => updateSkill.mutate(body, { onSuccess: () => setDraft(undefined) })}>{updateSkill.isPending ? 'Saving…' : 'Save'}</Button>
      </span>
    </div>}
  </div>
}
