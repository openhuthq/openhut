import * as z from 'zod'
import { CONNECTION_TITLES, ConnectionKind, type CreateConnection } from '@openhut/common/connections/connection.ts'
import { ask } from '../../core/asks.ts'
import { AskDescription, defineAsk, definePlugin, defineTool, TargetBot } from '../../core/plugin.ts'
import { SecretAsk } from '../keys/index.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { permissions } from '../../server/permissions/permissions.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { isAdmin } from '../../server/team/identity.ts'
import { connectionService, type BotTool } from './connection-service.ts'
import { connectionAuthorizationController, connectionController, connectionEventController, connectionToolController } from './connection-controller.ts'
import { grantController } from '../../server/bots/bot-controller.ts'
import { permissionController } from '../../server/permissions/permission-controller.ts'
import { labelOf } from '../../server/threads/work.ts'
import { github } from '../github/broker.ts'
import { createTables } from './tables.ts'
import { skillService } from '../skills/skill-service.ts'
import { ASK_PROMPT } from '@openhut/common/asks/ask.ts'

const STATE = z.enum(['allow', 'ask', 'deny'])
const PERMISSIONS = z.object({ read: STATE.optional(), create: STATE.optional(), update: STATE.optional(), delete: STATE.optional(), other: STATE.optional() })

const AddConnection = z.object({
  kind: z.enum(ConnectionKind.options),
  url: z.url({ protocol: /^https?$/ }).max(500).optional().describe('For kind mcp: the official remote MCP server, like https://mcp.digitalocean.com/mcp.'),
  name: z.string().min(1).max(60).optional().describe('For kind mcp: what the service is called, like DigitalOcean.'),
  token: z.string().min(1).max(60).optional().describe('For kind mcp without a sign-in: what the token is called, like DigitalOcean token.'),
  guide: z.string().min(1).max(300).optional().describe('For a token: one or two plain sentences, where to make it and what access to give.'),
  link: z.url({ protocol: /^https$/ }).max(500).optional().describe('For a token: the page where they make it.'),
  permissions: PERMISSIONS.optional().describe('What you suggest it may do on its own for each kind of tool. Usually read allow, everything else ask.'),
  agent: TargetBot.optional().describe('Another bot on your team to connect it for, by name. Leave it out for yourself.'),
}).refine((input) => input.kind === 'mcp' || (input.url ?? input.name ?? input.token) === undefined, 'Only kind mcp takes a url, a name or a token.')
  .refine((input) => input.kind !== 'mcp' || input.url !== undefined, 'Send the MCP server\'s url with kind mcp.')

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
  bot: ({ connections }) => ({ instructions: connectionList(connections) }),
  externalTools: {
    list: async (bot, connection) => [toolList({ granted: await connectionService.tools({ bot }), connection }), ...await connectionService.unreachable({ bot })].join('\n'),
    describe: async (bot) => (await connectionService.tools({ bot })).map(({ name, spec }) => ({ ...spec, name })),
    call: (input) => connectionService.call(input),
  },
  skill: { description: 'Get access to a service you can\'t reach yet: ask your owner to connect it. Never ask for a password, key or token in chat.', guide: `${ASK_PROMPT}\n\nWith connect and kind, they connect it in OpenHut (sign in, a key or a connection they already have) and you get access with the permissions they pick. For a service with an official remote MCP server, send kind mcp with its url, name and the token\'s label and guide. If they decline and chose the browser, do this one job in your browser and don\'t keep the login; if they\'ll set it up themselves, give them short numbered steps.` },
  tools: {
    connect: defineTool({
      description: 'Ask your owner to connect a service you need (kind), or to paste an API key for one (secret): one call per service, then stop. You never see a key.',
      input: {
        ...AddConnection.shape,
        kind: AddConnection.shape.kind.optional(),
        secret: SecretAsk.optional().describe('Instead of kind: a key your owner pastes, sent only to the hosts you list.'),
        description: AskDescription.optional(),
      },
      run: async ({ secret, description, kind, ...rest }, { bot, origin }) => {
        if (secret) return ask({ kind: 'add_secret', input: secret, description, bot, origin })
        if (!kind) return 'Send kind to connect a service, or secret to ask for a key.'
        return ask({ kind: 'add_connection', input: { kind, ...rest }, description, bot, origin })
      },
    }),

  },
  asks: {
    add_connection: defineAsk({
      input: AddConnection,
      answer: z.object({
        connectionId: z.string().max(40).optional(),
        fields: z.record(z.string(), z.string().max(4000)).optional(),
        permissions: PERMISSIONS.optional(),
      }).refine((answer) => answer.connectionId !== undefined || answer.fields !== undefined, 'Pick a connection or fill in its fields.'),
      anyone: (input) => input.agent !== undefined,
      possible: ({ actor, input }) => input.kind !== 'github' || !!github.app() || isAdmin(actor),
      title: async ({ botId, input }) => `Connect ${connectionName(input)} for ${input.agent ? (await botService.named({ from: botId, name: input.agent })).name : (await botService.find({ id: botId })).value.name}`,
      run: async ({ actor, ask, answer }) => {
        const { input } = ask
        const target = input.agent ? await botService.named({ from: ask.agentId, name: input.agent }) : undefined
        if (target) await botService.requireOwner({ actor, id: target.id })
        const botId = target?.id ?? ask.agentId
        const connection = answer.connectionId ? await connectionService.get({ actor, id: answer.connectionId }) : await connectionService.create({ actor, ...keyed({ input, fields: answer.fields ?? {} }) })
        if (connection.kind !== input.kind) throw new HttpError(400, `${connection.name} isn't a ${CONNECTION_TITLES[input.kind]} connection.`)
        const specs = answer.permissions ? await connectionService.specs({ actor, connectionId: connection.id }).catch(() => []) : []
        for (const [group, state] of Object.entries(answer.permissions ?? {})) {
          const tools = specs.filter((spec) => permissions.groupOf(spec) === group).map((spec) => spec.name)
          if (tools.length) await permissions.set({ actor, botId, connectionId: connection.id, tools, state: state === 'allow' ? 'allow' : 'ask' })
        }
        await botService.createGrant({ actor, agentId: botId, connectionId: connection.id })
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
      run: async ({ actor, ask: { agentId: botId, input, description }, answer }) => {
        if (answer.always) await permissions.set({ actor, botId, connectionId: input.connectionId, tools: [input.action?.name ?? input.tool], state: 'allow' })
        const result = await connectionService.callApproved({ actor, botId, connectionId: input.connectionId, tool: input.tool, args: input.arguments, reason: description })
        return `${answer.always ? 'From now on it runs without asking. ' : ''}The result:\n\n${result.text}`
      },
      declined: async ({ actor, ask: { agentId: botId, input, description } }) => {
        await db.insertInto('tool_call').values({ agent_id: botId, connection_id: input.connectionId, tool: input.name, reason: description, outcome: 'denied', ms: 0, approved_by: actor.id }).execute()
      },
    }),
  },
})

