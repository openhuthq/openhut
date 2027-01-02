import * as z from 'zod'
import { AskDescription, definePlugin, defineTool } from './plugin.ts'
import { callOwn, ownTools, readSkill, schemaOf, SKILL_PREFIX, skillIndex } from './skills.ts'
import { plugins } from './plugins.ts'

const external = () => plugins().find((plugin) => plugin.externalTools)?.externalTools

export const dispatch = definePlugin({
  name: 'tools',
  bot: () => ({ instructions: skillIndex() }),
  tools: {
    list_tools: defineTool({
      description: 'List the tools you may call, one line each.',
      input: { connection: z.string().max(60).optional().describe('Only this connection, by name.') },
      run: async ({ connection }, { bot }) => external()?.list(bot, connection) ?? 'No connected tools.',
    }),
    read_skill: defineTool({
      description: 'Read a skill: one of your OpenHut skills, like openhut-artifacts (what it is for, how to use it, and its tools; run those with call_tool), or one you saved, by its name or path.',
      input: { name: z.string().max(200).describe('The skill\'s name, like openhut-progress, or the name or path of one you saved.') },
      run: async ({ name }, { bot }) => (!name.trim().toLowerCase().startsWith(SKILL_PREFIX) && await plugins().find((plugin) => plugin.readSkill)?.readSkill?.({ botId: bot.id, name })) || readSkill({ name, list: plugins() }),
    }),
    describe_tool: defineTool({
      description: 'Show the input schema of one or more tools.',
      input: { names: z.array(z.string().max(100)).min(1).max(20) },
      run: async ({ names }, { bot }) => {
        const byName = new Map((await external()?.describe(bot) ?? []).map((each) => [each.name, each]))
        const own = ownTools(plugins())
        return JSON.stringify(names.map((name) => {
          const owned = own.get(name)
          if (owned) return { name, schema: schemaOf(owned.tool), description: owned.tool.description }
          return { name, schema: byName.get(name)?.schema ?? null, description: byName.get(name)?.description ?? 'Not available to this bot' }
        }))
      },
    }),
    call_tool: defineTool({
      description: 'Run a tool from an openhut skill or from list_tools. Some tools wait for your owner\'s OK: then the call returns at once, and the result comes back to you as a message.',
      input: {
        description: AskDescription,
        name: z.string().max(100),
        arguments: z.record(z.string(), z.unknown()).default({}),
        connectionId: z.string().max(100).optional(),
      },
      run: async ({ description, name, arguments: args, connectionId }, { bot, origin, call, signal }) => {
        const generic = plugins().find((plugin) => plugin.name === 'tools')?.tools?.[name]
        const owned = generic ? { name, tool: generic, skill: '' } : ownTools(plugins()).get(name)
        if (owned && !Object.keys(owned.tool.input).length && Object.keys(args).length) return { text: `${name} takes no arguments.`, isError: true }
        if (owned) return callOwn({ owned, args: { description, ...args }, bot, origin, call })
        return external()?.call({ bot, name, args, connectionId, reason: description, origin, signal }) ?? { text: 'No such tool.', isError: true }
      },
    }),
  },
})
