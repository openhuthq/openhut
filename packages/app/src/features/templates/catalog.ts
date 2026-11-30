import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { randomLook, type Eyewear, type Extra, type Hat, type Look } from '../../lib/face.ts'

export const CATEGORIES = ['All', 'Engineering', 'Operations', 'Quality', 'Data', 'Support', 'Team'] as const
export type Category = (typeof CATEGORIES)[number]

export type Need = { kind: 'github' | 'postgres' | 'betterstack' | 'posthog' | 'gmail' | 'linear'; name: string }

export type Example = { ask: string; answer: string }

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
  examples: Example[]
  instructions: string
}

type Wear = { body: number; hat?: Hat; eyewear?: Eyewear; extra?: Extra }

function faceOf({ id, wear }: { id: string; wear: Wear }): string {
  const look: Look = { ...randomLook({ seed: `template_${id}` }), body: wear.body, hat: wear.hat ?? null, eyewear: wear.eyewear ?? null, extra: wear.extra ?? null }
  return JSON.stringify(look)
}

const GITHUB: Need = { kind: 'github', name: 'GitHub' }
const POSTGRES: Need = { kind: 'postgres', name: 'Postgres' }
const BETTERSTACK: Need = { kind: 'betterstack', name: 'Better Stack' }

type Draft = Omit<Template, 'face' | 'instructions' | 'examples'> & { wear: Wear }