function connectionName(input: z.infer<typeof AddConnection>): string {
  return input.name ?? CONNECTION_TITLES[input.kind]
}

function keyed({ input, fields }: { input: z.infer<typeof AddConnection>; fields: Record<string, string> }): CreateConnection {
  const name = connectionName(input)
  if (input.kind === 'mcp') {
    const token = fields.token?.trim()
    if (token !== undefined && (!token || /\s/.test(token))) throw new HttpError(400, `Paste the ${input.token ?? 'token'} as it is, with no spaces.`, { param: 'token' })
    return { kind: 'mcp', name, url: input.url, header: token ? `Authorization: Bearer ${token}` : fields.header }
  }
  if (input.kind === 'postgres') return { kind: 'postgres', name, dsn: fields.dsn }
  if (input.kind === 'clickhouse') return { kind: 'clickhouse', name, dsn: fields.dsn }
  if (input.kind === 'betterstack') return { kind: 'betterstack', name, token: fields.token }
  if (input.kind === 'convex') return { kind: 'convex', name, deployKey: fields.deployKey }
  if (input.kind === 'excalidraw') return { kind: 'excalidraw', name }
  throw new HttpError(400, `${CONNECTION_TITLES[input.kind]} connects by signing in, not with fields.`)
}

export function toolList({ granted, connection }: { granted: BotTool[]; connection: string | undefined }): string {
  const wanted = connection?.trim().toLowerCase()
  const tools = granted.filter((tool) => !wanted || tool.connection.kind === wanted || tool.connection.name.toLowerCase() === wanted)
  const lines = tools.map((tool) => `${tool.name} [${tool.connection.name}, ${tool.connection.id}]: ${tool.spec.description}`.slice(0, 140))
  if (lines.length) return lines.slice(0, 100).join('\n')
  return granted.length ? `No connection named ${connection}. Leave connection out to list every tool.` : 'No tools: nobody has granted this bot a connection yet.'
}

function connectionList(list: { name: string; kind: string }[]): string {
  if (!list.length) return ''
  const names = list.map(({ name, kind }) => {
    const plain = name.replace(/\s+/g, ' ').trim()
    return plain.toLowerCase() === kind ? plain : `${plain} (${kind})`
  })
  return `## Connections\n\nThe openhut tools reach: ${names.join(', ')}. Call list_tools to see what each one does, and use it before doing the same work by hand. For many calls (paging, counting, changing many items), write one codemode script that calls tools.call_tool in a loop and prints only the answer.`
}
