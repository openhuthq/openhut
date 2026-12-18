import * as z from 'zod'
import { CONNECTION_TITLES, ConnectionKind, type CreateConnection } from '@openhut/common/connections/connection.ts'
import { ask } from '../../core/asks.ts'
import { AskDescription, defineAsk, definePlugin, defineTool, TargetAgent } from '../../core/plugin.ts'
import { SecretAsk } from '../keys/index.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { permissions } from '../../server/permissions/permissions.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { isAdmin } from '../../server/team/identity.ts'
import { connectionService, type AgentTool } from './connection-service.ts'
import { connectionAuthorizationController, connectionController, connectionEventController, connectionToolController } from './connection-controller.ts'
import { grantController } from '../../server/agents/agent-controller.ts'
import { permissionController } from '../../server/permissions/permission-controller.ts'
import { labelOf } from '../../server/threads/work.ts'
import { github } from '../github/broker.ts'
import { createTables } from './tables.ts'
import { callOwn, ownTools, readSkill, schemaOf, SKILL_PREFIX, skillIndex } from '../../core/skills.ts'
import { skillService } from '../../server/agents/skill-service.ts'
import { pluginsFor } from '../../core/plugins.ts'
import { ASK_PROMPT } from '@openhut/common/asks/ask.ts'

const STATE = z.enum(['allow', 'ask', 'deny'])
const PERMISSIONS = z.object({ read: STATE.optional(), create: STATE.optional(), update: STATE.optional(), delete: STATE.optional(), other: STATE.optional() })

const ConnectApp = z.object({
  app: z.enum(ConnectionKind.options),
  url: z.url({ protocol: /^https?$/ }).max(500).optional().describe('For app mcp: the official remote MCP server, like https://mcp.digitalocean.com/mcp.'),
  name: z.string().min(1).max(60).optional().describe('For app mcp: what the app is called, like DigitalOcean.'),
  token: z.string().min(1).max(60).optional().describe('For app mcp without a sign-in: what the token is called, like DigitalOcean token.'),
  guide: z.string().min(1).max(300).optional().describe('For a token: one or two plain sentences, where to make it and what access to give.'),
  link: z.url({ protocol: /^https$/ }).max(500).optional().describe('For a token: the page where they make it.'),
  permissions: PERMISSIONS.optional().describe('What you suggest it may do on its own for each kind of tool. Usually read allow, everything else ask.'),
  agent: TargetAgent.optional().describe('Another agent on your team to connect it for, by name. Leave it out for yourself.'),
}).refine((input) => input.app === 'mcp' || (input.url ?? input.name ?? input.token) === undefined, 'Only app mcp takes a url, a name or a token.')
  .refine((input) => input.app !== 'mcp' || input.url !== undefined, 'Send the MCP server\'s url with app mcp.')

