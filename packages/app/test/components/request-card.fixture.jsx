import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ASKS } from '@/app/ask-slots'
import { AgentReply, ChatAsks } from '@/features/threads/components/messages'
import { AGENTS_KEY, CONNECTIONS_KEY, asksKey } from '@/lib/query-keys'
import sprite from '@/logos.svg?raw'
import '@fontsource-variable/inter/wght.css'
import '@fontsource/geist-mono/400.css'
import '@fontsource/geist-mono/500.css'
import '@/index.css'

document.body.insertAdjacentHTML('afterbegin', sprite)
const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
const agent = { id: 'ops', name: 'Outreach', instructions: '', canEdit: true }
const target = { id: 'release', name: 'Release Engineering', summary: '', instructions: '' }
client.setQueryData(AGENTS_KEY, [agent, target])
client.setQueryData(CONNECTIONS_KEY, [{ id: 'mail', kind: 'gmail' }, { id: 'repo', kind: 'github' }])
const asks = [
  ['gmail', 'call_tool', 'Send preview email', 'Release update for Alex', { connectionId: 'mail', name: 'Send email' }],
  ['github', 'call_tool', 'Create issue', 'Track the rollout checklist', { connectionId: 'repo', name: 'Create issue' }],
  ['settings', 'update_agent', 'Update settings', 'Give the release agent a new job.', { agent: target.id, summary: 'Check the rollout.' }],
  ['permission', 'add_secret', 'Add an API key', 'Read release metrics.', {}],
  ['unknown', 'other', 'Review request', 'Confirm the next step.', {}],
  ['missing', 'call_tool', 'Run tool', 'Check the latest report.', { connectionId: 'unavailable', name: 'Fetch report' }],
  ['standalone', 'call_tool', 'Send follow-up', 'Confirm the schedule.', { connectionId: 'mail', name: 'Send email' }],
].map(([id, kind, title, description, input]) => ({ id, agentId: agent.id, kind, title, description, input, status: 'open', createdAt: new Date().toISOString() }))
client.setQueryData(asksKey(agent.id), asks)
const inline = asks.slice(0, -1)
const root = document.getElementById('root')
root.style.cssText = 'max-width:620px;margin:32px auto;padding:0 16px;display:grid;gap:28px'
createRoot(root).render(<QueryClientProvider client={client}>
  <ChatAsks value={ASKS}>
    {inline.map(({ id }) => <AgentReply key={id} agent={agent} live={false} message={{ id, role: 'assistant', parts: [
      { type: 'text', text: id === 'gmail' ? 'Please review this email before I send it.' : 'Please review this request.' },
      { type: 'data-asks', data: [id] },
    ] }} />)}
    <ASKS.Pending agent={agent} threadId={agent.id} shown={new Set(inline.map(ask => ask.id))} />
  </ChatAsks>
</QueryClientProvider>)
