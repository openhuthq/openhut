import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tabsFor } from '../../../src/features/settings/tabs.ts'

const names = () => tabsFor().map(({ name }) => name)

test('settings are yours first (Profile, Phone), then the organization’s, with Admin last for the owner only', () => {
  assert.deepEqual(names(), ['Profile', 'Phone', 'General', 'People', 'Computers', 'Models', 'Usage', 'Voice', 'Apps'])
  assert.deepEqual(tabsFor().map(({ scope }) => scope), ['you', 'you', 'org', 'org', 'org', 'org', 'org', 'org', 'org'])
  assert.equal(tabsFor({ owner: true }).at(-1)?.name, 'Admin')
})

test('on Cloud, Billing opens the control plane and Admin is hidden, since the Cloud sets it up', () => {
  const tabs = tabsFor({ owner: true, cloudUrl: 'https://cloud.openhut.dev' })
  assert.equal(tabs.find(({ slug }) => slug === 'billing')?.href, 'https://cloud.openhut.dev/billing')
  assert.ok(!tabs.some(({ slug }) => slug === 'admin'))
})

test('the phone app leaves out what only makes sense on a computer: Computers, Phone and Admin', () => {
  assert.deepEqual(tabsFor({ owner: true, phone: true }).map(({ name }) => name), ['Profile', 'General', 'People', 'Models', 'Usage', 'Voice', 'Apps'])
})

test('every settings page says what it is for in one line', () => {
  for (const tab of tabsFor()) assert.ok(tab.subtitle && !tab.subtitle.includes('\n'), tab.name)
})

test('Apps is the connections window, so the sidebar chip and Settings open the same page', () => {
  assert.equal(tabsFor().find(({ slug }) => slug === 'apps')?.href, '/connections')
})
