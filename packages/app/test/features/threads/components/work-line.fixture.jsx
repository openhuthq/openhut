import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { parse } from 'zod/mini'
import { WAITING } from '@openhut/common/threads/thread.ts'
import { AgentReply } from '@/features/threads/components/messages'
import { liveThreads, ThreadEvent } from '@/lib/thread-live'
import '@fontsource-variable/inter/wght.css'
import '@/index.css'

const root = createRoot(document.getElementById('root'))
const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
const agent = { id: 'scout', name: 'Scout', face: null }
const label = 'Compare the weekend opening hours with the spring schedule and check all holidays across the calendar'
const thread = 'calendar'
liveThreads.join(thread)

window.showWork = ({ count = 5, actor = agent.id, step = label, state = 'working', done, waiting, error, failed, stop } = {}) => {
  const calls = Array.from({ length: count }, (_, i) => ({
    id: String(i), tool: 'shell', label, past: 'Compared day ' + i, output: 'Calendar result', kind: 'read',
    status: !done && i === count - 1 ? 'running' : failed && !i ? 'failed' : 'done',
  }))
  const parts = count ? [{ type: 'data-work', data: { calls, ms: 21000, error } }] : []
  if (done && !error) parts.push({ type: 'text', text: 'All checks passed.' })
  liveThreads.receive(parse(ThreadEvent, { type: 'presence', thread, people: [], agent: { agentId: actor, state, step } }))
  root.render(<QueryClientProvider client={client}>
    <main style={{ margin: '16px auto', paddingInline: 16, maxWidth: 768 }}>
      <AgentReply key={count} agent={agent} threadId={thread} message={{ id: 'reply', role: 'assistant', parts }}
        live={!done} startedAt={new Date(Date.now() - 53000).toISOString()} step={waiting ? WAITING : undefined}
        onStop={stop ? () => { window.stopped = true } : undefined} />
    </main>
  </QueryClientProvider>)
}
window.showWork()
