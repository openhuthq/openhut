import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { CheckReport } from '@openhut/common/threads/delegation.ts'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { StatusMark } from '@/components/status-mark'

export function CheckCard({ report }: { report: CheckReport }) {
  const { name, repo, sha, runs, partial, checkedAt } = report
  const commit = `${repo}@${sha.slice(0, 8)}`
  const base = `https://github.com/${repo}`
  return <div className="group/activity flex min-w-0 flex-col gap-2 self-start py-1 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <span className="grid w-7 place-items-center"><Glyph name={name === 'Strix' ? 'strix' : 'decepticon'} size={21} /></span>
      <span className="font-medium text-ink">{name}</span>
      <span className="text-caption text-mute">GitHub checks</span>
      <time dateTime={checkedAt} title={new Date(checkedAt).toLocaleString()} className="text-xs text-mute">Checked {new Date(checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
    </div>
    <div className="ml-[13px] flex min-w-0 flex-col gap-1.5 border-l-2 border-mid pl-[21px] group-hover/activity:border-mute">
      <a href={`${base}/commit/${sha}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-medium text-ink no-underline hover:underline">
        <span className="min-w-0 wrap-anywhere">{commit}</span><I icon={ArrowRight01Icon} size={14} className="text-mute" />
      </a>
      {runs.map(({ id, publisher, state }) => {
        const mark = state === 'success' ? 'done' : ['failure', 'timed_out', 'startup_failure'].includes(state) ? 'failed'
          : ['in_progress', 'queued', 'pending', 'waiting', 'requested'].includes(state) ? 'working' : 'stopped'
        return <a key={id} href={`${base}/runs/${id}`} target="_blank" rel="noopener noreferrer" className="flex flex-wrap items-center gap-1.5 text-caption text-mute no-underline hover:text-ink">
          <StatusMark mark={mark} label="" size={14} className={mark === 'done' ? 'text-pass' : undefined} />
          <span className="font-medium text-body first-letter:uppercase">{state.replaceAll('_', ' ')}</span>
          <span className="wrap-anywhere">· {publisher} · #{id}</span>
        </a>
      })}
      {partial && <span className="text-caption text-mute">Partial results · Open the commit for all checks.</span>}
    </div>
  </div>
}
