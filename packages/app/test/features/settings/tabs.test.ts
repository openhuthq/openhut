import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tabsFor } from '../../../src/features/settings/tabs.ts'

const names = () => tabsFor().map(({ name }) => name)

test('settings is one flat list: General first, then People, Computers, Phone, Models, Apps and Updates, and Admin last for owners and admins', () => {
  assert.deepEqual(names(), ['General', 'People', 'Computers', 'Phone', 'Models', 'Apps', 'Updates'])
  assert.equal(tabsFor({ admin: true }).at(-1)?.name, 'Admin')
})

test('the phone app leaves out what only makes sense on a computer: Computers, Phone, Updates and Admin', () => {
  assert.deepEqual(tabsFor({ admin: true, phone: true }).map(({ name }) => name), ['General', 'People', 'Models', 'Apps'])
})

test('every settings page says what it is for in one line', () => {
  for (const tab of tabsFor()) assert.ok(tab.subtitle && !tab.subtitle.includes('\n'), tab.name)
})

test('Apps is the connections window, so the sidebar chip and Settings open the same page', () => {
  assert.equal(tabsFor().find(({ slug }) => slug === 'apps')?.href, '/connections')
})
