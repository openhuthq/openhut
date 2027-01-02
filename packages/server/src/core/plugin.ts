import * as z from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { Kysely } from 'kysely'
import type { Database } from '../server/platform/db-schema.ts'
import type { GatewayBot } from '../server/bots/bot-service.ts'
import type { BotCtx, BotPart } from './bot.ts'
import type { Origin } from '../plugins/inbox/routines.ts'
import type { Caller } from '../server/team/identity.ts'
import type { AskKindName } from '@openhut/common/asks/ask.ts'
import type { ReplyPart } from '@openhut/common/threads/thread.ts'

export type ToolResult = string | { text: string; isError: boolean }

export type Tool<S extends z.ZodRawShape = z.ZodRawShape> = {
  description: string
  input: S
  // `call` is the id of the step in the bot's reply, or `<step>/<n>` for one that a script makes.
  run(input: z.infer<z.ZodObject<S>>, ctx: { bot: GatewayBot; origin: unknown; call?: string; signal?: AbortSignal }): Promise<ToolResult>
}

export const AskDescription = z.string()
  .min(3, 'Add a description: one short sentence for your owner about what this is for, like "Push the changelog fix to openhuthq/openhut".')
  .max(120, 'Keep the description to one short sentence under 120 characters, like "Push the changelog fix to openhuthq/openhut".')
  .describe('One short sentence for your owner, in plain words, about what this is for: start with a verb, not "Let me" or "I", and no tool names or jargon. Like "Push the changelog fix to openhuthq/openhut".')

export const TargetBot = z.string().min(1).max(60).describe('The bot\'s name, like "CI Fixer".')

export type AskOf<I> = { id: string; agentId: string; input: I; description: string; origin: Origin }

export type AskKind<I extends z.ZodObject = z.ZodObject, A extends z.ZodObject | undefined = undefined> = {
  input: I
  tool?: string
  answer?: A
  title(x: { botId: string; input: z.infer<I>; applied?: boolean }): string | Promise<string>
  run(x: { actor: Caller; ask: AskOf<z.infer<I>>; answer: A extends z.ZodObject ? z.infer<A> : undefined }): Promise<string | void>
  declined?(x: { actor: Caller; ask: AskOf<z.infer<I>> }): Promise<void>
  anyone?(input: z.infer<I>): boolean
  possible?(x: { actor: Caller; input: z.infer<I> }): boolean
  replies?: true
  auto?: {
    before(x: { botId: string }): Promise<Record<string, unknown>>
    undo(x: { actor: Caller; ask: AskOf<z.infer<I>>; before: Record<string, unknown> }): Promise<void>
  }
}

export type Plugin = {
  name: string
  asks?: Record<string, AskKind<z.ZodObject, z.ZodObject | undefined>>
  bot?: (ctx: BotCtx) => BotPart
  tools?: Record<string, Tool>
  skill?: { description: string; guide?: string; files?: Record<string, string> }
  externalTools?: {
    list(bot: GatewayBot, connection?: string): Promise<string>
    describe(bot: GatewayBot): Promise<{ name: string; schema: unknown; description: string }[]>
    call(input: { bot: GatewayBot; name: string; args: Record<string, unknown>; connectionId?: string; reason: string; origin: unknown; signal?: AbortSignal }): Promise<ToolResult>
  }
  readSkill?: (input: { botId: string; name: string }) => Promise<string | undefined>
  instructions?: (botId: string) => Promise<string>
  applied?: (botId: string) => Promise<void>
  review?: string | ((botId: string) => Promise<string>)
  start?: () => void
  migrate?: (db: Kysely<Database>) => Promise<void>
  routes?: () => Record<string, FastifyPluginAsyncZod>
  connectorCall?: (x: { botId: string; kind: string; tool: string; args: Record<string, unknown> }) => Promise<Record<string, unknown>>
  connectorResult?: (x: { botId: string; threadId?: string; kind: string; tool: string; args: Record<string, unknown>; text: string }) => Promise<string | undefined>
  afterTurn?: (x: { botId: string; threadId: string; taskIds: string[]; wakeId?: string; since: Date }) => Promise<{ type: ReplyPart; data: unknown } | { type: ReplyPart; data: unknown }[] | undefined>
  slackAction?: { prefix: string; run: (x: { bot: GatewayBot; body: unknown; action: { action_id: string; value?: string } }) => Promise<{ text: string; origin: Origin } | undefined> }
}

type UnknownAsks<P extends Plugin> = Exclude<keyof P['asks'], AskKindName>

export const definePlugin = <const P extends Plugin>(plugin: P & { asks?: Partial<Record<UnknownAsks<P>, never>> }): P => plugin

export const defineAsk = <I extends z.ZodObject, A extends z.ZodObject | undefined = undefined>(kind: AskKind<I, A>): AskKind<I, A> => kind

export const defineTool = <S extends z.ZodRawShape>(tool: Tool<S>): Tool<S> => tool

export const APP_PLATFORM = 'api_server'
export const MCP_PLATFORM = 'mcp'
