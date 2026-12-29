import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import type { CheckReport } from '@openhut/common/threads/delegation.ts'
import { CardBody, CardFoot, CardHead, ChatCard } from '@/components/chat-card'
import { Glyph } from '@/components/glyph'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { StatusMark, type Mark } from '@/components/status-mark'

function markOf(state: string): Mark {
  if (state === 'success') return 'done'
  if (['failure', 'timed_out', 'startup_failure'].includes(state)) return 'failed'
  return ['in_progress', 'queued', 'pending', 'waiting', 'requested'].includes(state) ? 'working' : 'stopped'
}

const WORD: Partial<Record<Mark, string>> = { failed: 'failed', working: 'running', done: 'passed' }

export function CheckCard({ report }: { report: CheckReport }) {
  const { name, repo, sha, runs, partial, checkedAt } = report
  const base = `https://github.com/${repo}`
  const marks = runs.map((run) => markOf(run.state))
  const told = (['failed', 'working', 'done'] as const).find((mark) => marks.includes(mark))
  const tones = { failed: 'failed', working: 'needs', done: 'done' } as const
  const time = new Date(checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const count = told && `${marks.filter((mark) => mark === told).length} of ${runs.length} ${WORD[told]}`
  return <ChatCard>
    <CardHead icon={<Glyph name={name === 'Strix' ? 'strix' : 'decepticon'} size={18} />} tone={told ? tones[told] : 'info'} title={`${name} checks`}
      status={[count, `Checked ${time}`, partial && 'Not all of them yet'].filter(Boolean).join(' · ')} />
    <CardBody>{runs.map(({ id, publisher, state }, index) => <a key={id} href={`${base}/runs/${id}`} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2.5 text-mute no-underline hover:text-ink">
      <StatusMark mark={marks[index]!} label="" size={14} className={marks[index] === 'done' ? 'mt-0.5 text-pass' : 'mt-0.5'} />
      <span className="min-w-0 wrap-anywhere"><span className="text-ink">{publisher}</span> · {WORD[marks[index]!] ?? state.replaceAll('_', ' ')}</span>
    </a>)}</CardBody>
    <CardFoot><Button size="sm" variant="secondary" href={`${base}/commit/${sha}`} target="_blank" rel="noopener noreferrer">{repo.split('/')[1]}@{sha.slice(0, 8)}<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></Button></CardFoot>
  </ChatCard>
}