export const connections = definePlugin({
  name: 'connections',
  migrate: createTables,
  routes: () => ({
    '/api/connection-access': grantController,
    '/api/connections': connectionController,
    '/api/tool-calls': connectionEventController,
    '/api/tools': connectionToolController,
    '/api/tool-rules': permissionController,
    '/api/connection-authorizations': connectionAuthorizationController,
  }),
  agent: ({ agent, connections: list }) => ({ instructions: [skillIndex(pluginsFor(agent)), connectedApps(list)].filter(Boolean).join('\n\n') }),
  skill: { description: 'Get access to an app you can\'t reach yet: ask your owner to connect it. Never ask for a password, key or token in chat.', guide: `${ASK_PROMPT}\n\nWith connect and app, they connect it in OpenHut (sign in, a key or a connection they already have) and you get access with the permissions they pick. For an app with an official remote MCP server, send app mcp with its url, name and the token\'s label and guide. If they decline and chose the browser, do this one job in your browser and don\'t keep the login; if they\'ll set it up themselves, give them short numbered steps.` },
  tools: {
    list_tools: defineTool({
      description: 'List the tools you may call, one line each.',
      input: { app: z.string().max(40).optional() },
      run: async ({ app }, { agent }) => [toolList({ granted: await connectionService.tools({ agent }), app }), ...await connectionService.unreachable({ agent })].join('\n'),
    }),
    read_skill: defineTool({
      description: 'Read a skill: one of your OpenHut skills, like openhut-artifacts (what it is for, how to use it, and its tools; run those with call_tool), or one you saved, by its name or path.',
      input: { name: z.string().max(200).describe('The skill\'s name, like openhut-progress, or the name or path of one you saved.') },
      run: async ({ name }, { agent }) => (!name.trim().toLowerCase().startsWith(SKILL_PREFIX) && await skillService.read({ agentId: agent.id, name })) || readSkill({ name, list: pluginsFor(agent) }),
    }),
    describe_tool: defineTool({
      description: 'Show the input schema of one or more tools.',
      input: { names: z.array(z.string().max(100)).min(1).max(20) },
      run: async ({ names }, { agent }) => {
        const byName = new Map((await connectionService.tools({ agent })).map((each) => [each.name, each.spec]))
        const own = ownTools(pluginsFor(agent))
        return JSON.stringify(names.map((name) => {
          const owned = own.get(name)
          if (owned) return { name, schema: schemaOf(owned.tool), description: owned.tool.description }
          return { name, schema: byName.get(name)?.schema ?? null, description: byName.get(name)?.description ?? 'Not available to this agent' }
        }))
      },
    }),
    connect: defineTool({
      description: 'Ask your owner to connect an app you need (app), or to paste an API key for a service (secret): one call per app, then stop. You never see a key.',
      input: {
        ...ConnectApp.shape,
        app: ConnectApp.shape.app.optional(),
        secret: SecretAsk.optional().describe('Instead of app: a key your owner pastes, sent only to the hosts you list.'),
        description: AskDescription.optional(),
      },
      run: async ({ secret, description, app, ...rest }, { agent, origin }) => {
        if (secret) return ask({ kind: 'add_secret', input: secret, description, agent, origin })
        if (!app) return 'Send app to connect an app, or secret to ask for a key.'
        return ask({ kind: 'connect_app', input: { app, ...rest }, description, agent, origin })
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
      run: ({ description, name, arguments: args, connectionId }, { agent, origin }) => {
        const owned = ownTools(pluginsFor(agent)).get(name)
        if (owned) return callOwn({ owned, args: { description, ...args }, agent, origin })
        return connectionService.call({ agent, name, args, connectionId, reason: description, origin })
      },
    }),
  },
  asks: {
    connect_app: defineAsk({
      input: ConnectApp,
      answer: z.object({
        connectionId: z.string().max(40).optional(),
        fields: z.record(z.string(), z.string().max(4000)).optional(),
        permissions: PERMISSIONS.optional(),
      }).refine((answer) => answer.connectionId !== undefined || answer.fields !== undefined, 'Pick a connection or fill in its fields.'),
      anyone: (input) => input.agent !== undefined,
      possible: ({ actor, input }) => input.app !== 'github' || !!github.app() || isAdmin(actor),
      title: async ({ agentId, input }) => `Connect ${appName(input)} for ${input.agent ? (await agentService.named({ from: agentId, name: input.agent })).name : (await agentService.find({ id: agentId })).value.name}`,
      run: async ({ actor, ask, answer }) => {
        const { input } = ask
        const target = input.agent ? await agentService.named({ from: ask.agentId, name: input.agent }) : undefined
        if (target) await agentService.requireOwner({ actor, id: target.id })
        const agentId = target?.id ?? ask.agentId
        const connection = answer.connectionId ? await connectionService.get({ actor, id: answer.connectionId }) : await connectionService.create({ actor, ...keyed({ input, fields: answer.fields ?? {} }) })
        if (connection.kind !== input.app) throw new HttpError(400, `${connection.name} isn't a ${CONNECTION_TITLES[input.app]} connection.`)
        const specs = answer.permissions ? await connectionService.specs({ actor, connectionId: connection.id }).catch(() => []) : []
        for (const [group, state] of Object.entries(answer.permissions ?? {})) {
          const tools = specs.filter((spec) => permissions.groupOf(spec) === group).map((spec) => spec.name)
          if (tools.length) await permissions.set({ actor, agentId, connectionId: connection.id, tools, state: state === 'allow' ? 'allow' : 'ask' })
        }
        await agentService.createGrant({ actor, agentId, connectionId: connection.id })
        return target ? `${target.name} can use ${connection.name} now.` : `You can use ${connection.name} now (${connection.id}). Call list_tools to see its tools.`
      },
    }),
    call_tool: defineAsk({
      input: z.object({
        connectionId: z.string().max(40), tool: z.string().max(200), name: z.string().max(200), arguments: z.record(z.string(), z.unknown()).meta({ secret: true }),
        action: z.object({ name: z.string().max(200), label: z.string().max(200) }).optional(), destructive: z.boolean().optional(), always: z.boolean().optional(),
      }),
      answer: z.object({ always: z.boolean().optional().describe('Always allow this from now on') }),
      title: async ({ input }) => {
        const connection = await db.selectFrom('connection').select(['name', 'kind']).where('id', '=', input.connectionId).executeTakeFirstOrThrow()
        const named = connection.kind === 'github' ? github.askTitle({ tool: input.tool, args: input.arguments }) : undefined
        return named ?? labelOf({ name: input.action?.name ?? input.tool, app: connection.name, title: input.action?.label }).label
      },
      run: async ({ actor, ask: { agentId, input, description }, answer }) => {
        if (answer.always) await permissions.set({ actor, agentId, connectionId: input.connectionId, tools: [input.action?.name ?? input.tool], state: 'allow' })
        const result = await connectionService.callApproved({ actor, agentId, connectionId: input.connectionId, tool: input.tool, args: input.arguments, reason: description })
        return `${answer.always ? 'From now on it runs without asking. ' : ''}The result:\n\n${result.text}`
      },
      declined: async ({ actor, ask: { agentId, input, description } }) => {
        await db.insertInto('tool_call').values({ agent_id: agentId, connection_id: input.connectionId, tool: input.name, reason: description, outcome: 'denied', ms: 0, approved_by: actor.id }).execute()
      },
    }),
  },
})

function appName(input: z.infer<typeof ConnectApp>): string {
  return input.name ?? CONNECTION_TITLES[input.app]
}

function keyed({ input, fields }: { input: z.infer<typeof ConnectApp>; fields: Record<string, string> }): CreateConnection {
  const name = appName(input)
  if (input.app === 'mcp') {
    const token = fields.token?.trim()
    if (token !== undefined && (!token || /\s/.test(token))) throw new HttpError(400, `Paste the ${input.token ?? 'token'} as it is, with no spaces.`, { param: 'token' })
    return { kind: 'mcp', name, url: input.url, header: token ? `Authorization: Bearer ${token}` : fields.header }
  }
  if (input.app === 'postgres') return { kind: 'postgres', name, dsn: fields.dsn }
  if (input.app === 'clickhouse') return { kind: 'clickhouse', name, dsn: fields.dsn }
  if (input.app === 'betterstack') return { kind: 'betterstack', name, token: fields.token }
  if (input.app === 'convex') return { kind: 'convex', name, deployKey: fields.deployKey }
  if (input.app === 'excalidraw') return { kind: 'excalidraw', name }
  throw new HttpError(400, `${CONNECTION_TITLES[input.app]} connects by signing in, not with fields.`)
}

export function toolList({ granted, app }: { granted: AgentTool[]; app: string | undefined }): string {
  const wanted = app?.trim().toLowerCase()
  const tools = granted.filter((tool) => !wanted || tool.connection.kind === wanted || tool.connection.name.toLowerCase() === wanted)
  const lines = tools.map((tool) => `${tool.name} [${tool.connection.name}, ${tool.connection.id}]: ${tool.spec.description}`.slice(0, 140))
  if (lines.length) return lines.slice(0, 100).join('\n')
  return granted.length ? `No app named ${app}. Leave app out to list every tool.` : 'No tools: nobody has granted this agent a connection yet.'
}

function connectedApps(list: { name: string; kind: string }[]): string {
  if (!list.length) return ''
  const apps = list.map(({ name, kind }) => {
    const plain = name.replace(/\s+/g, ' ').trim()
    return plain.toLowerCase() === kind ? plain : `${plain} (${kind})`
  })
  return `## Connected apps\n\nThe openhut tools reach: ${apps.join(', ')}. Call list_tools to see what each one does, and use it before doing the same work by hand. For many calls (paging, counting, changing many items), write one codemode script that calls tools.call_tool in a loop and prints only the answer.`
}
