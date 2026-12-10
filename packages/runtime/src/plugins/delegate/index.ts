import { sql, type Kysely } from 'kysely'
import * as z from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { IdParams } from '../../server/platform/responses.ts'
import { who } from '../../server/team/identity.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { askOf, coderRuns, continueRun, GO_ON, runRow, startRun, statusOf, stopRun } from './run.ts'

const NAMES = { claude: 'Claude Code', codex: 'Codex' } as const

const GUIDE = `delegate runs Claude Code or Codex on your computer and shows it as a card in the chat: its plan, the step it's on, the files it changed and what it made.
- args is the command, like ["claude", "-p", "Fix the failing checkout test and run the tests"] or ["codex", "exec", "Make a hero image"]; cwd is the folder it works in. OpenHut adds the output, session and permission flags.
- When the person names one, use it, even for a small edit. Otherwise hand it code work and do small text edits yourself. You lead: give it the goal, how to check it's done, and whether to build.
- It returns at once with a run id. The card updates by itself, and you get a message in this chat when it finishes or is cut off. Don't wait, sleep or poll, and don't narrate its steps: tell the person it's started and end your turn.
- delegate with id and no args says where a run stands. With id and args it carries on in that run's session with a new prompt, on the same card. With id and stop: true it stops it.
- If it was cut off, carry on with id and args like ["claude", "Carry on where you stopped"].
- Never start claude or codex in the terminal: only delegate puts its card in the chat.
- Answer its questions yourself when you can; ask the person only for decisions that are theirs. Read the diff before you call it done.
- If it made a page, publish it with publish_artifact and run set to the run id, so the page shows on its card.`

async function migrate(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists coder_run (id text primary key, agent_id text not null references agent(id) on delete cascade, thread_id text not null, message_id text not null,
    coder text not null, title text not null, repo text not null, status text not null default 'working', state text not null, read_to integer not null default 0,
    restarts integer not null default 0, started_at timestamptz not null default now(), answered_at timestamptz not null default now(), finished_at timestamptz)`.execute(db)
  await sql`create index if not exists coder_run_working on coder_run (status) where status = 'working'`.execute(db)
}

const chatOf = (origin: unknown): string | undefined => typeof origin === 'object' && origin !== null && 'chat_id' in origin && typeof origin.chat_id === 'string' ? origin.chat_id.split('.')[0] : undefined

async function onFor({ agentId, coder }: { agentId: string; coder: 'claude' | 'codex' }): Promise<string | undefined> {
  const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', agentId).executeTakeFirstOrThrow()
  return coders.includes(coder) ? undefined : `${NAMES[coder]} is off for you. Ask to turn it on with ${askOf(NAMES[coder])}.`
}

const controller: FastifyPluginAsyncZod = async (app) => {
  const mine = async ({ req, id }: { req: Parameters<typeof who>[0]; id: string }) => {
    const row = await runRow({ id })
    if (!row) throw new HttpError(404, 'That run doesn\'t exist.')
    await agentService.get({ actor: await who(req), id: row.agent_id })
    return row
  }
  app.post('/:id/stop', { schema: { params: IdParams } }, async (req) => ({ said: await stopRun({ row: await mine({ req, id: req.params.id }) }) }))
  app.post('/:id/resume', { schema: { params: IdParams } }, async (req) => {
    const row = await mine({ req, id: req.params.id })
    return { said: await continueRun({ row, args: [row.coder, GO_ON], env: 'CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1 ' }) }
  })
}

export const delegate = definePlugin({
  name: 'delegate',
  migrate,
  start: () => coderRuns.start(),
  routes: () => ({ '/api/delegate': controller }),
  skill: { description: 'Run Claude Code or Codex in a folder and show it as a card in the chat: start, check, carry on or stop a run.', guide: GUIDE },
  tools: {
    delegate: defineTool({
      description: 'Run Claude Code or Codex on your computer: args is the command, like ["claude", "-p", "Fix the build"]. Returns at once; its card shows in the chat as it works and you get a message here when it finishes. With id: no args says where that run stands, args carries on in its session, stop: true stops it.',
      input: {
        args: z.array(z.string()).max(200).optional().describe('The command: "claude" or "codex" first, then its arguments and the prompt.'),
        cwd: z.string().optional().describe('The folder it works in, like ~/openhut. Needed for a new run.'),
        id: z.string().optional().describe('An earlier run, to check on it, carry on in its session, or stop it.'),
        stop: z.boolean().optional().describe('With id: stop that run.'),
      },
      run: async ({ args = [], cwd, id, stop }, { agent, origin }) => {
        const threadId = threadService.turnOf(agent.id)?.threadId ?? chatOf(origin) ?? agent.id
        if (id) {
          const row = await runRow({ agentId: agent.id, id })
          if (!row) return `There's no run ${id}.`
          if (stop) return stopRun({ row })
          if (!args.length) return statusOf({ row })
          return (await onFor({ agentId: agent.id, coder: row.coder as 'claude' | 'codex' })) ?? continueRun({ row, args, threadId })
        }
        const coder = args[0]
        if (coder !== 'claude' && coder !== 'codex') return 'delegate runs claude or codex: start args with one of them. Use the terminal for other commands.'
        if (!cwd) return 'Give cwd, the folder it works in.'
        return (await onFor({ agentId: agent.id, coder })) ?? startRun({ agentId: agent.id, threadId, coder, args, cwd })
      },
    }),
  },
})
