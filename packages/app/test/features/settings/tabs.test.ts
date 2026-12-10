import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tabsFor } from '../../../src/features/settings/tabs.ts'

const names = () => tabsFor().map(({ name }) => name)

test('settings are yours first (Profile, Security, Phone), then the organization’s, with Admin last for the owner only', () => {
  assert.deepEqual(names(), ['Profile', 'Security', 'Phone', 'General', 'People', 'Models', 'Usage', 'Voice', 'Apps'])
  assert.deepEqual(tabsFor().map(({ scope }) => scope), ['you', 'you', 'you', 'org', 'org', 'org', 'org', 'org', 'org'])
  assert.equal(tabsFor({ owner: true }).at(-1)?.name, 'Admin')
})

test('on Cloud, Billing is this organization’s own tab and Admin is hidden, since the Cloud sets it up', () => {
  const tabs = tabsFor({ owner: true, cloudUrl: 'https://cloud.openhut.dev' })
  const billing = tabs.find(({ slug }) => slug === 'billing')
  assert.equal(billing?.scope, 'org')
  assert.equal(billing?.href, undefined)
  assert.ok(!tabs.some(({ slug }) => slug === 'admin'))
  assert.equal(tabsFor({ cloudUrl: 'https://cloud.openhut.dev', waitlist: true }).at(-1)?.subtitle, 'Who gets into OpenHut Cloud')
})

test('the phone app leaves out what only makes sense on a computer: Phone and Admin', () => {
  assert.deepEqual(tabsFor({ owner: true, phone: true }).map(({ name }) => name), ['Profile', 'Security', 'General', 'People', 'Models', 'Usage', 'Voice', 'Apps'])
})

test('every settings page says what it is for in one line', () => {
  for (const tab of tabsFor()) assert.ok(tab.subtitle && !tab.subtitle.includes('\n'), tab.name)
})

test('Apps is the connections window, so the sidebar chip and Settings open the same page', () => {
  assert.equal(tabsFor().find(({ slug }) => slug === 'apps')?.href, '/connections')
})
