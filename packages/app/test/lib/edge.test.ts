import { test } from 'node:test'
import assert from 'node:assert/strict'

type Listener = (event: unknown) => void
const listeners = new Map<string, Set<Listener>>()
const on = (type: string, listener: Listener) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)?.add(listener) }
const off = (type: string, listener: Listener) => { listeners.get(type)?.delete(listener) }
const fire = (type: string, event: unknown = {}) => { for (const listener of [...listeners.get(type) ?? []]) listener(event) }
const props = new Map<string, string>()
const root = { dataset: {} as Record<string, string>, style: { setProperty: (key: string, value: string) => props.set(key, value), removeProperty: (key: string) => props.delete(key) } }
class Node {
  inert = false
  toasts = false
  previousElementSibling: Node | null = null
  children: Node[] = []
  parentElement: Node | null
  constructor(parent: Node | null = null) { this.parentElement = parent; parent?.children.push(this) }
  matches() { return this.toasts }
  querySelector(): Node | null { return this.children.find((child) => child.matches() || child.querySelector()) ?? null }
}
const body = new Node()
const doc = { body, visibilityState: 'visible', documentElement: root, addEventListener: on, removeEventListener: off, querySelectorAll: () => [], querySelector: () => null }
Object.assign(globalThis, { HTMLElement: Node, document: doc, addEventListener: on, matchMedia: () => ({ matches: false }) })

const { coverBelow, edgePage } = await import('../../src/lib/edge.ts')

const page = { style: { translate: '', transition: '' }, offsetWidth: 390, closest: () => null, contains: () => false }
const leave = edgePage({ page: { current: page as unknown as HTMLElement }, back: () => assert.fail('a lost swipe never goes back') })
let at = 0
const touch = (x: number, id = 1) => ({ identifier: id, clientX: x, clientY: 420 })
const event = (x: number, id = 1) => ({ touches: [touch(x, id)], changedTouches: [touch(x, id)], timeStamp: (at += 30), preventDefault: () => undefined })

function halfSwipe() {
  fire('touchstart', event(4))
  for (const x of [14, 28, 44, 58, 69]) fire('touchmove', event(x))
  assert.equal(page.style.translate, '65px 0')
  assert.equal(root.dataset.dragging, '')
  assert.equal(props.get('--drag'), String(65 / 390))
}

function settled() {
  assert.equal(page.style.translate, '0 0')
  assert.equal('dragging' in root.dataset, false)
  assert.equal(props.has('--drag'), false)
}

test('a half swipe slides back when the app goes to the background', () => {
  halfSwipe()
  doc.visibilityState = 'hidden'
  fire('visibilitychange')
  doc.visibilityState = 'visible'
  settled()
})

test('a half swipe slides back when the page is hidden', () => {
  halfSwipe()
  fire('pagehide')
  settled()
})

test('a half swipe slides back on any touchcancel, even for another finger', () => {
  halfSwipe()
  fire('touchcancel', event(69, 2))
  settled()
})

test('a half swipe whose end never came slides back on the next touch', () => {
  halfSwipe()
  fire('touchstart', event(200, 7))
  settled()
  fire('touchmove', event(260, 7))
  assert.equal(page.style.translate, '0 0')
  leave()
})

test('a pushed page covers what is under it until it pops, and leaves what was covered before alone', () => {
  const sidebar = new Node(body)
  const contents = new Node(body)
  contents.previousElementSibling = sidebar
  const agent = new Node(contents)
  const main = new Node(agent)
  const thread = new Node(agent)
  thread.previousElementSibling = main
  const uncoverAgent = coverBelow(agent as unknown as HTMLElement)
  assert.deepEqual([sidebar.inert, main.inert], [true, false])
  const uncoverThread = coverBelow(thread as unknown as HTMLElement)
  assert.deepEqual([sidebar.inert, main.inert], [true, true])
  uncoverThread()
  assert.deepEqual([sidebar.inert, main.inert], [true, false])
  uncoverAgent()
  assert.deepEqual([sidebar.inert, main.inert], [false, false])
})

test('a page pushed over everything leaves the toasts reachable', () => {
  const root = new Node(body)
  const app = new Node(root)
  const toaster = new Node(root)
  toaster.toasts = true
  const portal = new Node(body)
  portal.previousElementSibling = root
  const uncover = coverBelow(new Node(portal) as unknown as HTMLElement)
  assert.deepEqual([root.inert, app.inert, toaster.inert], [false, true, false])
  uncover()
  assert.equal(app.inert, false)
})

test('a thread opened by link, whose page covers first, still leaves home covered after it pops', () => {
  const sidebar = new Node(body)
  const contents = new Node(body)
  contents.previousElementSibling = sidebar
  const agent = new Node(contents)
  const thread = new Node(agent)
  const uncoverThread = coverBelow(thread as unknown as HTMLElement)
  const uncoverAgent = coverBelow(agent as unknown as HTMLElement)
  uncoverThread()
  assert.equal(sidebar.inert, true)
  uncoverAgent()
  assert.equal(sidebar.inert, false)
  const other = new Node(body)
  other.inert = true
  const page = new Node(body)
  page.previousElementSibling = other
  coverBelow(page as unknown as HTMLElement)()
  assert.equal(other.inert, true)
})

test('Escape follows only the active page and leaves canceled or synthetic sign-in events alone', () => {
  const exits: string[] = []
  const route = (name: string, covered = false) => edgePage({
    page: { current: { ...page, closest: () => covered ? body : null, querySelector: () => body } as unknown as HTMLElement },
    back: () => exits.push(name),
  })
  const pop = route('bot')
  const thread = route('thread')
  const covered = route('covered', true)
  const key = { key: 'Escape', cancelable: true, preventDefault() {} }
  for (const skip of [{ defaultPrevented: true }, { cancelable: false }, { isComposing: true }, { repeat: true }]) fire('keydown', { ...key, ...skip })
  fire('keydown', key)
  thread()
  fire('keydown', key)
  covered()
  pop()
  assert.deepEqual(exits, ['thread', 'bot'])
})
