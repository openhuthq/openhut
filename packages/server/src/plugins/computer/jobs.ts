import { durable } from '../../core/durable.ts'
import { sleep } from '../../server/bots/sleep.ts'
import { agentd } from '../../computers/runtime.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { newId } from '../../server/platform/secrets.ts'
import { mainTurns } from '../../server/threads/main-work.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { main } from '../inbox/main.ts'
import { inbox } from '../inbox/inbox.ts'
import { quoted } from '../coders/adapter.ts'
import { killed, NEEDS_NODE, WATCH } from '../coders/run.ts'

const DIR = '$HOME/.openhut/jobs'
const CHECK_MS = 10 * 60_000
const TAIL_LINES = 20
const TAIL_CHARS = 3000
export const JOB_ID = /^job_[a-z0-9]{1,20}$/

type Meta = { threadId: string; description: string }

const checked = durable<{ agentId: string; id: string }>('job-check', 'latest', async ({ agentId: botId, id }, { last }) => {
  try {
    if (await jobs.ended({ botId, id })) return
  } catch (error) {
    if (!last) throw error
    // The computer may stay offline longer than the queue's retry window.
    if (!await db.selectFrom('agent').select('id').where('id', '=', botId).executeTakeFirst()) return
  }
  await checked.send(id, { agentId: botId, id }, { afterMs: CHECK_MS })
})

