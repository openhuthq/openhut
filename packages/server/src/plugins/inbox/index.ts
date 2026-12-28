import * as z from 'zod'
import { WebhookThreads } from '@openhut/common/webhooks/webhook.ts'
import { ask } from '../../core/asks.ts'
import { AskDescription, defineAsk, definePlugin, defineTool, TargetBot } from '../../core/plugin.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { routineService } from './routines.ts'
import { inboxService, urlOf } from './inbox-service.ts'
import { inboxReceiver, routineController, webhookController } from './inbox-controller.ts'
import { briefing } from './briefing.ts'
import { createTables } from './tables.ts'
import { WEBHOOK_SETUP_PROMPT } from '@openhut/common/webhooks/webhook.ts'
import { setupCard, SetupInput, showWebhookSetup } from './setup.ts'

const FUNCTION = z.string().max(2000)
const ROUTINE_PROMPT = `Schedule a routine whenever something needs a follow-up later: a promise you made, a reply you\'re waiting on, a date someone mentioned. Don\'t wait to be asked. Then tell the person in one line what you set up. Check routine with no arguments first, and don\'t set up the same follow-up twice. Each run goes to Main chat. Include enough context in the plan to run it there. If people should see the result somewhere, write in the plan where to post it, like "Post the summary in #ops", and post it with post_message. To change a routine you have (its plan, name or timing), pass its id with name and plan instead of cancelling it and making a new one: it keeps its id and the owner\'s end date. A webhook\'s calls reach Main for review. The raw payload stays available in a thread per group or per call. Use group (the default) for related events and each for independent calls. To tell people about it, post with post_message where your instructions say. Once one is approved, call webhook with its id and setup to show the person how to set it up. A call\'s own X-Group-Key and X-Fingerprint headers (or top-level "x-group-key" and "x-fingerprint" fields in its JSON body) win over thread and fingerprint.`
const THREADS = z.enum(WebhookThreads.options).describe('group (the default) keeps related calls in one thread: alerts, CI runs, pull requests, reports. each starts a new thread per call: forms, orders, signups.')

