import { defineWorld } from './world.ts'

export const acme = defineWorld({
  people: [
    { name: 'Maya', email: 'maya@acme.example', role: 'owner' },
    { name: 'David', email: 'david@acme.example', role: 'admin' },
    { name: 'Pablo', email: 'pablo@acme.example', role: 'member' },
    { name: 'Lena', email: 'lena@acme.example', role: 'member' },
  ],
  agents: [
    { key: 'ops', name: 'Ops', model: 'claude:sonnet', running: true, summary: 'Checks invoices and payouts.', instructions: '# Ops\n\nCheck invoices and renewals in Gmail and answer payout questions from the Orders database. Flag any invoice 20% over last month. Renewals go in #ops.' },
    { key: 'growth', name: 'Growth', model: 'claude:sonnet', running: true, summary: 'Reports signups and traffic.', instructions: '# Growth\n\nAnswer questions about signups and traffic in #growth. Leave bot signups out of every count. Post the Monday summary in #growth at 9.' },
    { key: 'support', name: 'Support', model: 'claude:haiku', running: true, summary: 'Answers customers on Telegram.', instructions: '# Support\n\nAnswer customers on Telegram and leave the hard ones for Maya. Refunds over $200 always go to Maya, with the order link.' },
    { key: 'sales', name: 'Sales', model: 'claude:sonnet', running: false, summary: 'Researches leads and drafts follow-ups.', instructions: '# Sales\n\nResearch leads and draft follow-ups in Gmail. Keep follow-ups under five lines.' },
  ],
  apps: [
    { agent: 'support', html: new URL('./apps/refunds.html', import.meta.url) },
    { agent: 'hut', html: new URL('./apps/launch.html', import.meta.url) },
    { agent: 'growth', html: new URL('./apps/signups.html', import.meta.url) },
    { agent: 'growth', html: new URL('./apps/posts.html', import.meta.url) },
  ],
  threads: [
    {
      key: 'enterprise-link', agent: 'hut', title: 'Fix the Enterprise link', said: [
        { at: '-20m', from: 'maya@acme.example', text: 'The Enterprise button on the pricing page goes to a 404. Can you fix it?' },
        { at: '-19m', from: 'hut', text: 'Claude Code is on it. I\'ll open the pull request when it\'s done.', run: {
          coder: 'claude', title: 'Fix the Enterprise link on the pricing page', status: 'working',
          plan: [{ text: 'Find where the button links', state: 'done' }, { text: 'Point it at the contact form', state: 'doing' }, { text: 'Run the site tests', state: 'todo' }],
          notes: [{ type: 'said', text: 'The Enterprise button on site/pricing.html links to /enterprise, which is a 404. Point it at /contact and run the site tests.' }] } },
      ],
    },
    {
      key: 'main', agent: 'ops', said: [
        { at: '-2h', from: 'ops', text: 'Morning. While you slept, Friday\'s 41 payouts matched the bank to the cent. One card failed for Northwind, so I drafted a note to their billing contact.' },
        { at: '-90m', from: 'david@acme.example', text: 'Any new invoices this morning?' },
        { at: '-89m', from: 'ops', text: 'Three. Two are paid. The AWS one is $1,284, 22% over last month, so I left it for you.' },
        { at: '-12m', from: 'maya@acme.example', text: 'Did the Friday payout land?' },
        { at: '-11m', from: 'ops', text: 'Yes, **$18,240** at 6:02 this morning. It matches Friday\'s 41 orders.' },
      ],
    },
    {
      key: 'main', agent: 'growth', said: [
        { at: '-5h', from: 'maya@acme.example', text: 'Post the signups every Monday at 9' },
        { at: '-5h', from: 'growth', text: 'Will do. Mondays at 9, in #growth.' },
      ],
    },
    {
      key: 'main', agent: 'support', said: [
        { at: '-40m', from: 'maya@acme.example', text: 'Refunds over $200 always go to Maya' },
        { at: '-40m', from: 'support', text: 'Got it. I\'ll leave those for you with the order link.' },
      ],
    },
    {
      key: 'refund-4471', agent: 'support', title: 'Refund over $200 for order #4471', origin: 'webhook', label: 'Stripe',
      said: [{ at: '-3h', from: 'support', text: 'Stripe says order #4471 asked for a $260 refund. That\'s over your $200 limit, so I left it for you.' }],
      card: {
        title: 'Send the $260 refund for order #4471?',
        text: 'The customer was charged twice for the same order. Stripe shows both charges.',
        actions: [
          { label: 'Send refund', reply: 'Send the $260 refund for order #4471.', recommended: true },
          { label: 'Leave it', reply: 'Leave order #4471 as it is for now.' },
        ],
      },
      work: { state: 'needs_you', waitingOn: 'Approve the $260 refund', steps: [['Check the order in Stripe', true], ['Get Maya\'s OK', false], ['Send the refund and tell the customer', false]] },
    },
    {
      key: 'northwind', agent: 'ops', title: 'Payment failed for Northwind', origin: 'webhook', label: 'Stripe',
      said: [{ at: '-3h', from: 'ops', text: 'Stripe says the Northwind card was declined. I emailed their billing contact and will check again tomorrow.' }],
      work: { state: 'working', steps: [['Read the decline reason', true], ['Email their billing contact', true], ['Retry the charge tomorrow', false]] },
    },
    {
      key: 'pricing', agent: 'growth', title: 'Pricing page with $29 and $39 plans',
      said: [
        { at: '-70m', from: 'david@acme.example', text: '@Growth try $29 vs $39 on the pricing page for two weeks' },
        { at: '-40m', from: 'growth', text: 'The pricing page now shows both plans, split 50/50. The pull request is ready for review.', run: {
          coder: 'claude', title: 'Split the pricing page $29 vs $39', status: 'done',
          plan: [{ text: 'Find where the price is set', state: 'done' }, { text: 'Show each visitor one plan, 50/50', state: 'done' }, { text: 'Run the pricing tests', state: 'done' }],
          notes: [
          { type: 'said', text: 'Split the pricing page: show each visitor $29 or $39, 50/50, and keep their price in a cookie so it never changes on them. Run the pricing tests before you finish.' },
          { type: 'call', id: 'd1', tool: 'read_file', label: 'Read a file', past: 'Read a file', kind: 'read', input: '{"file_path": "pages/pricing.tsx"}' },
          { type: 'result', id: 'd1', text: 'export const PRICE_MONTHLY = 29' },
          { type: 'call', id: 'd2', tool: 'search_files', label: 'Search the code', past: 'Searched the code', kind: 'read', input: '{"pattern": "PRICE_MONTHLY"}' },
          { type: 'result', id: 'd2', text: 'pages/pricing.tsx:4\nlib/checkout.ts:12' },
          { type: 'text', text: 'The price comes from `PRICE_MONTHLY` in pages/pricing.tsx. I\'ll pick each visitor\'s plan in lib/experiments.ts and read it there.' },
          { type: 'call', id: 'd3', tool: 'write_file', label: 'Write a file', past: 'Wrote a file', kind: 'change', input: '{"file_path": "lib/experiments.ts"}' },
          { type: 'result', id: 'd3' },
          { type: 'call', id: 'd4', tool: 'write_file', label: 'Edit a file', past: 'Edited a file', kind: 'change', input: '{"file_path": "pages/pricing.tsx"}' },
          { type: 'result', id: 'd4' },
          { type: 'call', id: 'd5', tool: 'terminal', label: 'Run the pricing tests', past: 'Run the pricing tests', kind: 'other', input: '{"command": "npm test -- pricing"}' },
          { type: 'result', id: 'd5', text: '12 passing (1.4s)' },
          { type: 'text', text: 'Each visitor now gets $29 or $39, kept in a cookie so the price never changes on them. 12 pricing tests pass.' },
        ] } },
      ],
      work: { state: 'working', steps: [['Pick the split', true], ['Build both plans', true], ['Open the pull request', true], ['Track signups for two weeks', false]], pr: 'https://github.com/acme/web/pull/318' },
    },
    {
      key: 'screenshots', agent: 'growth', title: 'Real screenshots for the changelog',
      said: [
        { at: '-6m', from: 'maya@acme.example', text: '@Growth swap the mock pictures on the changelog for real screenshots of the app' },
        { at: '-5m', from: 'growth', text: 'Claude Code is on it. I\'ll open the pull request when it\'s done.', run: {
          coder: 'claude', title: 'Take the changelog screenshots', status: 'working',
          plan: [{ text: 'Start the app in demo mode', state: 'done' }, { text: 'Find which pictures are mocks', state: 'done' }, { text: 'Screenshot Inbox, Dictation and Pricing', state: 'doing' }, { text: 'Swap them into the changelog', state: 'todo' }, { text: 'Run the site tests', state: 'todo' }],
          notes: [
          { type: 'said', text: 'Swap the mock pictures on site/changelog.html for real screenshots of the app. Start it in demo mode, take Inbox, Dictation and Pricing at 1280 wide, and run the site tests.' },
          { type: 'call', id: 's1', tool: 'terminal', label: 'Start the app in demo mode', past: 'Started the app in demo mode', kind: 'other', input: '{"command": "npm run demo"}' },
          { type: 'result', id: 's1', text: 'Vite ready on http://127.0.0.1:5173' },
          { type: 'call', id: 's2', tool: 'read_file', label: 'Read a file', past: 'Read a file', kind: 'read', input: '{"file_path": "site/changelog.html"}' },
          { type: 'result', id: 's2' },
          { type: 'text', text: 'Three of the five pictures are mocks: inbox.png, dictation.png and pricing.png. Taking them one at a time.' },
          { type: 'call', id: 's3', tool: 'terminal', label: 'Save inbox.png', past: 'Saved inbox.png', kind: 'other', input: '{"command": "npx playwright screenshot --viewport-size=1280,800 http://127.0.0.1:5173/inbox site/img/inbox.png"}' },
          { type: 'result', id: 's3' },
          { type: 'call', id: 's4', tool: 'write_file', label: 'Edit a file', past: 'Edited a file', kind: 'change', input: '{"file_path": "site/changelog.html"}' },
          { type: 'result', id: 's4' },
          { type: 'call', id: 's5', tool: 'terminal', label: 'Take a screenshot of Dictation', past: 'Took a screenshot of Dictation', kind: 'other', input: '{"command": "npx playwright screenshot --viewport-size=1280,800 http://127.0.0.1:5173/dictation site/img/dictation.png"}' },
        ] } },
      ],
      work: { state: 'working', steps: [['Take real screenshots', false], ['Open the pull request', false]] },
    },
    {
      key: 'safari', agent: 'support', title: 'Checkout fails on Safari 18',
      said: [
        { at: '-5h', from: 'lena@acme.example', text: 'Two customers say checkout hangs on Safari. Can you look?' },
        { at: '-5h', from: 'support', text: 'I can make it hang on Safari 18 with a saved card. I filed it in Linear with the steps.' },
        { at: '-4h', from: 'lena@acme.example', text: '@Support can you fix it too?' },
        { at: '-3h', from: 'support', text: 'Fixed. Safari 18 was waiting on a payment sheet that never opened, so checkout now falls back to the card form. The pull request is ready.', run: {
          coder: 'codex', title: 'Fix checkout hanging on Safari 18', status: 'done',
          plan: [{ text: 'Reproduce the hang', state: 'done' }, { text: 'Fall back to the card form', state: 'done' }, { text: 'Run the checkout tests', state: 'done' }],
          notes: [{ type: 'said', text: 'Checkout hangs on Safari 18 with a saved card. Find why, make it fall back to the card form, and run the checkout tests.' }, { type: 'text', text: 'Checkout falls back to the card form when the payment sheet doesn\'t open within 3 seconds. 18 checkout tests pass.' }] } },
      ],
      work: { state: 'working', steps: [['Reproduce it', true], ['File the bug', false], ['Tell both customers', false]], issue: 'https://linear.app/acme/issue/SUP-112' },
    },
    {
      key: 'invoices', agent: 'ops', title: 'Check new invoices', origin: 'routine', label: 'Every weekday at 8',
      said: [{ at: '-6h', from: 'ops', text: 'Two new invoices, both paid. Nothing needs you.' }],
      work: { state: 'done', steps: [['Read new invoices', true], ['Match them to payments', true]] },
    },
    {
      key: 'northwind-follow-up', agent: 'sales', title: 'Northwind follow-up',
      said: [
        { at: '-20h', from: 'maya@acme.example', text: 'Who should I call first today?' },
        { at: '-20h', from: 'sales', text: '**Northwind.** Their trial ends Friday and no call is booked yet. A follow-up is in your drafts.' },
      ],
      work: { state: 'done', steps: [['Research Northwind', true], ['Draft the follow-up', true]] },
    },
  ],
})
