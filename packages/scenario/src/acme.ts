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
  threads: [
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
      work: { state: 'needs_you', waitingOn: 'Maya to approve the $260 refund', owner: 'Maya', steps: [['Check the order in Stripe', true], ['Get Maya\'s OK', false], ['Send the refund and tell the customer', false]] },
    },
    {
      key: 'northwind', agent: 'ops', title: 'Payment failed for Northwind', origin: 'webhook', label: 'Stripe',
      said: [{ at: '-3h', from: 'ops', text: 'Stripe says the Northwind card was declined. I emailed their billing contact and will check again tomorrow.' }],
      work: { state: 'working', owner: 'Pablo', steps: [['Read the decline reason', true], ['Email their billing contact', true], ['Retry the charge tomorrow', false]] },
    },
    {
      key: 'pricing', agent: 'growth', title: 'Pricing page with $29 and $39 plans',
      said: [
        { at: '-70m', from: 'david@acme.example', text: '@Growth try $29 vs $39 on the pricing page for two weeks' },
        { at: '-40m', from: 'growth', text: 'The pricing page now shows both plans, split 50/50. The pull request is ready for review.', parts: [{ type: 'data-coder', id: 'cr_demo', data: {
          id: 'cr_demo', coder: 'claude', title: 'Split the pricing page $29 vs $39', status: 'done', ms: 540_000, session: 'demo',
          plan: [{ text: 'Find where the price is set', state: 'done' }, { text: 'Show each visitor one plan, 50/50', state: 'done' }, { text: 'Run the pricing tests', state: 'done' }],
          steps: [{ text: 'Read pages/pricing.tsx', done: true }, { text: 'Searched for PRICE_MONTHLY', done: true }, { text: 'Edited pages/pricing.tsx', done: true }, { text: 'Edited lib/experiments.ts', done: true }, { text: 'Run the pricing tests', done: true }],
          text: 'Each visitor now gets $29 or $39, kept in a cookie so the price never changes on them. 12 pricing tests pass.',
          files: [{ path: 'pages/pricing.tsx', added: 24, removed: 6 }, { path: 'lib/experiments.ts', added: 31, removed: 0 }],
        } }] },
      ],
      work: { state: 'working', owner: 'David', steps: [['Pick the split', true], ['Build both plans', true], ['Open the pull request', true], ['Track signups for two weeks', false]], pr: 'https://github.com/acme/web/pull/318' },
    },
    {
      key: 'screenshots', agent: 'growth', title: 'Real screenshots for the changelog',
      said: [
        { at: '-6m', from: 'maya@acme.example', text: '@Growth swap the mock pictures on the changelog for real screenshots of the app' },
        { at: '-5m', from: 'growth', text: 'Claude Code is on it. I\'ll open the pull request when it\'s done.', parts: [{ type: 'data-coder', id: 'cr_shots', data: {
          id: 'cr_shots', coder: 'claude', title: 'Real screenshots for the changelog', status: 'working', ms: 252_000, session: 'demo',
          plan: [{ text: 'Start the app in demo mode', state: 'done' }, { text: 'Find which pictures are mocks', state: 'done' }, { text: 'Screenshot Inbox, Dictation and Pricing', state: 'doing' }, { text: 'Swap them into the changelog', state: 'todo' }, { text: 'Run the site tests', state: 'todo' }],
          steps: [{ text: 'Started the app in demo mode', done: true }, { text: 'Read site/changelog.html', done: true }, { text: 'Saved inbox.png', done: true }, { text: 'Edited site/changelog.html', done: true }, { text: 'Taking a screenshot of Dictation', done: false }],
          text: '',
          files: [{ path: 'site/changelog.html', added: 12, removed: 9 }, { path: 'site/img/inbox.png', added: 0, removed: 0 }],
        } }] },
      ],
      work: { state: 'working', owner: 'Maya', steps: [['Take real screenshots', false], ['Open the pull request', false]] },
    },
    {
      key: 'safari', agent: 'support', title: 'Checkout fails on Safari 18',
      said: [
        { at: '-5h', from: 'lena@acme.example', text: 'Two customers say checkout hangs on Safari. Can you look?' },
        { at: '-5h', from: 'support', text: 'I can make it hang on Safari 18 with a saved card. I filed it in Linear with the steps.' },
        { at: '-4h', from: 'lena@acme.example', text: '@Support can you fix it too?' },
        { at: '-3h', from: 'support', text: 'Fixed. Safari 18 was waiting on a payment sheet that never opened, so checkout now falls back to the card form. The pull request is ready.', parts: [{ type: 'data-coder', id: 'cr_safari', data: {
          id: 'cr_safari', coder: 'codex', title: 'Fix checkout hanging on Safari 18', status: 'done', ms: 360_000, session: 'demo',
          plan: [{ text: 'Reproduce the hang', state: 'done' }, { text: 'Fall back to the card form', state: 'done' }, { text: 'Run the checkout tests', state: 'done' }],
          steps: [{ text: 'Ran npm test -- checkout', done: true }, { text: 'Edited checkout/pay.ts', done: true }, { text: 'Edited checkout/sheet.ts', done: true }, { text: 'Ran npm test -- checkout', done: true }],
          text: 'Checkout falls back to the card form when the payment sheet doesn\'t open within 3 seconds. 18 checkout tests pass.',
          files: [{ path: 'checkout/pay.ts', added: 0, removed: 0 }, { path: 'checkout/sheet.ts', added: 0, removed: 0 }],
        } }] },
      ],
      work: { state: 'working', owner: 'Lena', steps: [['Reproduce it', true], ['File the bug', false], ['Tell both customers', false]], issue: 'https://linear.app/acme/issue/SUP-112' },
    },
    {
      key: 'invoices', agent: 'ops', title: 'Check new invoices', origin: 'routine', label: 'Every weekday at 8',
      said: [{ at: '-6h', from: 'ops', text: 'Two new invoices, both paid. Nothing needs you.' }],
      work: { state: 'done', owner: 'Pablo', steps: [['Read new invoices', true], ['Match them to payments', true]] },
    },
    {
      key: 'northwind-follow-up', agent: 'sales', title: 'Northwind follow-up',
      said: [
        { at: '-20h', from: 'maya@acme.example', text: 'Who should I call first today?' },
        { at: '-20h', from: 'sales', text: '**Northwind.** Their trial ends Friday and no call is booked yet. A follow-up is in your drafts.' },
      ],
      work: { state: 'done', owner: 'Maya', steps: [['Research Northwind', true], ['Draft the follow-up', true]] },
    },
  ],
})
