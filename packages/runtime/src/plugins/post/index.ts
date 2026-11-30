import { sql } from 'kysely'
import * as z from 'zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { channelService } from '../../server/channels/channel-service.ts'
import { chat } from '../../server/chat/index.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'

export const post = definePlugin({
  name: 'post',
  migrate: async (db) => {
    await sql`create table if not exists post_incident (agent_id text not null references agent(id) on delete cascade, chat_id text not null, key text not null,
      message_id text not null, created_at timestamptz not null default now(), primary key (agent_id, chat_id, key))`.execute(db)
  },
  tools: {
    post_message: defineTool({
      local: true,
      description: 'Post a message in one of your own channels without being asked there first, like a report for the team. get_self\'s postTo lists where you can post. You can\'t post anywhere else. Post only when a person needs to know something new or act. Never post "nothing to do", "no action needed", "outside cause", "still red, no change", "I\'m watching it" or "will confirm later".',
      input: {
        channel: z.string().max(40).describe('The channel id from postTo.'),
        chat: z.string().max(200).optional().describe('The chat from postTo. Leave out for the channel\'s first one.'),
        message: z.string().trim().min(1, 'Send the message to post.').describe('What to post, in plain words.'),
        incident: z.string().trim().min(1).max(100).optional().describe('A short key for what this is about, like "Chat Evals on main" or "SRE-380". The first post with a key starts a thread; later posts with the same key go in it.'),
        resolved: z.boolean().optional().describe('True when this post says the incident is over. The next post with its key starts a new thread.'),
      },
      run: async ({ channel, chat: room, message, incident, resolved }, { agent }) => {
        const found = await channelService.postTarget({ agentId: agent.id, channel, chat: room })
        log.info({ event: 'message.posted', agent: agent.id, channel: found.channel })
        const [platform, chatId = ''] = found.target.split(/:(.*)/)
        if (platform !== 'discord') return { send: { target: found.target, message } }
        const top = { platform, chat_id: chatId, chat_name: found.place }
        const key = incident?.toLowerCase()
        const open = key && await db.selectFrom('post_incident').select('message_id').where('agent_id', '=', agent.id).where('chat_id', '=', chatId).where('key', '=', key).executeTakeFirst()
        const thread = open ? await chat.refOf({ agentId: agent.id, place: top, messageId: open.message_id }) : undefined
        const messageId = await chat.send({ agentId: agent.id, place: { ...top, ...thread && { thread_id: thread } }, text: message })
        if (key && resolved) await db.deleteFrom('post_incident').where('agent_id', '=', agent.id).where('chat_id', '=', chatId).where('key', '=', key).execute()
        else if (key && !thread) await db.insertInto('post_incident').values({ agent_id: agent.id, chat_id: chatId, key, message_id: messageId }).onConflict((oc) => oc.columns(['agent_id', 'chat_id', 'key']).doUpdateSet({ message_id: messageId })).execute()
        return `Posted in ${found.place}${thread ? `, in the thread for ${incident}` : ''}.`
      },
    }),
  },
})
