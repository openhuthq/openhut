import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tabsFor } from '../../../src/features/settings/tabs.ts'

const names = () => tabsFor().map(({ name }) => name)

test('settings are yours first (Profile, Appearance, Subscriptions, Phone), then the organization’s, with Admin last for owners and admins', () => {
  assert.deepEqual(names(), ['Profile', 'Appearance', 'Subscriptions', 'Phone', 'General', 'People', 'Computers', 'Models', 'Voice', 'Apps', 'Updates'])
  assert.deepEqual(tabsFor().map(({ scope }) => scope), ['you', 'you', 'you', 'you', 'org', 'org', 'org', 'org', 'org', 'org', 'org'])
  assert.equal(tabsFor({ admin: true }).at(-1)?.name, 'Admin')
})

test('on Cloud, Billing opens the control plane, and Updates hides when the install is updated for you', () => {
  const tabs = tabsFor({ cloudUrl: 'https://cloud.openhut.dev', updatesManaged: true })
  assert.equal(tabs.find(({ slug }) => slug === 'billing')?.href, 'https://cloud.openhut.dev/billing')
  assert.ok(!tabs.some(({ slug }) => slug === 'updates'))
})

test('the phone app leaves out what only makes sense on a computer: Computers, Phone, Updates and Admin', () => {
  assert.deepEqual(tabsFor({ admin: true, phone: true }).map(({ name }) => name), ['Profile', 'Appearance', 'Subscriptions', 'General', 'People', 'Models', 'Voice', 'Apps'])
})

test('every settings page says what it is for in one line', () => {
  for (const tab of tabsFor()) assert.ok(tab.subtitle && !tab.subtitle.includes('\n'), tab.name)
})

test('Apps is the connections window, so the sidebar chip and Settings open the same page', () => {
  assert.equal(tabsFor().find(({ slug }) => slug === 'apps')?.href, '/connections')
})
