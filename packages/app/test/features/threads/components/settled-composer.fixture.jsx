import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AgentView } from '@/app/routes/agent'
import { emptyThread } from '@/features/threads/api/threads'
import { AGENTS_KEY, agentKey, asksKey, delegationsKey, threadKey, THREADS_KEY } from '@/lib/query-keys'
import { usePath, navigate } from '@/lib/router'
import '@/index.css'

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, staleTime: Infinity, retry: false } } })
const agent = { id: 'ag_test', name: 'Atlas', model: 'test', instructions: '', status: 'running' }
const agents = [agent, ...['Robin', 'Fern', 'Pip'].map((name, i) => ({ ...agent, id: 'ag_' + i, name }))]
client.setQueryData(AGENTS_KEY, agents)
for (const item of agents) {
  client.setQueryData(agentKey(item.id), item)
  client.setQueryData(asksKey(item.id), [])
}
const thread = { ...emptyThread({ agentId: agent.id, threadId: 'th_parent' }), title: 'Plan the neighborhood picnic' }
const lines = [
  'Can you help me plan a picnic for the neighborhood?',
  'Saturday afternoon looks good. The park has shaded tables near the playground and a covered area by the lake.',
  'How many people can fit under the shelter?',
  'There are eight tables with room for six people each. We could leave one table free for food and drinks.',
  'Let’s plan for 40 people, including 12 kids. What should we bring?',
  'We could start with sandwiches, fruit and lemonade. I’ll check which shops have picnic boxes and put together a shopping list.',
  'Please keep the food under $300 and include vegetarian options.',
  'That gives us $7.50 per person. I’ll compare two menus and check whether either shop can deliver directly to the park.',
  'Can you also check the permit rules and find a few games?',
  'I’ve split up the research. We’ll check the park rules, compare lunch options and look for games that work for mixed ages.\n\nI’ll pull the results together here so you can review the plan before we book anything.',
]
thread.messages = lines.map((text, i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text }] }))
client.setQueryData(threadKey(thread.id), thread)
client.setQueryData(threadKey('th_empty'), { ...thread, id: 'th_empty', title: 'Other chat' })
const child = { ...emptyThread({ agentId: 'ag_0', threadId: 'th_test' }), title: 'Review notes', archived: true }
const archived = location.search === '?archived'
window.settledThread = child
window.isSettled = () => client.getQueryData(threadKey(child.id))?.archived
const created = Date.now() - 600_000
window.show = (count = 3, mode = 'working', titles = [], reverse = false) => {
  const rows = Array.from({ length: count }, (_, i) => {
    const state = Array.isArray(mode) ? mode[i] : mode
    const lead = agents[1 + i % 3].id
    const title = titles[i] ?? ['Park permits', 'Lunch options', 'Outdoor games'][i] ?? 'Task ' + i
    const turns = state === 'working' ? [{ agentId: lead, state: 'running', startedAt: new Date(Date.now() - 47000 - i * 4000).toISOString() }] : []
    const row = { ...emptyThread({ agentId: lead, threadId: 'th_' + i }), createdAt: new Date(created + i).toISOString(), title, turns, status: state === 'review' ? 'done' : state, waiting: state === 'needs' }
    client.setQueryData(threadKey(row.id), row)
    return row
  })
  window.rows = rows
  const delegations = rows.map(({ id, title, lead, status, updatedAt }, i) => ({
    id, title, lead, state: Array.isArray(mode) ? mode[i] : status, updatedAt, to: 'thread',
    steps: { done: 2, total: 5, now: '40% complete' },
  }))
  client.setQueryData(THREADS_KEY, [thread, ...(reverse ? rows.toReversed() : rows)])
  client.setQueryData(delegationsKey(thread.id), reverse ? delegations.reverse() : delegations)
}
window.show()
if (archived) client.setQueryData(threadKey(child.id), child)
window.switchChat = id => navigate('/agents/ag_test/threads/' + id)
window.switchChat(archived ? child.id : thread.id)
function App() {
  const [, threadId, artifact] = usePath().match(/threads\/([^/]+)(?:\/a\/(.+))?/)
  return <div className="flex" style={{ height: 'calc(100dvh - var(--kb, 0px))' }}>
    <AgentView agentId={agent.id} threadId={threadId} artifactId={artifact && decodeURIComponent(artifact)} />
  </div>
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><App /></QueryClientProvider>)
