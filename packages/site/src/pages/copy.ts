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
    h1: 'Engineering that runs itself',
    sub: 'Hand off the jobs that never end: a broken main, the review queue, the new error at 3am. They work in GitHub and your team chat, on your own server.',
    menu: [['ci-fixer', 'Fixes what breaks main'], ['pr-reviewer', 'Catches bugs before they merge'], ['ai-qa', 'Tests every PR in a browser'], ['incident-commander', 'Runs incidents with one timeline'], ['log-watcher', 'Spots new errors in production']],
  },
  {
    slug: 'sales-marketing', name: 'Sales & marketing', lower: 'sales and marketing', categories: ['GTM'], channel: 'sales',
    h1: 'A pipeline that fills itself',
    sub: 'Every lead researched, every call prepared, every CRM field current. Nothing goes out until you approve it.',
    menu: [['lead-researcher', 'Researches every new lead'], ['outbound-writer', 'Drafts personal first emails'], ['meeting-prep', 'A brief before every sales call'], ['competitor-watch', 'Tracks prices and launches'], ['growth-report', 'Growth numbers every Monday']],
  },
  {
    slug: 'support', name: 'Support', lower: 'support', categories: ['Support'], channel: 'support',
    h1: 'Support that never sleeps',
    sub: 'Customers answered from your docs, every ticket routed and every bug report turned into an issue engineers can act on.',
    menu: [['support', 'Answers from your docs'], ['ticket-triage', 'Tags and routes every ticket'], ['help-center-writer', 'Writes articles from real questions'], ['customer-health', 'Flags accounts at risk, and why'], ['escalation-helper', 'Turns bug reports into clear issues']],
  },
  {
    slug: 'product-ops', name: 'Product & ops', lower: 'product and ops', categories: ['Product', 'Team'], channel: 'ops',
    h1: 'Operations on autopilot',
    sub: 'What customers ask for, counted. Release notes, written. Yesterday’s work in one post, without chasing anyone.',
    menu: [['data-analyst', 'Answers from your data'], ['feedback-synthesizer', 'Counts what customers ask for'], ['release-notes', 'Notes from what you merged'], ['standup-summary', 'Yesterday’s work in one post'], ['egghead', 'Answers for the team, asking the right agent']],
  },
]
