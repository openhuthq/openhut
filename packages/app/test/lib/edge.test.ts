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

const { coverBelow, edgePage, handleBack } = await import('../../src/lib/edge.ts')

const page = { style: { transform: '', translate: '', transition: '', animation: '' }, offsetWidth: 390, offsetHeight: 844, closest: () => null, contains: () => false, hasAttribute: () => false, previousElementSibling: null }
const leave = edgePage({ page: { current: page as unknown as HTMLElement }, back: () => assert.fail('a lost swipe never goes back') })
let at = 0
const touch = (x: number, id = 1, y = 420) => ({ identifier: id, clientX: x, clientY: y })
const event = (x: number, id = 1, y = 420) => ({ touches: [touch(x, id, y)], changedTouches: [touch(x, id, y)], timeStamp: (at += 30), preventDefault: () => undefined })

function halfSwipe() {
  fire('touchstart', event(4))
  for (const x of [14, 28, 44, 58, 69]) fire('touchmove', event(x))
  assert.equal(page.style.transform, 'translate3d(65.00px, 0, 0)')
  assert.equal('dragging' in root.dataset, false)
  assert.equal(props.has('--drag'), false)
}

function settled() {
  assert.equal(page.style.transform, '')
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
  fire('touchmove', event(140, 7))
  assert.equal(page.style.transform, '')
  leave()
})

test('full-width swipe-back works from anywhere in the page body and passes release velocity', () => {
  let popped = 0
  let releaseVelocity = 0
  const bodyPage = { style: { transform: '', translate: '', transition: '', animation: '' }, offsetWidth: 390, offsetHeight: 844, closest: () => null, contains: () => true, hasAttribute: () => false, previousElementSibling: null }
  const pop = edgePage({ page: { current: bodyPage as unknown as HTMLElement }, back: (velocity = 0) => { popped += 1; releaseVelocity = velocity } })
  fire('touchstart', event(180, 9))
  for (const x of [210, 260, 320]) fire('touchmove', event(x, 9))
  assert.equal(bodyPage.style.transform, 'translate3d(140.00px, 0, 0)')
  fire('touchend', event(320, 9))
  assert.equal(popped, 1)
  assert.ok(releaseVelocity > 1000, `expected px/s velocity > 1000, got ${releaseVelocity}`)
  assert.equal('dragging' in root.dataset, false)
  assert.equal(props.has('--drag'), false)
  pop()
})

test('a vertical sheet dismisses on downward swipe without mutating html custom properties', () => {
  let dismissed = 0
  const sheet = { style: { transform: '', translate: '', transition: '', animation: '' }, offsetWidth: 390, offsetHeight: 600, closest: () => null, contains: () => true, hasAttribute: () => false, previousElementSibling: null }
  const pop = edgePage({ page: { current: sheet as unknown as HTMLElement }, axis: 'y', back: () => { dismissed += 1 } })
  fire('touchstart', event(195, 11, 100))
  for (const y of [130, 200, 290]) fire('touchmove', event(195, 11, y))
  assert.equal(sheet.style.transform, 'translate3d(0, 190.00px, 0)')
  assert.equal(props.has('--sheet-drag'), false)
  fire('touchend', event(195, 11, 290))
  assert.equal(dismissed, 1)
  pop()
})

test('handleBack pops the topmost page and returns false when stack is empty', () => {
  const closed: string[] = []
  const a = edgePage({ page: { current: { ...page } as unknown as HTMLElement }, back: () => closed.push('a') })
  const b = edgePage({ page: { current: { ...page } as unknown as HTMLElement }, back: () => closed.push('b') })
  assert.equal(handleBack(), true)
  b()
  assert.equal(handleBack(), true)
  a()
  assert.equal(handleBack(), false)
  assert.deepEqual(closed, ['b', 'a'])
})

test('downward swipe inside a pushed subpage delegates to the parent sheet', () => {
  let parentClosed = 0
  let childPopped = 0
  const childNode = { style: { translate: '', transition: '' }, offsetWidth: 390, offsetHeight: 600, closest: () => null, contains: () => false }
  const parentNode = { style: { translate: '', transition: '' }, offsetWidth: 390, offsetHeight: 600, closest: () => null, contains: (other: unknown) => other === childNode }
  const popParent = edgePage({ page: { current: parentNode as unknown as HTMLElement }, axis: 'both', back: () => { parentClosed += 1 } })
  const popChild = edgePage({ page: { current: childNode as unknown as HTMLElement }, axis: 'x', back: () => { childPopped += 1 } })
  fire('touchstart', event(195, 15, 80))
  for (const y of [120, 200, 300]) fire('touchmove', event(195, 15, y))
  fire('touchend', event(195, 15, 300))
  assert.equal(parentClosed, 1)
  assert.equal(childPopped, 0)
  popChild()
  popParent()
})

test('a pushed page covers what is under it until it pops, and leaves what was covered before alone', () => {
  const sidebar = new Node(body)
  const contents = new Node(body)
  contents.previousElementSibling = sidebar
  const bot = new Node(contents)
  const main = new Node(bot)
  const thread = new Node(bot)
  thread.previousElementSibling = main
  const uncoverBot = coverBelow(bot as unknown as HTMLElement)
  assert.deepEqual([sidebar.inert, main.inert], [true, false])
  const uncoverThread = coverBelow(thread as unknown as HTMLElement)
  assert.deepEqual([sidebar.inert, main.inert], [true, true])
  uncoverThread()
  assert.deepEqual([sidebar.inert, main.inert], [true, false])
  uncoverBot()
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
  const bot = new Node(contents)
  const thread = new Node(bot)
  const uncoverThread = coverBelow(thread as unknown as HTMLElement)
  const uncoverBot = coverBelow(bot as unknown as HTMLElement)
  uncoverThread()
  assert.equal(sidebar.inert, true)
  uncoverBot()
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
