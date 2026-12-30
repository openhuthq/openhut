import * as z from 'zod'
import type { Checks } from '@openhut/common/threads/progress.ts'
import { github } from '../github/broker.ts'
import { config } from '../../server/platform/config.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { guardedFetch } from '../../server/platform/network.ts'
import { progressService, type PrCheck } from './service.ts'
import { orgScope } from '../../server/platform/org-scope.ts'

const TICK_MS = 60_000
const FLOOR = 500
const Pull = z.object({ state: z.enum(['open', 'closed']), merged: z.boolean().nullish(), merged_at: z.string().nullish(), title: z.string(), head: z.object({ sha: z.string() }) })
const Runs = z.object({ check_runs: z.array(z.object({ status: z.string(), conclusion: z.string().nullish() })) })
const Status = z.object({ state: z.string(), total_count: z.number() })
const FAILED = new Set(['failure', 'error', 'timed_out', 'cancelled', 'action_required', 'startup_failure'])
const budget = { remaining: Infinity, reset: 0 }

type Answer = { status: number; etag: string | null; body: unknown }

export function checksOf(runs: z.infer<typeof Runs>['check_runs']): Checks {
  if (!runs.length) return null
  if (runs.some((run) => run.conclusion && FAILED.has(run.conclusion))) return 'failing'
  if (runs.some((run) => run.status !== 'completed')) return 'pending'
  return 'passing'
}

async function get({ path, token, etag }: { path: string; token: string; etag?: string | null }): Promise<Answer> {
  const res = await guardedFetch(`${config.githubApi}${path}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'openhut', authorization: `Bearer ${token}`, ...etag && { 'if-none-match': etag } } })
  const remaining = res.headers.get('x-ratelimit-remaining')
  if (remaining !== null) Object.assign(budget, { remaining: Number(remaining), reset: Number(res.headers.get('x-ratelimit-reset') ?? 0) * 1000 })
  return { status: res.status, etag: res.headers.get('etag'), body: res.ok ? await res.json() : await res.text() }
}

async function checksAt({ repo, head, token }: { repo: string; head: string; token: string }): Promise<Checks | undefined> {
  const commit = `/repos/${repo}/commits/${head}`
  const [runs, status] = await Promise.all([get({ path: `${commit}/check-runs?per_page=100`, token }), get({ path: `${commit}/status`, token })])
  if (runs.status !== 200) return undefined
  // Vercel, Netlify and CircleCI report a commit status, not a check run. A GitHub app made before we asked for them gets a 403 here.
  const { state, total_count } = status.status === 200 ? Status.parse(status.body) : { state: '', total_count: 0 }
  return checksOf([...Runs.parse(runs.body).check_runs, ...total_count ? [{ status: state === 'pending' ? 'in_progress' : 'completed', conclusion: state }] : []])
}

const lowOnBudget = (): boolean => budget.remaining < FLOOR && Date.now() < budget.reset

export const prWatch = {
  async round(): Promise<{ checked: number; moved: number; failed: number; remaining: number; ms: number } | undefined> {
    const started = Date.now()
    if (!github.app() || lowOnBudget()) return undefined
    const rows = await progressService.watched()
    if (!rows.length) return undefined
    const tokens = new Map<string, Promise<{ token: string } | { error: string }>>()
    let [checked, moved, failed] = [0, 0, 0]
    for (const row of rows) {
      if (lowOnBudget()) break
      checked++
      const fail = async ({ terminal, error }: { terminal: boolean; error: string }) => {
        failed++
        const fails = await progressService.failed({ threadId: row.thread_id, url: row.url, terminal })
        if (fails === 1 || terminal) log.warn({ event: 'progress.pr_check_failed', agent: row.agent_id, thread: row.thread_id, repo: row.repo, pr: row.number, terminal, error })
      }
      try {
        if (!tokens.has(row.agent_id)) tokens.set(row.agent_id, github.gitToken({ botId: row.agent_id }).then((token) => ({ token }), (err: unknown) => ({ error: messageOf(err) })))
        const access = await tokens.get(row.agent_id)!
        if ('error' in access) {
          await fail({ terminal: true, error: access.error })
          continue
        }
        const { token } = access
        const answer = await get({ path: `/repos/${row.repo}/pulls/${row.number}`, token, etag: row.etag })
        let next: PrCheck
        if (answer.status === 404 || answer.status === 410) next = { state: 'gone' }
        else if (answer.status === 403) {
          await fail({ terminal: true, error: String(answer.body).slice(0, 200) })
          continue
        } else if (answer.status === 304) {
          next = { state: 'open', ...row.head && { checks: await checksAt({ repo: row.repo ?? '', head: row.head, token }) } }
        } else if (answer.status === 200) {
          const pull = Pull.parse(answer.body)
          const state = pull.merged || pull.merged_at ? 'merged' : pull.state
          next = { state, title: pull.title.slice(0, 300), head: pull.head.sha, etag: answer.etag, mergedAt: pull.merged_at ?? null, ...state === 'open' && { checks: await checksAt({ repo: row.repo ?? '', head: pull.head.sha, token }) } }
        } else {
          await fail({ terminal: false, error: `GitHub answered ${answer.status}` })
          continue
        }
        if (await progressService.checked({ threadId: row.thread_id, url: row.url, next })) moved++
      } catch (err) {
        await fail({ terminal: false, error: messageOf(err) })
      }
    }
    const result = { checked, moved, failed, remaining: Number.isFinite(budget.remaining) ? budget.remaining : -1, ms: Date.now() - started }
    log.info({ event: 'progress.pr_round', ...result })
    return result
  },

  start(): void {
    setInterval(() => void orgScope.each(() => prWatch.round()).catch((err: unknown) => log.warn({ event: 'progress.pr_round_failed', error: messageOf(err) })), TICK_MS).unref()
  },

  resetBudget(): void {
    Object.assign(budget, { remaining: Infinity, reset: 0 })
  },
}
