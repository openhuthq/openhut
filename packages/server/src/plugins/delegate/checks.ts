import * as z from 'zod'
import { CheckTarget, type CheckReport } from '@openhut/common/threads/delegation.ts'
import { config } from '../../server/platform/config.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { guardedFetch } from '../../server/platform/network.ts'
import { github } from '../github/broker.ts'

const CHECKS = { strix: 'Strix', decepticon: 'Decepticon' } as const
const PAGE_SIZE = 100
const MAX_PAGES = 5
const MAX_RESULTS = 20
const Page = z.object({
  total_count: z.number().int().nonnegative(),
  check_runs: z.array(z.object({
    id: z.number().int().positive(),
    head_sha: z.string(),
    name: z.string(),
    app: z.object({ slug: z.string().nullish() }).nullish(),
    status: z.string().max(40).regex(/^[a-z_]+$/),
    conclusion: z.string().max(40).regex(/^[a-z_]+$/).nullish(),
  })),
})

export async function readChecks({ botId, to, repo, sha }: { botId: string; to: keyof typeof CHECKS; repo: string; sha: string }): Promise<string | CheckReport> {
  const name = CHECKS[to]
  if (!CheckTarget.safeParse({ repo, sha }).success) {
    return 'Give repo as OWNER/REPO and sha as a full 40-character GitHub commit SHA.'
  }
  const token = await github.gitToken({ botId, repo })
  const path = `${config.githubApi}/repos/${repo}/commits/${sha}/check-runs`
  const results: CheckReport['runs'] = []
  let more = false
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await guardedFetch(`${path}?filter=latest&per_page=${PAGE_SIZE}&page=${page}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'openhut', authorization: `Bearer ${token}` },
      redirect: 'error',
    })
    if (!res.ok) throw new HttpError(502, `GitHub answered ${res.status} while reading checks for ${repo}@${sha}. Check the commit and the bot's GitHub access.`)
    const data = Page.parse(await res.json())
    for (const run of data.check_runs) {
      if (run.head_sha.toLowerCase() !== sha.toLowerCase()) continue
      // A workflow can choose its own job name. Report the publisher separately.
      const publisher = run.app?.slug?.toLowerCase()
      if (publisher !== to && run.name.trim().toLowerCase().split(/[\s/:_-]+/, 1)[0] !== to) continue
      const source = publisher && /^[a-z0-9-]{1,100}$/.test(publisher) ? publisher : 'unknown publisher'
      const state = run.status === 'completed' ? run.conclusion ?? 'no_conclusion' : run.status
      results.push({ id: run.id, publisher: source, state })
    }
    more = page * PAGE_SIZE < data.total_count
    if (!more || results.length > MAX_RESULTS) break
  }
  return { name, repo, sha, checkedAt: new Date().toISOString(), runs: results.slice(0, MAX_RESULTS), partial: more || results.length > MAX_RESULTS }
}

export function checkText({ name, repo, sha, runs, partial }: CheckReport): string {
  const heading = `**${name}** · [${repo}@${sha.slice(0, 8)}](https://github.com/${repo}/commit/${sha})`
  const lines = runs.map(run => `- [Check #${run.id}](https://github.com/${repo}/runs/${run.id}) · ${run.publisher} · ${run.state.replaceAll('_', ' ')}`)
  if (!lines.length) lines.push('No matching GitHub check found. The scan status is unknown.')
  if (partial) lines.push('Partial results. See the commit on GitHub for all checks.')
  return [heading, ...lines].join('\n')
}