export const jobs = {
  async start({ botId, origin, command, description }: { botId: string; origin: unknown; command: string; description: string }): Promise<string> {
    const threadId = await threadService.callerThread({ botId, origin })
    const owned = await main.owns(botId, threadId)
    const startedAt = new Date()
    // A Main job must find its start receipt even if the computer loses its files.
    const id = newId('job') + (owned ? 'm' + startedAt.getTime().toString(36) : '')
    const file = `${DIR}/${id}`
    const meta = JSON.stringify({ threadId: owned ? botId : threadId, description } satisfies Meta)
    const start = `[ -e ${file}.told ] && { echo stopped; exit; }; printf %s ${quoted(meta)} > ${file}.json || exit 1; command -v setsid >/dev/null && S=setsid || set -m; nohup $S node -e ${quoted(WATCH)} ${id} ${file}.log ${quoted(command)} > /dev/null 2>&1 < /dev/null & echo $! > ${file}.pid`
    await checked.send(id, { agentId: botId, id }, { afterMs: CHECK_MS })
    const talk = await threadService.turnOf({ botId, origin })
    if (owned) {
      const turn = threadId === botId ? talk : undefined
      const taskId = threadId !== botId ? threadId : turn?.privateTask ? undefined : turn?.taskId
      await main.receive({ kind: 'start', botId, jobId: id, at: startedAt, description, workId: turn?.workId, taskId, privateDraft: turn?.privateTask, askedBy: talk?.personId })
    }
    // A transport error can arrive after launch. Let the durable check resolve it.
    const ran = await agentd.exec({ id: botId, timeoutMs: 30_000, command: `${NEEDS_NODE}mkdir -p ${DIR} && cd ~ && (${start})` })
    if (ran.code !== 0) {
      if (owned) await main.receive({ kind: 'job', botId, jobId: id, at: startedAt, failed: true, summary: `Could not start ${description}. ${ran.output}` })
      throw new HttpError(502, `The command didn't start: ${ran.output}`)
    }
    if (ran.output.trim() === 'stopped') return 'The person stopped it before it started.'
    sleep.hold(botId, id, CHECK_MS + 60_000)
    if (talk) talk.handedOut = true
    return `Running in the background as ${id}. End your turn now: when it exits, you get its exit code and last lines here.`
  },

  async stop({ botId, by }: { botId: string; by: { id: string; email: string } }): Promise<void> {
    const running = mainTurns.running(await threadService.messages(botId), botId)
    if (running.length) await sleep.awake(botId)
    for (const { id, message } of running) {
      const job = String((message.metadata as { ref?: unknown }).ref).slice('job:'.length)
      if (!JOB_ID.test(job)) continue
      const file = `${DIR}/${job}`
      // After a restart the saved process number can belong to something else.
      const holder = `$(p=$(cat ${file}.pid 2>/dev/null) && { ps -o args= -p $p || tr '\\0' ' ' < /proc/$p/cmdline; } 2>/dev/null)`
      const ran = await agentd.exec({ id: botId, timeoutMs: 30_000, command: `mkdir -p ${DIR} && if [ -s ${file}.log.exit ]; then echo ended; else touch ${file}.told && case "${holder}" in ''|*${job}*) ${killed(`${file}.pid`)};; esac; fi` })
      if (ran.code !== 0) throw new HttpError(502, 'The command didn\'t stop. Try again.')
      if (ran.output.trim() === 'ended') {
        await jobs.ended({ botId, id: job })
        continue
      }
      sleep.hold(botId, job, 0)
      await main.stopped({ botId, id, by })
    }
  },

  async ended({ botId, id }: { botId: string; id: string }): Promise<boolean> {
    if (!JOB_ID.test(id)) return true
    await sleep.awake(botId)
    const stampOfStart = /^job_[a-z0-9]{8}m([a-z0-9]{8,10})$/.exec(id)?.[1]
    const startedAt = stampOfStart && new Date(parseInt(stampOfStart, 36))
    const f = `${DIR}/${id}`
    // The watcher and the durable poll can race. Keep a stable delivery time
    // for channel cursors and jobs launched before startedAt was recorded.
    const deliveryTime = startedAt ? `echo ${startedAt.getTime()}` : `(set -C; echo ${Date.now()} > ${f}.at) 2>/dev/null || :
cat ${f}.at || exit 1`
    const command = `if [ -e ${f}.told ]; then echo told; exit
elif [ ! -e ${f}.json ]; then echo missing; exit
elif [ -s ${f}.log.exit ]; then echo "exit $(cat ${f}.log.exit)"
elif kill -0 "$(cat ${f}.pid 2>/dev/null)" 2>/dev/null; then echo running; exit
else echo lost; fi
${deliveryTime}
cat ${f}.json || exit 1
echo
tail -n ${TAIL_LINES} ${f}.log 2>/dev/null | tail -c ${TAIL_CHARS * 4}`
    const ran = await agentd.exec({ id: botId, timeoutMs: 30_000, command })
    const [state, stamp, metaLine = '', ...tail] = ran.output.split('\n')
    if (state === 'running') sleep.hold(botId, id, CHECK_MS + 60_000)
    if (ran.code !== 0 || state === 'running') return false
    sleep.hold(botId, id, 0)
    if (state === 'told') return true
    const meta = parsed(metaLine)
    if (!meta || (startedAt && meta.threadId !== botId)) {
      if (startedAt) await main.receive({ kind: 'job', botId, jobId: id, at: startedAt, failed: true, summary: `The computer lost the record for job ${id}. Check its effects before retrying.` })
      return true
    }
    const at = new Date(Number(stamp))
    if (!stamp || !Number.isFinite(at.getTime())) return false
    const code = state.startsWith('exit ') ? state.slice(5) : undefined
    const outcome = code === undefined ? 'stopped without an exit code, most likely because the computer restarted' : `exited with code ${code}`
    const last = tail.join('\n').trim().slice(-TAIL_CHARS)
    const text = `Background job ${id} (${meta.description}) ${outcome}.${last ? `\nIts last lines:\n${last}` : ''}`
    const { threadId } = meta
    if (await main.owns(botId, threadId)) {
      await main.receive({
        kind: 'job', botId, jobId: id, at, legacyThread: startedAt ? undefined : threadId, failed: code !== '0', summary: text,
      })
    } else {
      if (!await db.selectFrom('thread').select('id').where('id', '=', threadId).where('agent_id', '=', botId).executeTakeFirst()) return true
      await inbox.receive({ botId, where: threadId, said: [{ ref: `job:${id}`, at, author: 'Background job', text, meta: { wake: true, silent: true } }] })
    }
    const marked = await agentd.exec({ id: botId, timeoutMs: 30_000, command: `touch ${f}.told` })
    return marked.code === 0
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
