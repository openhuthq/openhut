import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { client } from '@/db/client'
import { ASKS } from '@/app/ask-slots'
import { BotReply, ChatAsks, Message } from '@/features/threads/components/messages'
import { MessageThread } from '@/features/threads/components/message-thread'
import { PlanCard } from '@/features/threads/components/progress-bar'
import { CardReply } from '@/features/threads/components/card'
import { CheckCard } from '@/features/threads/components/check-card'
import { CallCardMessage } from '@/components/call-card'
import { FileChip, FileTile } from '@/features/threads/components/file-drop'

// Every card the chat can show, on one page. Load it in the dev app: `await import('/test/components/cards.fixture.jsx')`.
client.setDefaultOptions({ queries: { enabled: false, staleTime: Infinity } })
const now = new Date().toISOString()
const bot = { id: 'ops', name: 'Support', instructions: '# Support\nAnswer briefly.\nBe kind.', canEdit: true, owner: 'maya@acme.example' }
client.setQueryData(['bots', 'all'], [bot])
client.setQueryData(['connections', 'all'], [{ id: 'mail', kind: 'gmail', name: 'Gmail' }, { id: 'repo', kind: 'github', name: 'GitHub' }])
const thread = { id: 'th_run', agentId: 'ops', lead: 'ops', members: ['ops'], title: 'Take real screenshots', activeWork: true, waiting: false, status: null, turns: [], ends: [], messages: [], createdAt: now, updatedAt: now, progress: { state: 'working', waitingOn: null, at: now, links: [], steps: [{ text: 'Open every page on the list', done: true }, { text: 'Take the pictures in light and dark', done: true }, { text: 'Swap them into the changelog', done: false }, { text: 'Open the pull request', done: false }] } }
client.setQueryData(['threads', 'th_run'], thread)

const ask = (id, kind, title, description, input, rest = {}) => ({ id, object: 'ask', agentId: bot.id, kind, title, description, input, status: 'open', note: null, anyone: false, yours: true, threadId: null, createdAt: '2026-01-01T09:00:00Z', answeredAt: null, ...rest })
const asks = [
  ask('email', 'call_tool', 'Send the reply to **Dana**', 'Dana asked twice about order #4471.', { connectionId: 'mail', name: 'Send email', tool: 'send_email', arguments: { to: 'dana@northwind.example', subject: 'Your refund for order #4471' } }),
  ask('branch', 'call_tool', 'Delete the branch **old-pricing**', 'It was merged in March.', { connectionId: 'repo', name: 'Delete branch', tool: 'delete_branch', destructive: true, arguments: { repo: 'acme/site', branch: 'old-pricing' } }),
  ask('yesno', 'send_card', 'Send the $260 refund to Dana?', 'The parcel came broken.', { title: 'Send the $260 refund to Dana?', text: 'The parcel came broken, and Dana has been a customer for three years.', actions: [{ label: 'Send refund', reply: 'Send the refund.', recommended: true }, { label: 'Leave it', reply: 'Leave order #4471 as it is for now.' }] }),
  ask('choice', 'send_card', 'Which price should the page show?', 'Both are ready.', { title: 'Which price should the page show?', actions: [{ label: '$29 a month', reply: '$29', hint: 'What people pay today', recommended: true }, { label: '$39 a month', reply: '$39', hint: 'Won the test by 4%' }] }),
  ask('draft', 'send_card', 'Post this in #general?', 'A short update.', { title: 'Post this in #general?', draft: 'The new pricing page is live. Tell us what you think.', actions: [{ label: 'Post it', reply: 'Post: {draft}' }, { label: 'Not now', reply: 'Not now' }] }),
  ask('key', 'add_secret', 'Add your **Stripe** key', 'To read this month’s payments.', { name: 'STRIPE_KEY', hosts: ['api.stripe.com'] }),
  ask('connect', 'add_connection', 'Connect **Linear**', 'To file the bugs people report.', { kind: 'linear', name: 'Linear', permissions: { read: 'allow', create: 'ask' } }),
  ask('self', 'update_self', 'Update itself', 'You asked for longer answers.', { instructions: '# Support\nAnswer in full sentences.\nBe kind.', before: { instructions: bot.instructions } }, { status: 'done', answeredAt: now }),
  ask('done', 'call_tool', 'Send the reply to **Omar**', 'He asked about delivery.', { connectionId: 'mail', name: 'Send email' }, { status: 'done', answeredAt: now }),
  ask('declined', 'call_tool', 'Close the pull request **#88**', 'It has been quiet for a month.', { connectionId: 'repo', name: 'Close pull request' }, { status: 'declined', note: 'Keep it open until Friday', answeredAt: now }),
]
client.setQueryData(['asks', bot.id], asks)
window.settle = (id, note) => client.setQueryData(['asks', bot.id], (list) => list.map((each) => each.id === id ? { ...each, status: 'done', note: note ?? null, answeredAt: new Date().toISOString() } : each))

