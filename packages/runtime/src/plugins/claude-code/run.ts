import { coderName, runOf, type CoderRun } from '@openhut/common/threads/coder.ts'
import { sleep } from '../../server/agents/sleep.ts'
import { agentd } from '../../server/platform/agentd.ts'
import { partFeed } from '../../server/threads/work.ts'

const DIR = '$HOME/.openhut/coder'
const POLL_MS = 3000
const WAIT_MS = 20 * 60_000

type Coder = CoderRun['coder']
type Where = { agentId: string; threadId: string | undefined }

const quoted = (value: string): string => `'${value.replaceAll('\'', '\'\\\'\'')}'`

export async function startRun({ agentId, threadId, coder, command, brief, repo, title, resume }: Where & { coder: Coder; command: (x: { brief: string; session?: string }) => string; brief: string; repo: string; title: string; resume?: string }): Promise<string> {
  const session = resume ? (await read({ agentId, coder, id: resume })).session : undefined
  if (resume && !session) return `Run ${resume} has no session to continue. Start a new run.`
  const id = `cr_${Date.now().toString(36)}`
  const line = command({ brief: `"$(cat ${DIR}/${id}.md)"`, session })
  const show = (run: Partial<CoderRun>) => { if (threadId) partFeed.show({ agentId, threadId, part: { type: 'data-coder', id, data: { id, coder, title, status: 'working', plan: [], steps: [], text: '', files: [], ms: 0, ...run } } }) }
  show({})
  await sleep.awake(agentId)
  const started = await agentd.exec({ id: agentId, timeoutMs: 30_000, command: `mkdir -p ${DIR} && printf %s ${Buffer.from(brief).toString('base64')} | base64 -d > ${DIR}/${id}.md && printf %s ${quoted(JSON.stringify({ title, at: Date.now() }))} > ${DIR}/${id}.json && cd ${quoted(repo)} && (nohup sh -c ${quoted(line)} > ${DIR}/${id}.jsonl 2>&1 < /dev/null &)` })
  if (started.code !== 0) {
    const said = started.output.trim().slice(-500) || 'its computer gave no answer'
    show({ status: 'failed', text: `Didn't start: ${said}` })
    return `${coderName(coder)} didn't start: ${said}`
  }
  return waitRun({ agentId, threadId, coder, id })
}

export async function waitRun({ agentId, threadId, coder, id }: Where & { coder: Coder; id: string }): Promise<string> {
  const until = Date.now() + WAIT_MS
  for (;;) {
    const run = await read({ agentId, coder, id })
    if (threadId) partFeed.show({ agentId, threadId, part: { type: 'data-coder', id, data: run } })
    if (run.status !== 'working') return summary(run)
    if (Date.now() > until) return `${summary(run)}\nStill working. Call this coder's wait tool with id ${id} to keep following it.`
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

async function read({ agentId, coder, id }: { agentId: string; coder: Coder; id: string }): Promise<CoderRun> {
  const ran = await agentd.exec({ id: agentId, timeoutMs: 30_000, command: `cat ${DIR}/${id}.json && echo && cat ${DIR}/${id}.jsonl` })
  if (ran.code !== 0) return { id, coder, title: 'Interrupted', status: 'failed', plan: [], steps: [], files: [], ms: 0, text: ran.output.trim().slice(-500) || 'Its computer gave no answer.' }
  const [head = '', ...rest] = ran.output.split('\n')
  const meta = JSON.parse(head.startsWith('{') ? head : '{}') as { title?: string; at?: number }
  return { id, title: meta.title ?? coderName(coder), ms: meta.at ? Date.now() - meta.at : 0, ...runOf({ coder, log: rest.join('\n') }) }
}

function summary(run: CoderRun): string {
  const files = run.files.map((file) => `${file.path} +${file.added} -${file.removed}`).join(', ')
  return [`${coderName(run.coder)} run ${run.id}: ${run.status}.`, run.text && `It said: ${run.text}`, files && `Files: ${files}.`, run.session && `Follow up with resume: "${run.id}".`].filter(Boolean).join('\n')
}
