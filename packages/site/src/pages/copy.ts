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
    menu: [['ci-fixer', 'Fixes what breaks main'], ['pr-reviewer', 'Catches bugs before they merge'], ['ai-qa', 'Tests every PR in a browser'], ['incident-commander', 'Runs incidents with one timeline'], ['log-watcher', 'Spots new errors in production']],
  },
  {
    slug: 'sales-marketing', name: 'Sales & marketing', lower: 'sales and marketing', categories: ['GTM'], channel: 'sales',
    h1: 'Agents for sales & marketing teams',
    sub: 'Research every lead, prepare for every call and keep your CRM up to date. Nothing is sent until you approve it.',
    menu: [['lead-researcher', 'Researches every new lead'], ['outbound-writer', 'Drafts personal first emails'], ['meeting-prep', 'A brief before every sales call'], ['competitor-watch', 'Tracks prices and launches'], ['growth-report', 'Growth numbers every Monday']],
  },
  {
    slug: 'support', name: 'Support', lower: 'support', categories: ['Support'], channel: 'support',
    h1: 'Agents for support teams',
    sub: 'Answer customers from your docs, route every ticket and turn bug reports into issues engineers can act on.',
    menu: [['support', 'Answers from your docs'], ['ticket-triage', 'Tags and routes every ticket'], ['help-center-writer', 'Writes articles from real questions'], ['customer-health', 'Flags accounts at risk, and why'], ['escalation-helper', 'Turns bug reports into clear issues']],
  },
  {
    slug: 'product-ops', name: 'Product & ops', lower: 'product and ops', categories: ['Product', 'Team'], channel: 'ops',
    h1: 'Agents for product & ops teams',
    sub: 'Count what customers ask for, write the release notes and get yesterday’s work in one post, without chasing anyone.',
    menu: [['data-analyst', 'Answers from your data'], ['feedback-synthesizer', 'Counts what customers ask for'], ['release-notes', 'Notes from what you merged'], ['standup-summary', 'Yesterday’s work in one post'], ['egghead', 'Passes work to the right agent']],
  },
]
