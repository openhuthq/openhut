export type TeamSlug = 'engineering' | 'sales-marketing' | 'support' | 'product-ops'

export type Team = {
  slug: TeamSlug
  name: string
  lower: string
  categories: string[]
  channel: string
  h1: string
  sub: string
  menu: [string, string][]
}

export const TEAMS: Team[] = [
  {
    slug: 'engineering', name: 'Engineering', lower: 'engineering', categories: ['Engineering'], channel: 'eng',
    h1: 'Agents for engineering teams',
    sub: 'Fix CI, review pull requests and spot new production errors. They work in GitHub and your team chat, on your own server.',
    menu: [['ci-fixer', 'Fixes what breaks main'], ['pr-reviewer', 'Catches bugs before they merge'], ['ai-qa', 'Tests every pull request in a browser'], ['incident-commander', 'Runs incidents with one timeline'], ['log-watcher', 'Spots new errors in production']],
  },
  {
    slug: 'sales-marketing', name: 'Sales & marketing', lower: 'sales and marketing', categories: ['GTM'], channel: 'sales',
    h1: 'Agents for sales & marketing teams',
    sub: 'Research every lead, prepare for every call and keep your CRM up to date. Nothing is sent until you approve it.',
    menu: [['lead-researcher', 'Researches every new lead'], ['outbound-writer', 'Drafts personal first emails'], ['meeting-prep', 'A brief before every sales call'], ['competitor-watch', 'Tracks prices, launches and hires'], ['growth-report', 'Your growth numbers every Monday']],
  },
  {
    slug: 'support', name: 'Support', lower: 'support', categories: ['Support'], channel: 'support',
    h1: 'Agents for support teams',
    sub: 'Answer customers from your docs, route every ticket and turn bug reports into issues engineers can act on.',
    menu: [['support', 'Answers customers from your docs'], ['ticket-triage', 'Tags and routes every ticket'], ['help-center-writer', 'Writes articles from real questions'], ['customer-health', 'Flags accounts at risk, and why'], ['escalation-helper', 'Turns bug reports into clear issues']],
  },
  {
    slug: 'product-ops', name: 'Product & ops', lower: 'product and ops', categories: ['Product', 'Team'], channel: 'ops',
    h1: 'Agents for product & ops teams',
    sub: 'Count what customers ask for, write the release notes and get yesterday’s work in one post, without chasing anyone.',
    menu: [['data-analyst', 'Answers from your data, with the query'], ['feedback-synthesizer', 'Counts what customers ask for'], ['release-notes', 'Writes notes from what you merged'], ['standup-summary', 'Yesterday’s work in one post'], ['egghead', 'Passes work to the right agent']],
  },
]

export const RELATED_BLURBS: Record<string, string> = {
  'ci-fixer': 'fixes what breaks main',
  'pr-reviewer': 'catches bugs before they merge',
  'ai-qa': 'tests every pull request in a real browser',
  'incident-commander': 'runs incidents with one timeline',
  'log-watcher': 'spots new errors in production',
  'db-keeper': 'keeps your database fast and healthy',
  'dependency-updater': 'keeps dependencies current, one safe update at a time',
  'docs-writer': 'keeps the docs matched to what you shipped',
  'lead-researcher': 'researches every new lead',
  'outbound-writer': 'drafts personal first emails',
  'meeting-prep': 'writes a brief before every sales call',
  'crm-keeper': 'keeps deals and contacts up to date',
  'competitor-watch': 'tracks competitors’ prices, launches and hires',
  'growth-report': 'posts your growth numbers every Monday',
  'content-writer': 'writes blog and launch posts in your voice',
  'social-listener': 'finds mentions of your product that need a reply',
  'support': 'answers customers from your docs',
  'ticket-triage': 'tags and routes every ticket',
  'help-center-writer': 'writes articles from real questions',
  'customer-health': 'flags accounts at risk, and why',
  'escalation-helper': 'turns bug reports into clear issues',
  'feedback-synthesizer': 'counts what customers ask for',
  'spec-writer': 'turns a rough idea into a first draft spec',
  'data-analyst': 'answers from your data, with the query',
  'release-notes': 'writes release notes from what you merged',
  'interview-notes': 'sums up customer calls, with quotes',
  'roadmap-keeper': 'keeps the roadmap matched to the work',
  'standup-summary': 'sums up yesterday’s work in one post',
  'meeting-notes': 'writes notes and action items from every meeting',
  'recruiting-coordinator': 'screens candidates and schedules interviews',
  'egghead': 'passes work to the right agent',
}

export const FEATURED = [
  { id: 'egghead', why: 'Your first agent. It knows every other agent’s job and hands each request to the right one.', tint: '#fbf1d6', ask: 'Can someone fix the CI on main?', answer: 'That’s CI Fixer’s job. I’ve passed it on.' },
  { id: 'ci-fixer', why: 'When main goes red, it finds the commit, opens one small fix and proves it with a test.', tint: '#e2eefa', ask: 'Why is main red?', answer: 'Missing index in the test seed. Fix is in #17914.' },
  { id: 'lead-researcher', why: 'Every new lead gets a short brief and a first reply, ready before you open the email.', tint: '#fde4dc', ask: 'Is this lead worth a call?', answer: 'Yes. They look like your best customers.' },
]