const spec = (root, elements) => [{ type: 'data-spec', data: { type: 'flat', spec: { root, elements } } }]
const deploy = spec('c', {
  c: { type: 'Card', props: { title: 'Deploy #142 is ready', subtitle: 'billing-api, from main', status: 'needs_you', brand: 'github' }, children: ['f', 'a'] },
  f: { type: 'Fields', props: {}, children: ['f1', 'f2'] },
  f1: { type: 'Field', props: { label: 'Tests', value: '312 passed' } },
  f2: { type: 'Field', props: { label: 'Changes', value: '4 files by Maya' } },
  a: { type: 'Actions', props: {}, children: ['b1', 'b2', 'b3'] },
  b1: { type: 'Button', props: { id: 'ok', label: 'Deploy', style: 'primary' } },
  b2: { type: 'Button', props: { id: 'no', label: 'Hold' } },
  b3: { type: 'LinkButton', props: { label: 'Logs', url: 'https://ci.example.com/142' } },
})
const invoices = spec('c', {
  c: { type: 'Card', props: { title: 'Invoices this month', subtitle: 'Three are late', status: 'info', icon: 'money' }, children: ['t', 'ch'] },
  t: { type: 'Table', props: { headers: ['Customer', 'Due', 'Amount'], rows: [['Northwind', 'Dec 3', 1284], ['Globex', 'Dec 9', 640], ['Initech', 'Dec 12', 12950]] } },
  ch: { type: 'Chart', props: { title: 'Paid by month', labels: ['October', 'November', 'December'], values: [8200, 11400, 14874] } },
})
const call = { webhookId: 'w', label: 'Railway', card: { title: 'Deploy failed on api', status: 'failed', details: 'production, from main', link: 'https://railway.example/run/9' }, calls: [{ status: 'failed', details: 'api', at: now }, { status: 'success', details: 'web', at: now, seen: 2 }] }
const reply = (id, text, parts = [], metadata) => <BotReply key={id} bot={bot} threadId="ops" live={false} message={{ id, role: 'assistant', parts: [{ type: 'text', text }, ...parts], metadata }} />
const run = { id: 'r1', role: 'assistant', parts: [{ type: 'text', text: 'Claude Code is on it.' }, { type: 'data-runs', data: [{ id: 'th_run', coder: 'claude', title: 'Take real screenshots' }] }] }
const steps = [['web_search', 'read', 'Search the web', 'Searched the web', 'done'], ['read_file', 'read', 'Read pricing.tsx', 'Read pricing.tsx', 'done'], ['terminal', 'other', 'Run the tests', 'Ran the tests', 'failed'], ['gmail', 'read', 'Search Gmail', 'Searched Gmail', 'blocked']]
const work = { ms: 14000, calls: steps.map(([tool, kind, label, past, status], index) => ({ id: `s${index}`, tool, kind, label, past, status, ...status === 'blocked' && { connectionId: 'mail' }, ...status === 'failed' && { error: 'Two tests failed.' } })) }
const said = (id, text, metadata = {}) => <Message key={id} bot={bot} thread={{ ...thread, id: 'ops', source: 'app' }} message={{ id, role: 'user', parts: [{ type: 'text', text }], metadata }} seen={false} live={false} />
const webhook = { source: { kind: 'webhook', id: 'w', name: 'Alerts' }, payload: { alert: 'CPU above 90%', severity: 'critical', host: 'api-1', since: now } }

const PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path fill="#52caff" d="M0 0h4v4H0z"/><path fill="#b2e94d" d="M0 3l1.5-1L4 3.2V4H0z"/><circle cx="3" cy="1" r=".5" fill="#ffc436"/></svg>')}`
const only = new URLSearchParams(location.search).get('cards')?.split(',')
const all = {
  asks: reply('m1', 'I need a few things from you.', [{ type: 'data-asks', data: asks.map((each) => each.id) }]),
  deploy: reply('m2', 'The deploy is waiting.', deploy),
  invoices: reply('m3', 'Here are the invoices.', invoices),
  run: <MessageThread key="r" bot={bot} message={run} details={[]} askers={[]} turned={false} live={false} other linked={false}>{reply('r1', 'Claude Code is on it.')}</MessageThread>,
  work: reply('m4', 'The page is done, but two tests fail.', [{ type: 'data-work', data: work }, { type: 'text', text: 'The page is done, but two tests fail.' }]),
  failed: reply('m5', '', [], { failed: true }),
  posted: reply('m6', 'Posted the numbers.', [{ type: 'data-notified', data: [{ place: { platform: 'slack', chat_id: 'c', chat_name: 'revenue' }, text: 'Numbers' }, { place: { platform: 'discord', chat_id: 'd', chat_name: 'general' }, text: 'Numbers' }] }]),
  plan: <PlanCard key="plan" main thread={{ ...thread, id: 'ops' }} />,
  checks: <CheckCard key="checks" report={{ repo: 'acme/site', sha: 'a'.repeat(40), name: 'Strix', checkedAt: now, partial: false, runs: [{ id: 1, publisher: 'Strix', state: 'success' }, { id: 2, publisher: 'Strix web', state: 'failure' }, { id: 3, publisher: 'Strix api', state: 'in_progress' }] }} />,
  webhook: said('msg_0000000000w', '', webhook),
  call: <CallCardMessage key="call" call={call} card={call.card} name="Railway" text='{"status":"failed"}' />,
  files: <div key="files" className="flex flex-wrap items-center gap-3"><FileChip name="report.pdf" image={false} detail="240 KB" /><FileChip name="orders.csv" image={false} detail="12 KB" /><FileTile name="photo.png" thumb={PHOTO} onRemove={() => {}} /></div>,
  rtl: <div key="rtl" className="flex flex-col gap-4">{said('u1', 'أرسل التقرير إلى Dana قبل يوم الجمعة')}{reply('m7', 'تم إرسال التقرير إلى Dana وسأتابع مع Omar غداً.')}</div>,
}
const old = document.getElementById('root')
const root = document.createElement('div')
root.style.cssText = 'height:100vh;overflow:auto;background:var(--canvas)'
old.replaceWith(root)
createRoot(root).render(<QueryClientProvider client={client}><ChatAsks value={ASKS}><CardReply value={() => true}>
  <div className="mx-auto flex max-w-[840px] flex-col gap-6 px-8 py-8" id="cards">{Object.entries(all).filter(([name]) => !only || only.includes(name)).map(([, card]) => card)}</div>
</CardReply></ChatAsks></QueryClientProvider>)
