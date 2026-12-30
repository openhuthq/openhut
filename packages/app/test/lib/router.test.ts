import { test } from 'node:test'
import assert from 'node:assert/strict'
import { movedPath } from '@openhut/common/moved-path.ts'
import { inAppPath, navigate } from '../../src/lib/router.ts'

const link = (href: string, here: string, more: { target?: string; download?: boolean } = {}) => inAppPath({ href, target: more.target ?? '', download: more.download ?? false, here })

test('a link to a screen stays in the page on every origin the app runs on', () => {
  assert.equal(link('/bots/ag_1', 'https://app.openhut.dev/'), '/bots/ag_1')
  assert.equal(link('/bots/ag_1/memory', 'https://localhost/bots/ag_1'), '/bots/ag_1/memory')
  assert.equal(link('/connections?open=pg', 'http://localhost:5173/'), '/connections?open=pg')
})

test('links that leave the app, open elsewhere, download or only jump to a hash are left to the browser', () => {
  assert.equal(link('https://slack.com/apps', 'https://app.openhut.dev/'), undefined)
  assert.equal(link('mailto:help@openhut.dev', 'https://app.openhut.dev/'), undefined)
  assert.equal(link('/api/threads/th_1/files?path=a', 'https://app.openhut.dev/bots/ag_1'), undefined)
  assert.equal(link('/settings/models', 'https://app.openhut.dev/', { target: '_blank' }), undefined)
  assert.equal(link('/report.csv', 'https://app.openhut.dev/', { download: true }), undefined)
  assert.equal(link('#top', 'https://app.openhut.dev/bots/ag_1'), undefined)
  assert.equal(link('', 'https://app.openhut.dev/'), undefined)
})

test('under an organization path, links inside it stay in the page without the prefix, and other organizations are left to the browser', () => {
  const based = (href: string) => inAppPath({ href, target: '', download: false, here: 'https://cloud.openhut.dev/acme/bots/ag_1', base: '/acme' })
  assert.equal(based('/acme/settings/general'), '/settings/general')
  assert.equal(based('/acme/connections?open=pg'), '/connections?open=pg')
  assert.equal(based('/side/bots'), undefined)
  assert.equal(based('/acme/api/export'), undefined)
})

test('a link to review an app opens over the chat it is in, even from its old address', () => {
  assert.equal(link('/apps?open=team-apps&id=app_1', 'https://app.openhut.dev/bots/ag_1/threads/th_2?app=x'), '/bots/ag_1/threads/th_2?open=team-apps&id=app_1')
  assert.equal(link('/work?open=team-apps&id=app_1', 'https://app.openhut.dev/inbox'), '/inbox?open=team-apps&id=app_1')
  assert.equal(link('/apps?open=team-apps&id=app_1', 'https://app.openhut.dev/settings/general'), '/apps?open=team-apps&id=app_1')
  assert.equal(link('/apps', 'https://app.openhut.dev/bots/ag_1'), '/apps')
})

test('an old /agents link lands on the same /bots page, keeping the rest of the path', () => {
  assert.equal(movedPath('/agents'), '/bots')
  assert.equal(movedPath('/agents/ag_1'), '/bots/ag_1')
  assert.equal(movedPath('/agents/ag_1/threads/th_2/a/art_3'), '/bots/ag_1/threads/th_2/a/art_3')
  assert.equal(movedPath('/agents?new=1'), '/bots?new=1')
  assert.equal(movedPath('/agentsmith'), '/agentsmith')
  assert.equal(movedPath('/settings/agents'), '/settings/agents')
  assert.equal(movedPath('/bots/ag_1'), '/bots/ag_1')
})

test('the Work board\'s address opens Apps', () => {
  assert.equal(movedPath('/work'), '/apps')
  assert.equal(movedPath('/tasks?mine=1'), '/apps?mine=1')
  assert.equal(movedPath('/workers'), '/workers')
})

test('an old link to a connection, from when they were called apps, lands on the same page', () => {
  for (const [old, now] of [
    ['/settings/apps', '/settings/connections'],
    ['/settings/apps?for=ag_1', '/settings/connections?for=ag_1'],
    ['/bots/ag_1/apps/cn_2', '/bots/ag_1/connections/cn_2'],
    ['/agents/ag_1/apps/cn_2', '/bots/ag_1/connections/cn_2'],
    ['/bots/ag_1/setup/apps', '/bots/ag_1/setup/connections'],
    ['/bots/ag_1/setup?open=apps%3Acn_2', '/bots/ag_1/setup?open=connections%3Acn_2'],
    ['/bots/ag_1/setup?open=apps:cn_2', '/bots/ag_1/setup?open=connections:cn_2'],
    ['/bots/ag_1/setup?open=add-app', '/bots/ag_1/setup?open=add-connection'],
  ] as const) assert.equal(movedPath(old), now)
  for (const team of ['/apps', '/apps/app_1', '/apps?open=team-apps&id=app_1', '/bots/apps', '/bots/ag_1/connections/cn_2']) assert.equal(movedPath(team), team)
})
