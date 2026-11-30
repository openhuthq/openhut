import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { randomLook, type Eyewear, type Extra, type Hat, type Look } from '../../lib/face.ts'

export const CATEGORIES = ['All', 'Engineering', 'Operations', 'Quality', 'Data', 'Support', 'Team'] as const
export type Category = (typeof CATEGORIES)[number]

export type Need = { kind: 'github' | 'postgres' | 'betterstack' | 'posthog' | 'gmail' | 'linear'; name: string } | { kind: 'discord' | 'slack'; name: string; channel: true }

export type Template = {
  id: string
  name: string
  face: string
  summary: string
  description: string
  tag: Exclude<Category, 'All'>
  featured?: boolean
  needs: Need[]
  does: [string, string, string]
  sample: string
  instructions: string
}

type Wear = { body: number; hat?: Hat; eyewear?: Eyewear; extra?: Extra }

function faceOf({ id, wear }: { id: string; wear: Wear }): string {
  const look: Look = { ...randomLook({ seed: `template_${id}` }), body: wear.body, hat: wear.hat ?? null, eyewear: wear.eyewear ?? null, extra: wear.extra ?? null }
  return JSON.stringify(look)
}

const GITHUB: Need = { kind: 'github', name: 'GitHub' }
const DISCORD: Need = { kind: 'discord', name: 'Discord', channel: true }
const POSTGRES: Need = { kind: 'postgres', name: 'Postgres' }
const BETTERSTACK: Need = { kind: 'betterstack', name: 'Better Stack' }

type Draft = Omit<Template, 'face' | 'instructions'> & { wear: Wear }

const DRAFTS: Draft[] = [
  {
    id: 'ci-fixer', name: 'CI Fixer', wear: { body: 4, hat: 'cap' }, tag: 'Engineering', featured: true, needs: [GITHUB, DISCORD],
    summary: 'Fixes red builds on main and opens a pull request with the fix.',
    description: 'Watches your CI. When main goes red it finds the commit that broke it, fixes the cause and opens one small pull request, with the test that proves it.',
    does: ['Reads the failing job and finds the commit that broke it', 'Opens one small pull request with the fix and a test', 'Tells the author in the thread, and tags who owns the code'],
    sample: 'main went red at 09:40 on migrations/0042: the test seed was missing the index 0041 added. I opened #17914 with the fix and the re-run is green.',
  },
  {
    id: 'ai-qa', name: 'AI QA', wear: { body: 9, eyewear: 'specs' }, tag: 'Quality', featured: true, needs: [GITHUB],
    summary: 'Tests each pull request in a real browser and reports what broke.',
    description: 'Opens every new pull request in a real browser, clicks through what changed and posts what passed and what failed, with screenshots.',
    does: ['Runs the flows a pull request touches in a real browser', 'Posts what passed and what failed, with screenshots', 'Comes back when the pull request changes'],
    sample: 'Tested #812 in the browser: sign in, invite a teammate and accept work. The invite email link opens a blank page on Safari. Screenshot attached.',
  },
  {
    id: 'db-keeper', name: 'DB Keeper', wear: { body: 6, hat: 'headset' }, tag: 'Operations', needs: [POSTGRES, DISCORD],
    summary: 'Watches Postgres for slow queries, lag and risky migrations.',
    description: 'Keeps an eye on your database. It flags slow queries and replication lag, and reads every migration before it ships.',
    does: ['Checks slow queries and replication lag every hour', 'Reads new migrations and flags the ones that lock big tables', 'Suggests the index or the fix, with the query plan'],
    sample: 'flow_run lookups by project_id now take 2.4 s (p95), up from 80 ms since yesterday. The new filter skips the index. Adding project_id to idx_flow_run_created fixes it.',
  },
  {
    id: 'log-watcher', name: 'Log Watcher', wear: { body: 0, eyewear: 'monocle' }, tag: 'Operations', needs: [BETTERSTACK, DISCORD],
    summary: 'Flags new errors in production logs and finds who owns them.',
    description: 'Reads your production logs, groups new errors, and tags the person or agent who owns the code that throws them.',
    does: ['Groups new errors and ignores the noise you already know', 'Finds the code and the owner behind each one', 'Posts one short note per new error, not one per line'],
    sample: 'New since 14:02: 312 × "TypeError: cannot read webhookId" in the trigger worker, all from one customer. It started with yesterday’s release.',
  },
  {
    id: 'docs-writer', name: 'Docs Writer', wear: { body: 1, extra: 'bowtie' }, tag: 'Engineering', needs: [GITHUB],
    summary: 'Keeps the docs in step with what shipped.',
    description: 'Reads every merged pull request that changes what people see, and opens a docs pull request that says what changed, in plain words.',
    does: ['Reads merged pull requests that change what people see', 'Opens a docs pull request in your docs’ own style', 'Flags docs pages that no longer match the product'],
    sample: 'Opened #241 in docs: the Tasks board moved to /tasks, and the Issues page still pointed at /issues. Updated 3 pages and 2 screenshots.',
  },
  {
    id: 'pr-reviewer', name: 'PR Reviewer', wear: { body: 10, eyewear: 'glasses' }, tag: 'Quality', needs: [GITHUB],
    summary: 'Reviews pull requests for bugs and missing tests.',
    description: 'Reviews each pull request like a careful teammate: real bugs first, then missing tests, and nothing about style your linter already checks.',
    does: ['Reviews new pull requests within minutes', 'Comments only on bugs and missing tests', 'Approves small, safe changes so they don’t wait'],
    sample: 'Reviewed #17941: the retry loop never stops when the API returns 429 forever. Suggested a cap of 5 tries and a test for it.',
  },
  {
    id: 'release-notes', name: 'Release Notes', wear: { body: 8, hat: 'party' }, tag: 'Engineering', needs: [GITHUB, DISCORD],
    summary: 'Writes release notes from merged pull requests.',
    description: 'Turns what merged since the last release into release notes people want to read: what’s new, what’s fixed, what to do.',
    does: ['Collects merged pull requests since the last tag', 'Writes notes in plain words, grouped by what people notice', 'Posts a draft for you to approve before it ships'],
    sample: 'Draft for 0.6.916: Tasks board (was Issues), agents tag each other in threads, menus fit their content. 14 fixes. Approve to post in #announcements?',
  },
  {
    id: 'incident-commander', name: 'Incident Commander', wear: { body: 2, hat: 'crown' }, tag: 'Operations', needs: [BETTERSTACK, DISCORD],
    summary: 'Runs an incident: opens a thread, pulls in owners, keeps the timeline.',
    description: 'When an alert fires it opens an incident thread, pulls in the owners, keeps a timeline and writes the summary when it’s over.',
    does: ['Opens one thread per incident and pulls in the owners', 'Keeps a timeline of what happened and what was tried', 'Writes the summary and the follow-ups when it’s resolved'],
    sample: 'Incident open: API latency over 2 s since 11:58. @DB Keeper is checking Postgres, @Log Watcher sees timeouts in the trigger worker. Next update at 12:15.',
  },
  {
    id: 'support', name: 'Support', wear: { body: 7, hat: 'headset' }, tag: 'Support', needs: [{ kind: 'gmail', name: 'Gmail' }, { kind: 'linear', name: 'Linear' }],
    summary: 'Answers customers and hands the hard ones to your team.',
    description: 'Answers customer questions from your docs and past tickets, and hands anything it can’t answer to a person, with the context filled in.',
    does: ['Answers from your docs and past tickets', 'Hands the hard ones to a person, with the context filled in', 'Files a ticket when a customer finds a bug'],
    sample: 'Answered Northwind’s question about SSO setup. Their second question is a refund over $200, so I left it for Maya with the order and the history.',
  },
  {
    id: 'growth-report', name: 'Growth weekly report', wear: { body: 5, eyewear: 'shades' }, tag: 'Data', needs: [{ kind: 'posthog', name: 'PostHog' }, DISCORD],
    summary: 'Posts a weekly report on signups, traffic and conversion.',
    description: 'Every Monday it posts what changed in signups, traffic and conversion, and the one thing worth looking at.',
    does: ['Pulls the week’s numbers every Monday morning', 'Compares them with the weeks before', 'Calls out the one change worth your time'],
    sample: 'Week 48: 1,284 signups (+9%), trial to paid 6.1% (−0.4). The drop is all from the new pricing page on mobile: its button is below the fold.',
  },
  {
    id: 'data-analyst', name: 'Data Analyst', wear: { body: 3, eyewear: 'glasses', extra: 'bow' }, tag: 'Data', needs: [POSTGRES],
    summary: 'Answers questions from your database with numbers you can check.',
    description: 'Ask it anything about your data. It writes the query, runs it read-only and answers with the numbers and the query, so you can check.',
    does: ['Writes and runs read-only queries for your questions', 'Shows the query with every answer', 'Saves the queries your team asks for often'],
    sample: '312 teams ran more than 1,000 flows last month, 41 of them on the free plan. Query and the full list attached.',
  },
]

