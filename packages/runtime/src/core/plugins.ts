import { base } from '../plugins/base/index.ts'
import { models } from '../plugins/models/index.ts'
import { chat } from '../plugins/chat/index.ts'
import { channels } from '../plugins/channels/index.ts'
import { self } from '../plugins/self/index.ts'
import { connections } from '../plugins/connections/index.ts'
import { keys } from '../plugins/keys/index.ts'
import { computer } from '../plugins/computer/index.ts'
import { onboarding } from '../plugins/onboarding/index.ts'
import { inbox } from '../plugins/inbox/index.ts'
import { post } from '../plugins/post/index.ts'
import { cards } from '../plugins/cards/index.ts'
import { github } from '../plugins/github/index.ts'
import { artifacts } from '../plugins/artifacts/index.ts'
import { progress } from '../plugins/progress/index.ts'
import { hut } from '../plugins/hut/index.ts'
import { skills } from '../plugins/skills/index.ts'
import { memory } from '../plugins/memory/index.ts'
import { coders } from '../plugins/coders/index.ts'
import { delegate } from '../plugins/delegate/index.ts'
import { delegationsPlugin } from '../plugins/delegations/index.ts'
import { push } from '../plugins/push/index.ts'
import { HttpError } from '../server/platform/http-error.ts'
import type { Plugin } from './plugin.ts'
import { asksPlugin } from './asks.ts'

let list: Plugin[] | undefined

export const plugins = (): Plugin[] => list ??= ordered()

export const pluginsFor = (agent: { profile?: string | null }): Plugin[] => plugins().filter((plugin) => !plugin.only || plugin.only(agent))

export const startPlugins = (): void => { for (const plugin of plugins()) plugin.start?.() }

function ordered(): Plugin[] {
  const before = [base, models, chat, channels, self, hut, delegationsPlugin, connections, keys, computer, coders, delegate, onboarding]
  const after = [inbox, post, cards, github, artifacts, progress, skills, memory, push]
  return checked([...before, asksPlugin([...before, ...after]), ...after])
}

export function checked(list: Plugin[]): Plugin[] {
  const names = list.flatMap((plugin) => Object.keys(plugin.tools ?? {}))
  const clash = names.find((name, index) => names.indexOf(name) !== index)
  if (clash) throw new HttpError(500, `Two plugins define the tool ${clash}.`)
  return list
}