export const inbox = definePlugin({
  name: 'inbox',
  skill: { description: 'Share a quiet finding from Main, schedule a follow-up, or set up a webhook.', guide: `${ROUTINE_PROMPT}\n\n${WEBHOOK_SETUP_PROMPT}` },
  migrate: createTables,
  bot: () => ({ instructions: briefing.instructions }),
  routes: () => ({ '/api/briefings': briefing.controller, '/api/routines': routineController, '/api/webhooks': webhookController, '/inbox': inboxReceiver }),
  start: () => inboxService.start(),
  afterTurn: async (input) => setupCard(input),
  tools: {
    get brief() { return briefing.tool },
    routine: defineTool({
      description: 'List your routines (no arguments), schedule one (name, plan, and at or cron), or pass an id to run it now, cancel it or move_to another bot.',
      input: {
        name: z.string().min(1).max(80).optional().describe('Starts with a verb, plain words: "Chase Acme on invoice #4471".'),
        plan: z.string().min(1).max(2000).optional().describe('Written to yourself: what to check, when to speak up, where to post, when to stop.'),
        at: z.string().max(40).optional().describe('ISO time with an offset, for a one-time routine, like 2026-11-28T09:00:00+01:00.'),
        cron: z.string().max(100).optional().describe('Minute hour day month weekday, in the team\'s time zone (the result names it; tell the person times in it), for a repeating one, like 0 10 * * 1-5. At most every 15 minutes.'),
        until: z.string().max(40).optional().describe('ISO time; a repeating routine stops then. At most 90 days ahead, the default.'),
        id: z.string().max(40).optional().describe('A routine\'s id, like rt_ab12cd34. With name and plan, it changes that routine in place.'),
        run: z.boolean().optional().describe('With id: run it now, once, to check it works. Its schedule stays the same.'),
        cancel: z.string().max(200).optional().describe('With id: cancel it, with a short past-tense reason for the log, like "Paid on Nov 26". Tell the chat first.'),
        move_to: TargetBot.optional().describe('With id: the bot that takes it over, keeping its schedule and plan. Needs approval.'),
        description: AskDescription.optional(),
      },
      run: async ({ name, plan, at, cron, until, id, run, cancel, move_to, description }, { bot, origin }) => {
        if (name || plan) {
          if (!name || !plan) return 'Scheduling needs name and plan, plus at or cron.'
          return routineService.schedule({ botId: bot.id, input: { name, plan, at, cron, until, replaces: id, origin } })
        }
        if (!id) return routineService.listForBot({ botId: bot.id })
        if (run) {
          await routineService.runNow({ botId: bot.id, id })
          return 'Started. Finish this reply; the run comes next.'
        }
        if (cancel) return routineService.cancel({ botId: bot.id, id, reason: cancel })
        if (move_to) return ask({ kind: 'move_routine', input: { routine: id, to: move_to }, description, bot, origin })
        return 'With id, send run: true, cancel (a reason) or move_to. To change it, send name and plan with the id.'
      },
    }),
    webhook: defineTool({
      description: 'Ask for a webhook another service calls (name), or pass an id to show a person its setup (setup) or set how its calls group into threads (threads, filter, fingerprint, thread, card).',
      input: {
        name: z.string().trim().min(1).max(60).optional().describe('For a new one: what calls it, in a few words, like "DigitalOcean Postgres alerts".'),
        threads: THREADS.optional(),
        id: z.string().max(40).optional().describe('The webhook\'s id, like wh_ab12cd34.'),
        setup: SetupInput.optional().describe('With id: show the person how to set it up in the other service. In the app it\'s a card with the real address and a copyable secret.'),
        filter: FUNCTION.optional().describe('Truthy keeps a call; the rest are counted as skipped and never wake you: p => p.action === "completed".'),
        fingerprint: FUNCTION.optional().describe('A string; calls with the same one are one event, counted as seen again instead of waking you: p => `${p.workflow_run.id}/${p.workflow_run.run_attempt}`. The default is the delivery id, else the body.'),
        thread: FUNCTION.optional().describe('A string; calls with the same one share a thread: DigitalOcean p => `${p.subject}/${p.data.alert_rule_name}`. Leave it empty to keep every call in one thread.'),
        card: FUNCTION.optional().describe('What a call shows as: p => ({ title, status, details, link, icon }). title also names a new thread; icon is a simple-icons slug like "github" or "digitalocean".'),
        description: AskDescription.optional(),
      },
      run: async ({ name, threads, id, setup, description, ...rules }, { bot, origin }) => {
        if (!id) {
          if (!name) return 'Send name to ask for a new webhook, or id to show or change one.'
          return ask({ kind: 'add_webhook', input: { name, threads }, description, bot, origin })
        }
        if (setup) return showWebhookSetup({ botId: bot.id, origin, webhookId: id, setup })
        return inboxService.setThreads({ botId: bot.id, id, threads, ...rules })
      },
    }),
  },
  asks: {
    move_routine: defineAsk({
      input: z.object({ routine: z.string().min(1).max(60).describe('The routine\'s id, from routine.'), to: TargetBot.describe('The bot that takes it over.') }),
      answer: z.object({}),
      anyone: () => true,
      title: async ({ botId, input, applied }) => {
        const [row, to] = await Promise.all([routineOf(input.routine), botService.named({ from: botId, name: input.to })])
        return `${applied ? 'Moved' : 'Move'} ${row.name} to ${to.name}`
      },
      run: async ({ actor, ask }) => {
        const [row, to] = await Promise.all([routineOf(ask.input.routine), botService.named({ from: ask.agentId, name: ask.input.to })])
        await botService.requireOwner({ actor, id: row.agent_id })
        await botService.requireOwner({ actor, id: to.id })
        await routineService.move({ id: row.id, to: to.id })
        return `${row.name} now runs on ${to.name}.`
      },
    }),
    add_webhook: defineAsk({
      input: z.object({ name: z.string().trim().min(1).max(60).describe('What calls it, in a few words: "DigitalOcean Postgres alerts".'), threads: THREADS.optional() }),
      title: ({ input }) => `Add a webhook named ${input.name}`,
      run: async ({ actor, ask: { agentId: botId, input } }) => {
        const { id } = await inboxService.createSource({ actor, agentId: botId, name: input.name, threads: input.threads })
        return `Its address is ${urlOf(id)}. ${input.threads === 'each' ? 'Each call starts a new thread' : 'Related calls share a thread'} in OpenHut. Now call webhook with id ${id} and setup so the person gets the address and secret to paste into the sender (DigitalOcean: a webhook notification channel signed with that secret).`
      },
    }),
  },
})

async function routineOf(id: string): Promise<{ id: string; name: string; agent_id: string }> {
  const row = await db.selectFrom('routine').select(['id', 'name', 'agent_id']).where('id', '=', id).executeTakeFirst()
  if (!row) throw new HttpError(404, `There's no routine ${id}. Take its id from routine.`)
  return row
}
