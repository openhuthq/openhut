import * as z from 'zod/mini'
import type { Sent } from '@openhut/common/channels/channel.ts'
import { config } from '../../platform/config.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'
import { split } from '../discord/discord.ts'
import type { FileUpload } from 'chat'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { cardText } from '../../../plugins/cards/card-service.ts'

const Me = z.object({ ok: z.literal(true), result: z.object({ username: z.string() }) })
const Failure = z.object({ ok: z.literal(false), description: z.string() })
const Ok = z.object({ ok: z.literal(true) })
const Message = z.object({ ok: z.literal(true), result: z.object({ message_id: z.number() }) })
export const TelegramSecrets = z.object({ botToken: z.string() })
const Sender = z.object({ id: z.number(), is_bot: z.optional(z.boolean()), first_name: z.optional(z.string()), last_name: z.optional(z.string()) })
const Keyboard = z.object({ inline_keyboard: z.array(z.array(z.object({ text: z.string(), callback_data: z.optional(z.string()) }))) })
const Update = z.object({
  update_id: z.number(),
  callback_query: z.optional(z.object({
    id: z.string(), from: Sender, data: z.optional(z.string()),
    message: z.optional(z.object({ message_id: z.number(), chat: z.object({ id: z.number(), type: z.string(), title: z.optional(z.string()) }), reply_markup: z.optional(Keyboard) })),
  })),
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
    await call({ botToken, method: 'setWebhook', body: { url, secret_token: secret, allowed_updates: ['message', 'callback_query'] }, schema: Ok })
  },

  async stopListening({ botToken }: { botToken: string }): Promise<void> {
    await call({ botToken, method: 'deleteWebhook', body: {}, schema: Ok })
  },

  async send({ botToken, chatId, text }: { botToken: string; chatId: number | string; text: string }): Promise<Sent> {
    let messageId = ''
    for (const part of split(text)) messageId ||= String((await call({ botToken, method: 'sendMessage', body: { chat_id: chatId, text: part }, schema: Message })).result.message_id)
    return { url: '', messageId }
  },

  async sendCard({ botToken, chatId, card }: { botToken: string; chatId: number | string; card: CardSpec }): Promise<Sent> {
    const sent = await call({ botToken, method: 'sendMessage', body: { chat_id: chatId, ...cardMessage(card) }, schema: Message })
    return { url: '', messageId: String(sent.result.message_id) }
  },

  async editCard({ botToken, chatId, ref, card }: { botToken: string; chatId: number | string; ref: string; card: CardSpec }): Promise<void> {
    await call({ botToken, method: 'editMessageText', body: { chat_id: chatId, message_id: Number(ref), ...cardMessage(card) }, schema: Ok })
  },

  async sendFiles({ botToken, chatId, files }: { botToken: string; chatId: number | string; files: FileUpload[] }): Promise<void> {
    for (const file of files) {
      const form = new FormData()
      form.set('chat_id', String(chatId))
      form.set('document', new Blob([file.data as ArrayBuffer]), file.filename)
      const res = await fetch(`${config.telegramApi}/bot${botToken}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) })
      if (!res.ok) throw new HttpError(res.status === 429 ? 429 : 400, `Telegram refused the file ${file.filename} (HTTP ${res.status}). Try again.`)
    }
  },

  async answered({ botToken, callbackId, text }: { botToken: string; callbackId: string; text?: string }): Promise<void> {
    await call({ botToken, method: 'answerCallbackQuery', body: { callback_query_id: callbackId, ...text && { text: text.slice(0, 200), show_alert: text.length > 60 } }, schema: Ok }).catch(() => undefined)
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

function cardMessage(card: CardSpec): { text: string; reply_markup?: object } {
  const rows: { text: string; callback_data?: string; url?: string }[][] = []
  let said = 0
  for (const element of Object.values(card.elements)) {
    if (element.type === 'Button') {
      const id = String(element.props.id)
      rows.push([{ text: String(element.props.label), callback_data: id.startsWith('ask:') ? id.slice(0, 64) : `say:${said++}` }])
    }
    if (element.type === 'LinkButton') rows.push([{ text: String(element.props.label), url: String(element.props.url) }])
  }
  const text = cardText(card).split('\n').filter((line) => !line.startsWith('Reply with:') && !/^[^:]+: https?:\/\/\S+$/.test(line)).join('\n').replaceAll('**', '')
  return { text: text.slice(0, 4096) || '—', ...rows.length && { reply_markup: { inline_keyboard: rows.slice(0, 8) } } }
}
