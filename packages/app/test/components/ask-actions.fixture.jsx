import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cards as tools } from '@/features/connections/asks'
import { cards as settings } from '@/features/agents/asks'
import { HoldAnswer } from '@/lib/queries/asks'
import { AGENTS_KEY, CONNECTIONS_KEY } from '@/lib/query-keys'
import { guardForms } from '@/lib/forms'
import '@fontsource-variable/inter/wght.css'
import '@fontsource/geist-mono/400.css'
import '@fontsource/geist-mono/500.css'
import '@/index.css'

guardForms()
const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
const agent = { id: 'ops', name: 'Outreach', summary: 'Weekly reports', instructions: 'Be concise.\nSend weekly updates.', canEdit: true }
const target = { id: 'release', name: 'Release Engineering Assistant', summary: '', instructions: '' }
client.setQueryData(AGENTS_KEY, [agent, target])
client.setQueryData(CONNECTIONS_KEY, [])
const cases = {
  email: ['call_tool', { name: 'Send email', tool: 'send_email', arguments: { to: 'alex@example.com' } }],
  change: ['update_agent', { agent: target.id, name: 'Release Operations Assistant', summary: '', instructions: 'Review mobile_release_candidate_2026_12_15_validation_results_production_europe.csv before launch.' }],
  clear: ['update_agent', { agent: agent.id, summary: '', instructions: '' }],
  diff: ['update_self', { instructions: ['Be concise.', ...Array.from({ length: 12 }, (_, i) => `Step ${i + 1} — verify rollout readiness for region ${i}`)].join('\n') }],
}
const scenario = location.search.slice(1)
const [kind, input] = cases[scenario]
const Card = { ...tools, ...settings }[kind]
const ask = { id: scenario, kind, input, status: 'open', title: 'Send preview email', createdAt: new Date().toISOString(),
  description: scenario === 'email' ? 'Release update for Alex' : 'Include the new rollout checklist in weekly updates.' }
const root = document.getElementById('root')
root.style.cssText = 'max-width:560px;margin:32px auto;padding:0 20px'
window.answers = []
createRoot(root).render(<QueryClientProvider client={client}>
  <HoldAnswer.Provider value={scenario === 'email' ? undefined : answer => window.answers.push(answer)}>
    <Card agent={agent} ask={ask} />
  </HoldAnswer.Provider>
</QueryClientProvider>)
