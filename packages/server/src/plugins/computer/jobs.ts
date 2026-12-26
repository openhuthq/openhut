import { durable } from '../../core/durable.ts'
import { sleep } from '../../server/bots/sleep.ts'
import { agentd } from '../../computers/runtime.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { newId } from '../../server/platform/secrets.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { inbox } from '../inbox/inbox.ts'
import { quoted } from '../coders/adapter.ts'
import { NEEDS_NODE, WATCH } from '../coders/run.ts'

const DIR = '$HOME/.openhut/jobs'
const CHECK_MS = 10 * 60_000
const TAIL_LINES = 20
const TAIL_CHARS = 3000
export const JOB_ID = /^job_[a-z0-9]{1,20}$/

type Meta = { threadId: string; description: string }

const checked = durable<{ agentId: string; id: string }>('job-check', 'latest', async ({ agentId: botId, id }) => {
  if (!await jobs.ended({ botId, id })) await checked.send(id, { agentId: botId, id }, { afterMs: CHECK_MS })
})

export const jobs = {
  async start({ botId, origin, command, description }: { botId: string; origin: unknown; command: string; description: string }): Promise<string> {
    const threadId = await threadService.callerThread({ botId, origin })
    const id = newId('job')
    const file = `${DIR}/${id}`
    const meta = JSON.stringify({ threadId, description } satisfies Meta)
    const start = `printf %s ${quoted(meta)} > ${file}.json; command -v setsid >/dev/null && S=setsid || set -m; nohup $S node -e ${quoted(WATCH)} ${id} ${file}.log ${quoted(command)} > /dev/null 2>&1 < /dev/null & echo $! > ${file}.pid`
    const ran = await agentd.exec({ id: botId, timeoutMs: 30_000, command: `${NEEDS_NODE}mkdir -p ${DIR} && cd ~ && (${start})` })
    if (ran.code !== 0) throw new HttpError(502, `The command didn't start: ${ran.output}`)
    sleep.hold(botId, id, CHECK_MS + 60_000)
    await checked.send(id, { agentId: botId, id }, { afterMs: CHECK_MS })
    return `Running in the background as ${id}. End your turn now: when it exits, you get its exit code and last lines here.`
  },

  async ended({ botId, id }: { botId: string; id: string }): Promise<boolean> {
    if (!JOB_ID.test(id)) return true
    await sleep.awake(botId)
    const f = `${DIR}/${id}`
    const ran = await agentd.exec({ id: botId, timeoutMs: 30_000, command: `if mv ${f}.log.exit ${f}.told 2>/dev/null; then echo "exit $(cat ${f}.told)"; elif kill -0 "$(cat ${f}.pid 2>/dev/null)" 2>/dev/null; then echo running; exit; elif [ -e ${f}.told ]; then echo told; exit; else echo lost > ${f}.told; echo lost; fi; cat ${f}.json; echo; tail -n ${TAIL_LINES} ${f}.log 2>/dev/null` })
    const [state = '', metaLine = '', ...tail] = ran.output.split('\n')
    if (state === 'running') sleep.hold(botId, id, CHECK_MS + 60_000)
    if (ran.code !== 0 || state === 'running') return false
    sleep.hold(botId, id, 0)
    if (state === 'told') return true
    const meta = parsed(metaLine)
    if (!meta || !await owns({ botId, threadId: meta.threadId })) return true
    const code = state.startsWith('exit ') ? state.slice(5) : undefined
    const outcome = code === undefined ? 'stopped without an exit code, most likely because the computer restarted' : `exited with code ${code}`
    const last = tail.join('\n').trim().slice(-TAIL_CHARS)
    const text = `Background job ${id} (${meta.description}) ${outcome}.${last ? `\nIts last lines:\n${last}` : ''}`
    await inbox.receive({ botId, where: meta.threadId, said: [{ ref: `job:${id}`, at: new Date(), author: 'Background job', text, meta: { wake: true, silent: true } }] })
    return true
  },
}

function parsed(line: string): Meta | undefined {
  try {
    const value = JSON.parse(line) as Partial<Meta>
    return typeof value.threadId === 'string' ? { threadId: value.threadId, description: String(value.description ?? '').slice(0, 200) } : undefined
  } catch {
    return undefined
  }
}

async function owns({ botId, threadId }: { botId: string; threadId: string }): Promise<boolean> {
  return threadId === botId || !!await db.selectFrom('thread').select('id').where('id', '=', threadId).where('agent_id', '=', botId).executeTakeFirst()
}
