import * as z from 'zod'
import { CARD_PROMPT } from '@openhut/common/cards/card.ts'
import { APP_PLATFORM, defineAsk, definePlugin } from '../../core/plugin.ts'
import { cardService } from '../../server/cards/card-service.ts'

const Clicked = z.object({
  channel: z.object({ id: z.string() }).optional(),
  message: z.object({ ts: z.string().optional(), thread_ts: z.string().optional() }).optional(),
  user: z.object({ id: z.string() }).optional(),
  team: z.object({ id: z.string() }).optional(),
})

const Card = z.object({
  icon: z.string().min(1).max(40).optional().describe('An app it\'s about, like gmail, github, slack or linear, or one of clock, bell, chat, spark, check.'),
  title: z.string().trim().min(3).max(120).describe('A plain question they answer, like "How should the nightly security scan get past the staging captcha?".'),
  text: z.string().max(2000).optional().describe('Why it matters, in one or two plain sentences. No ticket or PR numbers, tool names or acronyms: those go in the task.'),
  draft: z.string().max(8000).optional().describe('Text you wrote that they can edit before they answer, like an email.'),
  actions: z.array(z.object({
    label: z.string().trim().min(1).max(60).describe('The button, worded as their answer, like "Use a test login".'),
    hint: z.string().trim().max(120).optional().describe('What happens if they pick this, in one plain sentence.'),
    recommended: z.boolean().optional().describe('Set on at most one action you\'d pick.'),
    reply: z.string().trim().min(1).max(1000).describe('What the button says back to you, in their words, like "Send this to Nora: {draft}". {draft} becomes the draft with their edits.'),
    icon: z.string().min(1).max(40).optional(),
  })).min(1, 'Every card needs a button. Add an action, or don\'t send a card.').max(4),
})
  .refine((card) => card.draft !== undefined || card.actions.every((action) => !action.reply.includes('{draft}')), 'A reply uses {draft}, so send a draft too.')
  .refine((card) => card.actions.filter((action) => action.recommended).length <= 1, 'Recommend one action at most.')

export const cards = definePlugin({
  name: 'cards',
  skill: { description: 'Load before you put a card (a ```spec block) in a reply, or ask a person a decision on a card in their Inbox.', guide: CARD_PROMPT },
  asks: {
    send_card: defineAsk({
      input: Card,
      answer: z.object({ reply: z.string().trim().min(1).max(10_000) }),
      anyone: () => true,
      replies: true,
      tool: 'Ask a person something on a card in their OpenHut Inbox, when you need a decision, a pick or an OK to carry on. Write it for someone who hasn\'t seen the work: a plain question, why it matters, and buttons that read as answers, each with a hint. You write the reply each button sends you. Don\'t add a button to talk it over: they can always reply in their own words. Never for news, updates or results: say those in the chat. Never for an action in an app that asks first: call the tool, and OpenHut asks.',
      title: ({ input }) => input.title,
      run: async ({ answer }) => answer.reply,
    }),
  },
  on: {
    'reply.drafted': async ({ event: { text, source } }) => {
      if (!source || source.platform === APP_PLATFORM) return undefined
      const rendered = cardService.render({ text }).text
      return rendered === text ? undefined : { text: rendered }
    },
  },
  slackAction: {
    prefix: 'card:',
    run: async ({ body, action }) => {
      const { channel, message, user, team } = Clicked.parse(body)
      const chat = channel?.id ?? ''
      return {
        text: action.value ?? '',
        origin: { platform: 'slack', chat_id: chat, chat_type: chat.startsWith('D') ? 'dm' : 'group', user_id: user?.id, thread_id: message?.thread_ts ?? message?.ts, scope_id: team?.id },
      }
    },
  },
})
