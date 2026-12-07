import { sql } from 'kysely'
import * as z from 'zod'
import type { Place } from '@openhut/common/channels/channel.ts'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { channelService, type PostTarget } from '../../server/channels/channel-service.ts'
import { cardOf, cardText } from '../../server/cards/card-service.ts'
import { chat } from '../../server/chat/index.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { moveToInstructions } from './move.ts'

const KEPT_MS = 30 * 86_400_000

export const post = definePlugin({
  name: 'post',
  migrate: async (db) => {
    await sql`create table if not exists post_incident (agent_id text not null references agent(id) on delete cascade, chat_id text not null, key text not null,
      message_id text not null, created_at timestamptz not null default now(), primary key (agent_id, chat_id, key))`.execute(db)
    await sql`create table if not exists agent_post (seq bigserial primary key, agent_id text not null references agent(id) on delete cascade, platform text not null, chat_id text not null,
      place text not null, text text not null, incident text, created_at timestamptz not null default now())`.execute(db)
    await sql`create index if not exists agent_post_agent on agent_post (agent_id, created_at desc)`.execute(db)
  },
  start: () => void moveToInstructions().catch((err: unknown) => log.warn({ event: 'post.move_failed', error: messageOf(err) })),
  afterTurn: async ({ agentId, since }) => {
    const rows = await db.selectFrom('agent_post').select(['platform', 'chat_id', 'place', 'text']).where('agent_id', '=', agentId).where('created_at', '>=', since).orderBy('seq').execute()
    return rows.length ? { type: 'data-notified', data: rows.map((row) => ({ place: { platform: row.platform, chat_id: row.chat_id, chat_name: row.place }, text: row.text })) } : undefined
  },
  tools: {
    post_message: defineTool({
      local: true,
      description: 'Post a message for people to see in one of your channels: a routine\'s result, a webhook alert, a report for the team. Where to post usually comes from your instructions or the routine\'s instructions; get_self\'s postTo lists every place you can post, and you can\'t post anywhere else. Don\'t use it to answer the chat you\'re in. Post only when a person needs to know something new or act. Never post "nothing to do", "no action needed", "outside cause", "still red, no change", "I\'m watching it" or "will confirm later": reply [SILENT] instead. One incident is one post: give every update the same incident key, so they go in its thread, and resolved when it\'s over. To post a card, which Discord and Slack show as a real card, end message with one ```spec block, the same card format as your chat replies. Post a digest, a report or anything with sections as a card, with one short line of text before it.',
      input: {
        place: z.string().trim().max(200).optional().describe('Where to post: a channel name like #alerts, or a chat from postTo. Leave it out only when your instructions name no place.'),
        message: z.string().trim().min(1, 'Send the message to post.').max(8000).describe('What to post, in plain words. For a card, end it with one ```spec block, the same format as a card in a chat reply.'),
        incident: z.string().trim().min(1).max(100).optional().describe('A short key for what this is about, like "Chat Evals on main" or "SRE-380". The first post with a key starts a thread; later posts with the same key go in it.'),
        resolved: z.boolean().optional().describe('True when this post says the incident is over. The next post with its key starts a new thread.'),
      },
      run: async ({ place, message, incident, resolved }, { agent }) => {
        const targets = await channelService.postTargets({ agentId: agent.id })
        const found = place ? targets.find(named(place)) : await usualOf({ agentId: agent.id, targets })
        if (!found) return { text: `${place ? `You can't post in ${place}.` : 'Say where to post with place.'} ${targets.length ? `Pass place as one of: ${targets.map((each) => each.place).join(', ')}.` : 'You aren\'t in any channel you can post in. Ask your owner to add one.'}`, isError: true }
        const { rest, card, broken } = cardOf(message)
        if (broken) return { text: 'The card in message isn\'t valid. Fix the spec block, or post plain text.', isError: true }
        log.info({ event: 'message.posted', agent: agent.id, channel: found.channel })
        const [platform, chatId = ''] = found.target.split(/:(.*)/)
        if (platform !== 'discord' && (agent.harness ?? 'hermes') !== 'hermes') return { text: `You can post only in Discord channels, not in ${found.place}.`, isError: true }
        await db.deleteFrom('agent_post').where('created_at', '<', new Date(Date.now() - KEPT_MS)).execute()
        await db.insertInto('agent_post').values({ agent_id: agent.id, platform, chat_id: found.chat, place: found.place, text: card ? [rest, cardText(card)].filter(Boolean).join('\n\n') : message, incident: incident ?? null }).execute()
        if (platform !== 'discord') return { send: { target: found.target, message } }
        const top = { platform, chat_id: chatId, chat_name: found.place }
        const key = incident?.toLowerCase()
        const open = key && await db.selectFrom('post_incident').select('message_id').where('agent_id', '=', agent.id).where('chat_id', '=', chatId).where('key', '=', key).executeTakeFirst()
        const thread = open ? await chat.refOf({ agentId: agent.id, place: top, messageId: open.message_id }) : undefined
        const messageId = await chat.send({ agentId: agent.id, place: { ...top, ...thread && { thread_id: thread } }, text: rest, ...card && { card } })
        if (key && resolved) await db.deleteFrom('post_incident').where('agent_id', '=', agent.id).where('chat_id', '=', chatId).where('key', '=', key).execute()
        else if (key && !thread) await db.insertInto('post_incident').values({ agent_id: agent.id, chat_id: chatId, key, message_id: messageId }).onConflict((oc) => oc.columns(['agent_id', 'chat_id', 'key']).doUpdateSet({ message_id: messageId })).execute()
        return `Posted in ${found.place}${thread ? `, in the thread for ${incident}` : ''}.`
      },
    }),
  },
})

function named(place: string): (target: PostTarget) => boolean {
  const wanted = place.replace(/^#/, '').trim().toLowerCase()
  return (target) => target.chat === place || target.channel === place || target.place.replace(/^#/, '').toLowerCase() === wanted
}

async function usualOf({ agentId, targets }: { agentId: string; targets: PostTarget[] }): Promise<PostTarget | undefined> {
  const row = await db.selectFrom('agent').select('notify').where('id', '=', agentId).executeTakeFirst()
  const usual = row?.notify ? (JSON.parse(row.notify) as { default?: Place | null }).default : null
  return usual ? targets.find((each) => each.target.startsWith(`${usual.platform}:`) && each.chat === usual.chat_id) : undefined
}