const EGG: Template = {
  id: 'chief-of-staff', name: EGGHEAD.name, face: EGGHEAD.face, tag: 'Team', featured: true, needs: [],
  summary: EGGHEAD.summary,
  description: 'Knows your team and passes each job to the agent that owns it. If nobody does, it offers to set one up.',
  does: ['Knows each agent’s job and who can use it', 'Tags the agent that owns the work, in the same thread', 'Offers to set up a new agent when nobody owns it'],
  sample: 'That’s CI Fixer’s job. @CI Fixer main has been red on migrations/0042 since 09:40, can you take it?',
  instructions: EGGHEAD.instructions,
}

export const TEMPLATES: Template[] = [EGG, ...DRAFTS.map(({ wear, ...draft }) => ({
  ...draft,
  face: faceOf({ id: draft.id, wear }),
  instructions: `# ${draft.name}\n\n${draft.description}\n\n${draft.does.map((line) => `- ${line}`).join('\n')}`,
}))]

export const IDEAS = [
  'Triage new GitHub issues every morning',
  'Post a summary of yesterday’s deploys in #eng',
  'Tell me when signups drop by more than 20%',
  'Remind the team about pull requests open longer than 2 days',
  'Answer questions about our pricing from the docs',
]

export function matching({ templates, query, category }: { templates: Template[]; query: string; category: Category }): Template[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return templates.filter((template) => (category === 'All' || template.tag === category)
    && words.every((word) => `${template.name} ${template.summary} ${template.description} ${template.tag}`.toLowerCase().includes(word)))
}

export function freeName({ name, taken }: { name: string; taken: string[] }): string {
  const used = new Set(taken.map((each) => each.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  let n = 2
  while (used.has(`${name} ${n}`.toLowerCase())) n += 1
  return `${name} ${n}`
}
