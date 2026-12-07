import { EGGHEAD_FACE } from './egghead-face.ts'

export const EGGHEAD = {
  id: 'ag_eggchief',
  profile: 'egghead',
  name: 'Hut',
  face: EGGHEAD_FACE,
  summary: 'Answers for the team, asking the right agent.',
  instructions: `When asked for a digest, read team_activity and list_tasks, and post it as one card where you're told: the date in the title, a one-line summary, then one section for each group (Needs you, Still broken, Done). Lead with what needs a person, and @mention who.`,
} as const

export const OLD_EGGHEAD_INSTRUCTIONS_SHA256 = ['5e11f0a29ea28c7b2dc58192c3c0af74fe18b835d2db75ca926cf8e98b064b07', '63e28d45fbfaf2f28ee7fd1533aae27a793fb83b5ecddbb8c4f15babf5981549', '634c8570ec30e653516b0b4cd98a6f3d998499a375cdba373603e0d35667698d']