const DRAFTS: Draft[] = [
  {
    id: 'ci-fixer', name: 'CI Fixer', wear: { body: 4, hat: 'cap' }, tag: 'Engineering', featured: true, needs: [GITHUB],
    summary: 'Keeps main green and fixes what breaks it.',
    description: 'Watches your CI. When main goes red it finds the commit that broke it, fixes the cause and opens one small pull request, with the test that proves it.',
    does: ['Reads the failing job and finds the commit that broke it', 'Opens one small pull request with the fix and a test', 'Tells the author in the thread, and tags who owns the code'],
    sample: 'main went red at 09:40 on migrations/0042: the test seed was missing the index 0041 added. I opened #17914 with the fix and the re-run is green.',
  },
  {
    id: 'ai-qa', name: 'AI QA', wear: { body: 9, eyewear: 'specs' }, tag: 'Quality', featured: true, needs: [GITHUB],
    summary: 'Every pull request tested in a real browser.',
    description: 'Opens every new pull request in a real browser, clicks through what changed and posts what passed and what failed, with screenshots.',
    does: ['Runs the flows a pull request touches in a real browser', 'Posts what passed and what failed, with screenshots', 'Comes back when the pull request changes'],
    sample: 'Tested #812 in the browser: sign in, invite a teammate and accept work. The invite email link opens a blank page on Safari. Screenshot attached.',
  },
  {
    id: 'db-keeper', name: 'DB Keeper', wear: { body: 6, hat: 'headset' }, tag: 'Operations', needs: [POSTGRES],
    summary: 'Your database stays fast and healthy.',
    description: 'Keeps an eye on your database. It flags slow queries and replication lag, and reads every migration before it ships.',
    does: ['Checks slow queries and replication lag every hour', 'Reads new migrations and flags the ones that lock big tables', 'Suggests the index or the fix, with the query plan'],
    sample: 'flow_run lookups by project_id now take 2.4 s (p95), up from 80 ms since yesterday. The new filter skips the index. Adding project_id to idx_flow_run_created fixes it.',
  },
  {
    id: 'log-watcher', name: 'Log Watcher', wear: { body: 0, eyewear: 'monocle' }, tag: 'Operations', needs: [BETTERSTACK],
    summary: 'Catches production errors before customers do.',
    description: 'Reads your production logs, groups new errors, and tags the person or agent who owns the code that throws them.',
    does: ['Groups new errors and ignores the noise you already know', 'Finds the code and the owner behind each one', 'Posts one short note per new error, not one per line'],
    sample: 'New since 14:02: 312 × "TypeError: cannot read webhookId" in the trigger worker, all from one customer. It started with yesterday’s release.',
  },
  {
    id: 'docs-writer', name: 'Docs Writer', wear: { body: 1, extra: 'bowtie' }, tag: 'Engineering', needs: [GITHUB],
    summary: 'Docs that match what you shipped.',
    description: 'Reads every merged pull request that changes what people see, and opens a docs pull request that says what changed, in plain words.',
    does: ['Reads merged pull requests that change what people see', 'Opens a docs pull request in your docs’ own style', 'Flags docs pages that no longer match the product'],
    sample: 'Opened #241 in docs: the Tasks board moved to /tasks, and the Issues page still pointed at /issues. Updated 3 pages and 2 screenshots.',
  },
  {
    id: 'pr-reviewer', name: 'PR Reviewer', wear: { body: 10, eyewear: 'glasses' }, tag: 'Quality', needs: [GITHUB],
    summary: 'Catches bugs before they merge.',
    description: 'Reviews each pull request like a careful teammate: real bugs first, then missing tests, and nothing about style your linter already checks.',
    does: ['Reviews new pull requests within minutes', 'Comments only on bugs and missing tests', 'Approves small, safe changes so they don’t wait'],
    sample: 'Reviewed #17941: the retry loop never stops when the API returns 429 forever. Suggested a cap of 5 tries and a test for it.',
  },
  {
    id: 'release-notes', name: 'Release Notes', wear: { body: 8, hat: 'party' }, tag: 'Engineering', needs: [GITHUB],
    summary: 'Release notes for every release.',
    description: 'Turns what merged since the last release into release notes people want to read: what’s new, what’s fixed, what to do.',
    does: ['Collects merged pull requests since the last tag', 'Writes notes in plain words, grouped by what people notice', 'Posts a draft for you to approve before it ships'],
    sample: 'Draft for 0.6.916: Tasks board (was Issues), agents tag each other in threads, menus fit their content. 14 fixes. Approve to post in #announcements?',
  },
  {
    id: 'incident-commander', name: 'Incident Commander', wear: { body: 2, hat: 'crown' }, tag: 'Operations', needs: [BETTERSTACK],
    summary: 'Incidents handled calmly, with one clear timeline.',
    description: 'When an alert fires it opens an incident thread, pulls in the owners, keeps a timeline and writes the summary when it’s over.',
    does: ['Opens one thread per incident and pulls in the owners', 'Keeps a timeline of what happened and what was tried', 'Writes the summary and the follow-ups when it’s resolved'],
    sample: 'Incident open: API latency over 2 s since 11:58. @DB Keeper is checking Postgres, @Log Watcher sees timeouts in the trigger worker. Next update at 12:15.',
  },
  {
    id: 'support', name: 'Support', wear: { body: 7, hat: 'headset' }, tag: 'Support', needs: [{ kind: 'gmail', name: 'Gmail' }, { kind: 'linear', name: 'Linear' }],
    summary: 'Customers answered fast. Hard cases go to your team.',
    description: 'Answers customer questions from your docs and past tickets, and hands anything it can’t answer to a person, with the context filled in.',
    does: ['Answers from your docs and past tickets', 'Hands the hard ones to a person, with the context filled in', 'Files a ticket when a customer finds a bug'],
    sample: 'Answered Northwind’s question about SSO setup. Their second question is a refund over $200, so I left it for Maya with the order and the history.',
  },
  {
    id: 'growth-report', name: 'Growth weekly report', wear: { body: 5, eyewear: 'shades' }, tag: 'Data', needs: [{ kind: 'posthog', name: 'PostHog' }],
    summary: 'Your growth numbers every Monday.',
    description: 'Every Monday it posts what changed in signups, traffic and conversion, and the one thing worth looking at.',
    does: ['Pulls the week’s numbers every Monday morning', 'Compares them with the weeks before', 'Calls out the one change worth your time'],
    sample: 'Week 48: 1,284 signups (+9%), trial to paid 6.1% (−0.4). The drop is all from the new pricing page on mobile: its button is below the fold.',
  },
  {
    id: 'data-analyst', name: 'Data Analyst', wear: { body: 3, eyewear: 'glasses', extra: 'bow' }, tag: 'Data', needs: [POSTGRES],
    summary: 'Answers from your data, with numbers you can check.',
    description: 'Ask it anything about your data. It writes the query, runs it read-only and answers with the numbers and the query, so you can check.',
    does: ['Writes and runs read-only queries for your questions', 'Shows the query with every answer', 'Saves the queries your team asks for often'],
    sample: '312 teams ran more than 1,000 flows last month, 41 of them on the free plan. Query and the full list attached.',
  },
]

