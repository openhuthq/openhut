import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeWebhook, webhookLine } from '../../src/webhooks/summary.ts'

test('a DigitalOcean alert (CloudEvents) shows the rule, the droplet, its severity, value, state and a link', () => {
  const alert = {
    specversion: '1.0', id: 'evt_1', source: 'digitalocean.com/monitoring', type: 'com.digitalocean.monitoring.alert.triggered', time: '2026-11-26T10:00:00Z',
    data: { alert_rule_name: 'CPU above 90%', severity: 'SEVERITY_CRITICAL', value: '97.2%', state: 'STATE_ALERTING', resource_name: 'web-01', resource_url: 'https://cloud.digitalocean.com/droplets/1', extra: { nested: true } },
  }
  assert.deepEqual(summarizeWebhook(alert), {
    title: 'CPU above 90%', subtitle: 'web-01', severity: 'critical',
    fields: [{ label: 'Value', value: '97.2%' }, { label: 'State', value: 'Alerting' }, { label: 'Since', value: '2026-11-26T10:00:00Z' }],
    link: { label: 'Open in DigitalOcean', url: 'https://cloud.digitalocean.com/droplets/1' },
    event: 'com.digitalocean.monitoring.alert.triggered',
  })
})

test('a GitHub pull request event names the PR, the repository, the action and who did it', () => {
  const summary = summarizeWebhook({
    action: 'opened', number: 7, repository: { full_name: 'acme/api', html_url: 'https://github.com/acme/api' }, sender: { login: 'ana' },
    pull_request: { number: 7, title: 'Fix login', html_url: 'https://github.com/acme/api/pull/7' },
  })
  assert.deepEqual(summary, {
    title: '#7 Fix login', subtitle: 'acme/api',
    fields: [{ label: 'Pull request', value: 'Opened' }, { label: 'By', value: 'ana' }],
    link: { label: 'Open in GitHub', url: 'https://github.com/acme/api/pull/7' }, event: 'pull_request.opened',
  })
})

test('a GitHub push says how many commits went where', () => {
  const summary = summarizeWebhook({ ref: 'refs/heads/main', commits: [{}, {}], compare: 'https://github.com/acme/api/compare/a...b', repository: { full_name: 'acme/api' }, sender: { login: 'bo' } })
  assert.equal(summary.title, 'Pushed 2 commits to main')
  assert.equal(summary.link?.url, 'https://github.com/acme/api/compare/a...b')
})

test('a Stripe event says what happened, how much, to whom and why', () => {
  const event = (object: unknown, rest = {}) => ({ id: 'evt_1', object: 'event', type: 'payout.failed', livemode: true, data: { object }, ...rest })
  assert.deepEqual(summarizeWebhook(event({ amount: 420_050, currency: 'usd', failure_message: 'The bank account is closed.' })), {
    title: 'Payout failed', severity: 'warning',
    fields: [{ label: 'Amount', value: '$4,200.50' }, { label: 'Reason', value: 'The bank account is closed.' }],
    link: { label: 'Open in Stripe', url: 'https://dashboard.stripe.com/events/evt_1' }, event: 'payout.failed',
  })
  const paid = summarizeWebhook(event({ amount_total: 500, currency: 'jpy', customer_email: 'ana@acme.example' }, { type: 'checkout.session.completed', livemode: false }))
  assert.equal(paid.title, 'Checkout session completed')
  assert.deepEqual(paid.fields.map((each) => each.value), ['¥500', 'ana@acme.example'])
  assert.equal(paid.link?.url, 'https://dashboard.stripe.com/test/events/evt_1')
})

test('one line says what happened, and for a payment how much, to whom and why', () => {
  const failed = { id: 'evt_1', object: 'event', type: 'payment_intent.payment_failed', data: { object: { amount: 4900, currency: 'usd', receipt_email: 'lena@acme.example', last_payment_error: { message: 'Your card was declined.' } } } }
  assert.equal(webhookLine(failed), 'Payment failed · $49.00 · lena@acme.example · Your card was declined.')
  assert.equal(webhookLine({ ...failed, type: 'payment_intent.succeeded', data: { object: {} } }), 'Payment succeeded')
  assert.equal(webhookLine({ event: 'order.paid', amount: 42 }), 'Order paid')
  assert.equal(webhookLine('hello'), 'Message from another app')
})

test('anything else shows its event name and its first three plain fields, skipping objects and unsafe links', () => {
  const summary = summarizeWebhook({ event: 'order.paid', order: { id: 1 }, amount: 42, currency: 'EUR', paid: true, customer: 'Ana', url: 'javascript:alert(1)', level: 'warning' })
  assert.deepEqual(summary, {
    title: 'Order paid', severity: 'warning',
    fields: [{ label: 'Amount', value: '42' }, { label: 'Currency', value: 'EUR' }, { label: 'Paid', value: 'true' }],
    event: 'order.paid',
  })
})

test('a body that is not JSON shows as text, clipped, and an empty one still has a title', () => {
  assert.deepEqual(summarizeWebhook('hello'), { title: 'Message from another app', fields: [{ label: 'Body', value: 'hello' }] })
  assert.equal(summarizeWebhook('x'.repeat(500)).fields[0].value.length, 200)
  assert.deepEqual(summarizeWebhook(''), { title: 'Message from another app', fields: [] })
  assert.deepEqual(summarizeWebhook([1, 2]), { title: 'Message from another app', fields: [] })
})

test('a title a level or two down is found, and a nested name counts only when nothing says what happened', () => {
  assert.equal(webhookLine({ action: 'create', type: 'Issue', data: { id: 'x', title: 'Login fails on Safari', priority: 1 } }), 'Login fails on Safari')
  assert.equal(webhookLine({ event: 'signup', user: { name: 'Ana' } }), 'Signup')
  assert.deepEqual(summarizeWebhook({ alert: { id: 'a1', name: 'CPU over 90% on db-1', status: 'warning', url: 'https://status.example.com/1' } }), {
    title: 'CPU over 90% on db-1', severity: 'warning', fields: [{ label: 'Status', value: 'warning' }],
    link: { label: 'Open link', url: 'https://status.example.com/1' },
  })
})
