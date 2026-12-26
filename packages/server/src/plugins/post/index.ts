import { sql } from 'kysely'
import * as z from 'zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { channelService, type PostTarget } from '../channels/channel-service.ts'
import { cardOf, cardText } from '../cards/card-service.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { chat } from '../chat/flush.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'

const KEPT_MS = 30 * 86_400_000

export const post = definePlugin({
  name: 'post',
  skill: { description: 'Post a message in one of your channels: a routine\'s result, a webhook alert, a report for the team.' },
  migrate: async (db) => {
    await sql`create table if not exists incident (agent_id text not null references agent(id) on delete cascade, chat_id text not null, key text not null,
      message_id text not null, created_at timestamptz not null default now(), primary key (agent_id, chat_id, key))`.execute(db)
    await sql`create table if not exists post (seq bigserial primary key, agent_id text not null references agent(id) on delete cascade, platform text not null, chat_id text not null,
      place text not null, text text not null, incident text, created_at timestamptz not null default now())`.execute(db)
    await sql`create index if not exists agent_post_agent on post (agent_id, created_at desc)`.execute(db)
  },
  afterTurn: async ({ botId, since }) => {
    const rows = await db.selectFrom('post').select(['platform', 'chat_id', 'place', 'text']).where('agent_id', '=', botId).where('created_at', '>=', since).orderBy('seq').execute()
    return rows.length ? { type: 'data-notified', data: rows.map((row) => ({ place: { platform: row.platform, chat_id: row.chat_id, chat_name: row.place }, text: row.text })) } : undefined
  },
  tools: {
    post_message: defineTool({
      description: 'Post a message for people to see in one of your channels: a routine\'s result, a webhook alert, a report for the team. Where to post usually comes from your instructions or the routine\'s instructions; self\'s postTo lists every place you can post, and you can\'t post anywhere else. Don\'t use it to answer the chat you\'re in. Post only when a person needs to know something new or act. Never post "nothing to do", "no action needed", "outside cause", "still red, no change", "I\'m watching it" or "will confirm later": reply [SILENT] instead. Give every incident update the same incident key so updates go in its thread. Set resolved when it\'s over. Use the same card format as in chat when a short update is easier to scan as a card.',
      input: {
        place: z.string().trim().max(200).optional().describe('Where to post: a channel name like #alerts, or a chat from postTo. Leave it out only when your instructions name no place.'),
        message: z.string().trim().min(1, 'Send the message to post.').max(8000).describe('What to post, in plain words. For a card, end it with one ```spec block, the same format as a card in a chat reply.'),
        incident: z.string().trim().min(1).max(100).optional().describe('A short key for what this is about, like "Chat Evals on main" or "SRE-380". The first post with a key starts a thread; later posts with the same key go in it.'),
        resolved: z.boolean().optional().describe('True when this post says the incident is over. The next post with its key starts a new thread.'),
      },
      run: async ({ place, message, incident, resolved }, { bot, origin }) => {
        const turn = await threadService.turnOf({ botId: bot.id, origin })
        if (turn?.privateTask) return { text: 'This follow-up is private. Leave the draft here for review.', isError: true }
        const targets = await channelService.postTargets({ botId: bot.id })
        const found = place ? targets.find(named(place)) : undefined
        if (!found) return { text: `${place ? `You can't post in ${place}.` : 'Say where to post with place.'} ${targets.length ? `Pass place as one of: ${targets.map((each) => each.place).join(', ')}.` : 'You aren\'t in any channel you can post in. Ask your owner to add one.'}`, isError: true }
        const { rest, card, broken } = cardOf(message)
        if (broken) return { text: 'The card in message isn\'t valid. Fix the spec block, or post plain text.', isError: true }
        log.info({ event: 'message.posted', agent: bot.id, channel: found.channel })
        const [platform, chatId = ''] = found.target.split(/:(.*)/)
        await db.deleteFrom('post').where('created_at', '<', new Date(Date.now() - KEPT_MS)).execute()
        await db.insertInto('post').values({ agent_id: bot.id, platform, chat_id: found.chat, place: found.place, text: card ? [rest, cardText(card)].filter(Boolean).join('\n\n') : message, incident: incident ?? null }).execute()
        const top = { platform, chat_id: chatId, chat_name: found.place }
        const key = platform === 'discord' ? incident?.toLowerCase() : undefined
        const open = key && await db.selectFrom('incident').select('message_id').where('agent_id', '=', bot.id).where('chat_id', '=', chatId).where('key', '=', key).executeTakeFirst()
        const thread = open ? await chat.refOf({ botId: bot.id, place: top, messageId: open.message_id }) : undefined
        const messageId = await chat.send({ botId: bot.id, place: { ...top, ...thread && { thread_id: thread } }, text: rest, ...card && { card } })
        if (key && resolved) await db.deleteFrom('incident').where('agent_id', '=', bot.id).where('chat_id', '=', chatId).where('key', '=', key).execute()
        else if (key && !thread) await db.insertInto('incident').values({ agent_id: bot.id, chat_id: chatId, key, message_id: messageId }).onConflict((oc) => oc.columns(['agent_id', 'chat_id', 'key']).doUpdateSet({ message_id: messageId })).execute()
        return `Posted in ${found.place}${thread ? `, in the thread for ${incident}` : ''}.`
      },
    }),
  },
})

function named(place: string): (target: PostTarget) => boolean {
  const wanted = place.replace(/^#/, '').trim().toLowerCase()
  return (target) => target.chat === place || target.channel === place || target.place.replace(/^#/, '').toLowerCase() === wanted
}
