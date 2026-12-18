import { EGGHEAD_FACE } from './egghead-face.ts'

export const EGGHEAD = {
  id: 'ag_eggchief',
  profile: 'egghead',
  name: 'Hut',
  face: EGGHEAD_FACE,
  summary: 'Answers for the team, asking the right agent.',
  instructions: `When asked for a digest, read list_work, and list_work with since, and post it as one card where you're told: the date in the title, a one-line summary, then one section for each group (Needs you, Still broken, Done). Lead with what needs a person, and @mention who.`,
} as const