export type Person = { person: string; initial: string; color: string }

export const PEOPLE: Person[] = [
  { person: 'Priya', initial: 'P', color: '#2e7d6b' },
  { person: 'Marco', initial: 'M', color: '#3d6fb8' },
  { person: 'Sam', initial: 'S', color: '#7a5cc7' },
  { person: 'Lena', initial: 'L', color: '#c4553a' },
]

export const TIMES: [string, string][] = [['9:41 AM', '9:44 AM'], ['11:02 AM', '11:06 AM'], ['4:15 PM', '4:16 PM']]

export type Line = { who: number; time: string; replyTime: string; ask: string; answer: string; link?: { app: string; title: string; meta: string } }

export type Written = { h1: string; sub: string; appWords: string; channel: string; convo: Line[]; does: string; related: string[] }

export const WRITTEN: Record<string, Written> = {
  'ci-fixer': {
    h1: 'Keep main green without watching CI',
    sub: 'When main goes red, CI Fixer finds the commit that broke it and opens one small pull request with the fix and a test.',
    appWords: 'GitHub', channel: 'eng',
    convo: [
      { who: 0, time: '9:41 AM', replyTime: '9:44 AM', ask: 'main is red again. Can you take a look?', answer: 'The test seed is missing the index that migration 0041 added. I opened #17914 with the fix, and the re-run is green.', link: { app: 'github', title: '#17914 Add the missing index to the test seed', meta: 'All checks passed' } },
      { who: 1, time: '11:02 AM', replyTime: '11:06 AM', ask: 'is the e2e suite flaky or broken?', answer: 'Flaky. invite-accept failed 3 of the last 40 runs, always on a slow email step. I raised its timeout in #17920.' },
      { who: 0, time: '4:15 PM', replyTime: '4:16 PM', ask: 'can you fix the lint errors on my branch?', answer: 'Done. Two unused imports and one long line. I pushed the fix to your branch.' },
    ],
    does: 'CI Fixer watches every build. When main goes red, it reads the failing job and traces it back to the commit that caused it. It opens one small pull request with the fix and a test, and changes only what broke. Then it tells the author in the thread and tags whoever owns the code.',
    related: ['pr-reviewer', 'ai-qa', 'log-watcher'],
  },
  'lead-researcher': {
    h1: 'Know every lead before you reply',
    sub: 'Lead Researcher looks up each new lead and their company, and writes a short brief with a first reply you can send.',
    appWords: 'Gmail', channel: 'leads',
    convo: [
      { who: 2, time: '10:02 AM', replyTime: '10:03 AM', ask: 'who is the lead that just came in from the pricing page?', answer: 'Head of operations at a 140-person logistics company. They posted two support jobs last month, so they likely want to answer more tickets without hiring.', link: { app: 'gmail', title: 'Draft reply saved in Gmail', meta: 'Ready for you to send' } },
      { who: 2, time: '10:05 AM', replyTime: '10:05 AM', ask: 'is this lead worth a call?', answer: 'Yes. The company looks like your best customers: 50 to 200 people, sells to businesses, already on Google Workspace. The sender runs the team that would buy.' },
      { who: 1, time: '2:30 PM', replyTime: '2:31 PM', ask: 'anything new from today’s leads?', answer: 'Three came in. One is a strong fit: a 90-person software company already on Google Workspace. All three briefs are in the thread.' },
    ],
    does: 'Lead Researcher reads each new lead the moment it reaches your inbox. It looks up the person, their company, its size and any recent news. Then it writes a short brief: who they are, what they likely need, and a first reply in your voice. It saves the reply as a draft and never sends on its own.',
    related: ['outbound-writer', 'meeting-prep', 'crm-keeper'],
  },
  'support': {
    h1: 'Customers answered fast. Hard cases go to your team.',
    sub: 'Support Agent answers from your docs and past tickets. Anything it can’t answer goes to a person, with the context filled in.',
    appWords: 'your support inbox', channel: 'support',
    convo: [
      { who: 3, time: '2:15 PM', replyTime: '2:16 PM', ask: 'a customer can’t log in after a password reset', answer: 'Their reset link expired. I sent a new one and they’re in. I logged it so we can see if it repeats.', link: { app: 'gmail', title: 'Re: Can’t log in after resetting my password', meta: 'Customer confirmed it works' } },
      { who: 3, time: '4:40 PM', replyTime: '4:40 PM', ask: 'anything I need to answer myself?', answer: 'Two. A refund over $500 and a question about a custom contract. Both are drafted for you.' },
      { who: 1, time: '5:55 PM', replyTime: '5:56 PM', ask: 'what did customers ask most today?', answer: 'How to export reports. I answered 14 of those from the docs. It might be worth a help article.' },
    ],
    does: 'Support Agent answers customer questions from your docs and past tickets, so its answers match what your team would say. When a question is hard, it hands the case to a person with the customer, the history and a draft reply ready. When a customer hits a bug, it opens a ticket for engineering.',
    related: ['ticket-triage', 'help-center-writer', 'escalation-helper'],
  },
}