const EXAMPLES: Record<string, Example[]> = {
  'chief-of-staff': [
    { ask: 'Can someone fix the CI on main?', answer: 'That’s CI Fixer’s job. @CI Fixer main is red on migrations/0042 since 09:40, can you take it?' },
    { ask: 'Who can tell me why signups dropped this week?', answer: 'Growth tracks signups. @Growth can you compare this week with last and say what changed?' },
  ],
  'ci-fixer': [
    { ask: 'Why is main red?', answer: 'The test seed is missing the index that migration 0041 added. I opened #17914 with the fix, and the re-run is green.' },
    { ask: 'Is the e2e suite flaky or broken?', answer: 'Flaky. invite-accept failed 3 of the last 40 runs, always on a slow email step. I raised its timeout in #17920.' },
  ],
  'ai-qa': [
    { ask: 'Can you test #812 before we merge?', answer: 'Done. Sign in and invite work. The invite link opens a blank page on Safari. Screenshot is on the pull request.' },
    { ask: 'Did the new checkout page break anything?', answer: 'Card payments work. Apple Pay doesn’t show on mobile Safari. I left the steps on #830.' },
  ],
  'db-keeper': [
    { ask: 'Why is the runs page slow?', answer: 'Lookups by project_id take 2.4 s since yesterday. The new filter skips the index. Adding project_id to it fixes it.' },
    { ask: 'Is migration 0043 safe to ship?', answer: 'It locks flow_run for about 4 minutes. Create the index concurrently instead. I left the change on the pull request.' },
  ],
  'log-watcher': [
    { ask: 'Anything new in production today?', answer: 'One new error since 11:20: webhook retries fail with 413 on payloads over 1 MB. 37 customers hit it. Owner is the webhooks team.' },
    { ask: 'Are these 500s real or noise?', answer: 'Noise. They’re from one customer with a revoked API key. Nothing else changed.' },
  ],
  'docs-writer': [
    { ask: 'Do the docs cover the new Tasks board?', answer: 'Not yet. I wrote the page with two screenshots and opened #18002 for review.' },
    { ask: 'Which screenshots are out of date?', answer: 'Six, all on the builder pages since 0.94. I retook them and opened one pull request.' },
  ],
  'pr-reviewer': [
    { ask: 'Can you review #845?', answer: 'One bug: the retry loop never stops when the token expires. No test covers it. I left the fix as a suggestion.' },
    { ask: 'Is #851 ready to merge?', answer: 'Yes. Tests cover the new path and nothing else changed. Approved.' },
  ],
  'release-notes': [
    { ask: 'Write the notes for 0.95', answer: 'Done: 4 features, 11 fixes, one breaking change in webhooks. Draft is in the thread for you to check.' },
    { ask: 'What changed for customers this week?', answer: 'Faster flow runs, a new Gmail trigger and a fix for broken invites. Short version is ready to post.' },
  ],
  'incident-commander': [
    { ask: 'The API is down, help', answer: 'Started the incident thread and tagged the on-call. Errors began at 14:02 after the deploy. Rolling back is the fastest fix.' },
    { ask: 'Write the summary for yesterday’s outage', answer: 'Done. 23 minutes down, caused by a full disk on the queue. Three follow-ups, each with an owner.' },
  ],
  'support': [
    { ask: 'A customer can’t log in after a password reset', answer: 'Their reset link expired. I sent a new one and they’re in. I logged it so we can see if it repeats.' },
    { ask: 'Anything I need to answer myself?', answer: 'Two. A refund over $500 and a question about a custom contract. Both are drafted for you.' },
  ],
  'growth-report': [
    { ask: 'How did we do this week?', answer: 'Signups up 12%, mostly from the new template pages. Activation is flat at 41%.' },
    { ask: 'Why did signups drop on Tuesday?', answer: 'The Google sign-in button failed for 3 hours after a deploy. It’s fixed, and Wednesday recovered.' },
  ],
  'data-analyst': [
    { ask: 'How many teams used webhooks last month?', answer: '1,284 teams, up from 1,102. Here’s the query so you can check it.' },
    { ask: 'Which plan churns the most?', answer: 'Monthly Pro, at 6.1%. Most leave in the first 30 days. Query and chart are in the thread.' },
  ],
}

const EGG: Template = {
  id: 'chief-of-staff', name: EGGHEAD.name, face: EGGHEAD.face, tag: 'Team', featured: true, needs: [],
  summary: EGGHEAD.summary,
  description: 'Knows your team and passes each job to the agent that owns it. If nobody does, it offers to set one up.',
  does: ['Knows each agent’s job and who can use it', 'Tags the agent that owns the work, in the same thread', 'Offers to set up a new agent when nobody owns it'],
  sample: 'That’s CI Fixer’s job. @CI Fixer main has been red on migrations/0042 since 09:40, can you take it?',
  examples: EXAMPLES['chief-of-staff'] ?? [],
  instructions: EGGHEAD.instructions,
}

export const TEMPLATES: Template[] = [EGG, ...DRAFTS.map(({ wear, ...draft }) => ({
  ...draft,
  face: faceOf({ id: draft.id, wear }),
  examples: EXAMPLES[draft.id] ?? [],
  instructions: `# ${draft.name}\n\n${draft.description}\n\n${draft.does.map((line) => `- ${line}`).join('\n')}`,
}))]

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
