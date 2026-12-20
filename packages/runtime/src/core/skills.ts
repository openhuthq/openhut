import * as z from 'zod'
import { describeIssues } from '../server/platform/http-error.ts'
import type { GatewayBot } from '../server/bots/bot-service.ts'
import type { Plugin, Tool, ToolResult } from './plugin.ts'
import { plugins } from './plugins.ts'

export const GENERIC = new Set(['list_tools', 'describe_tool', 'call_tool', 'read_skill'])

export const SKILL_PREFIX = 'openhut-'

type Owned = { name: string; tool: Tool; skill: string }

export function toolsOf({ plugin, list = plugins() }: { plugin: Plugin; list?: Plugin[] }): [string, Tool][] {
  const asked = list.find((each) => each.name === 'asks')?.tools ?? {}
  const own = Object.entries(plugin.tools ?? {}).filter(([name]) => !GENERIC.has(name))
  const asks = Object.keys(plugin.asks ?? {}).flatMap((name) => asked[name] ? [[name, asked[name]] as [string, Tool]] : [])
  return [...own, ...asks]
}

// Tools renamed in the 2026-12 agent-to-bot rename: a bot that still calls the old name reaches the new tool.
const RENAMED: Record<string, string> = { agent: 'bot' }

export function ownTools(list: Plugin[] = plugins()): Map<string, Owned> {
  const own = new Map(list.filter((plugin) => plugin.name !== 'asks')
    .flatMap((plugin) => toolsOf({ plugin, list }).map(([name, tool]): [string, Owned] => [name, { name, tool, skill: `${SKILL_PREFIX}${plugin.name}` }])))
  for (const [old, now] of Object.entries(RENAMED)) if (own.has(now) && !own.has(old)) own.set(old, own.get(now)!)
  return own
}

function describe({ plugin, list }: { plugin: Plugin; list: Plugin[] }): string {
  const names = toolsOf({ plugin, list }).map(([name]) => name)
  return `${plugin.skill?.description ?? ''}${names.length ? ` Tools: ${names.join(', ')}.` : ''}`
}

export function skillIndex(list: Plugin[] = plugins()): string {
  const lines = list.filter((plugin) => plugin.skill).map((plugin) => `- ${SKILL_PREFIX}${plugin.name}: ${describe({ plugin, list })}`)
  return `## OpenHut skills\n\nYour OpenHut tools live in these skills. Read one with read_skill before you use its tools, then run them with call_tool.\n\n${lines.join('\n')}`
}

export function skillFile({ plugin, list = plugins() }: { plugin: Plugin; list?: Plugin[] }): string | undefined {
  if (!plugin.skill) return undefined
  const tools = toolsOf({ plugin, list })
  const head = `# ${SKILL_PREFIX}${plugin.name}\n\n${describe({ plugin, list })}\n`
  const guide = plugin.skill.guide ? `\n${plugin.skill.guide.trim()}\n` : ''
  const how = 'Run these with call_tool: name plus arguments. Call describe_tool with their names first to see the inputs each one takes.'
  const listed = tools.map(([name, tool]) => `### ${name}\n\n${tool.description}`).join('\n\n')
  return `${head}${guide}${tools.length ? `\n## Tools\n\n${how}\n\n${listed}\n` : ''}`
}

export function readSkill({ name, list = plugins() }: { name: string; list?: Plugin[] }): string {
  const wanted = name.trim().toLowerCase()
  const [skill, ...parts] = wanted.split('/')
  const plugin = list.find((each) => each.skill && `${SKILL_PREFIX}${each.name}` === skill)
  const path = parts.join('/')
  const file = parts.length
    ? Object.entries(plugin?.skill?.files ?? {}).find(([key]) => key.toLowerCase() === path)?.[1]
    : plugin && skillFile({ plugin, list })
  if (file) return file
  return `No skill named ${name}. Pick one of: ${list.filter((each) => each.skill).map((each) => `${SKILL_PREFIX}${each.name}`).join(', ')}.`
}

export const schemaOf = (tool: Tool): unknown => z.toJSONSchema(z.object(tool.input), { io: 'input', unrepresentable: 'any' })

export async function callOwn({ owned, args, bot, origin }: { owned: Owned; args: Record<string, unknown>; bot: GatewayBot; origin: unknown }): Promise<ToolResult> {
  const parsed = z.object(owned.tool.input).safeParse(args)
  if (!parsed.success) return { text: `Invalid arguments for ${owned.name}: ${describeIssues(parsed.error.issues)}. Call describe_tool to see what it takes.`, isError: true }
  return owned.tool.run(parsed.data, { bot, origin })
}
