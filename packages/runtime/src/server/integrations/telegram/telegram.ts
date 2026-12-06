import * as z from 'zod/mini'
import type { Sent } from '@openhut/common/channels/channel.ts'
import { config } from '../../platform/config.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'
import { split } from '../discord/discord.ts'

const Me = z.object({ ok: z.literal(true), result: z.object({ username: z.string() }) })
const Failure = z.object({ ok: z.literal(false), description: z.string() })
const Ok = z.object({ ok: z.literal(true) })
const Message = z.object({ ok: z.literal(true), result: z.object({ message_id: z.number() }) })
export const TelegramSecrets = z.object({ botToken: z.string() })
const Update = z.object({
  update_id: z.number(),
  message: z.optional(z.object({
    message_id: z.number(),
    date: z.number(),
    text: z.optional(z.string()),
    chat: z.object({ id: z.number(), type: z.string(), title: z.optional(z.string()) }),
    from: z.optional(z.object({ id: z.number(), is_bot: z.optional(z.boolean()), first_name: z.optional(z.string()), last_name: z.optional(z.string()) })),
    reply_to_message: z.optional(z.object({ from: z.optional(z.object({ username: z.optional(z.string()) })) })),
  })),
})
export type TelegramUpdate = z.infer<typeof Update>
export const parseUpdate = (body: unknown): TelegramUpdate | undefined => z.safeParse(Update, body).data

export const telegram = {
  async verify({ botToken }: { botToken: string }): Promise<string> {
    const res = await fetch(`${config.telegramApi}/bot${botToken}/getMe`, { signal: AbortSignal.timeout(10_000) })
      .catch((err: unknown) => { throw new HttpError(502, `Telegram didn't answer (${messageOf(err).replaceAll(botToken, '…')}). Try again.`) })
    const body: unknown = await res.json().catch(() => undefined)
    const me = z.safeParse(Me, body)
    if (me.success) return `@${me.data.result.username}`
    const failure = z.safeParse(Failure, body)
    const reason = failure.success ? failure.data.description : `HTTP ${res.status}`
    throw new HttpError(400, `Telegram didn't accept the bot token (${reason}). Copy it again from BotFather.`, { param: 'botToken' })
  },

  async listen({ botToken, url, secret }: { botToken: string; url: string; secret: string }): Promise<void> {
    await call({ botToken, method: 'setWebhook', body: { url, secret_token: secret, allowed_updates: ['message'] }, schema: Ok })
  },

  async stopListening({ botToken }: { botToken: string }): Promise<void> {
    await call({ botToken, method: 'deleteWebhook', body: {}, schema: Ok })
  },

  async send({ botToken, chatId, text }: { botToken: string; chatId: number | string; text: string }): Promise<Sent> {
    let messageId = ''
    for (const part of split(text)) messageId ||= String((await call({ botToken, method: 'sendMessage', body: { chat_id: chatId, text: part }, schema: Message })).result.message_id)
    return { url: '', messageId }
  },

  startLink({ account, code }: { account: string; code: string }): string {
    return `https://t.me/${account.replace(/^@/, '')}?start=${code}`
  },
}

async function call<T>({ botToken, method, body, schema }: { botToken: string; method: string; body: object; schema: z.ZodMiniType<T> }): Promise<T> {
  const res = await fetch(`${config.telegramApi}/bot${botToken}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    .catch((err: unknown) => { throw new HttpError(502, `Telegram didn't answer (${messageOf(err).replaceAll(botToken, '…')}). Try again.`) })
  const answer: unknown = await res.json().catch(() => undefined)
  const ok = z.safeParse(schema, answer)
  if (ok.success) return ok.data
  const failure = z.safeParse(Failure, answer)
  throw new HttpError(res.status === 429 ? 429 : 400, `Telegram refused ${method} (${failure.success ? failure.data.description : `HTTP ${res.status}`}). Try again.`)
}
