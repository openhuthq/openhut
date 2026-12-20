import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardForms } from '../../src/lib/forms.ts'

test('delayed keyboard scrolling follows the currently focused field', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const doc = Object.assign(new EventTarget(), { activeElement: null as EventTarget | null })
  const calls: number[] = []
  Object.assign(globalThis, {
    document: doc,
    MutationObserver: class { observe() {} },
    matchMedia: () => ({ matches: true }),
  })
  try {
    guardForms()
    for (const id of [1, 2]) {
      const field = { matches: () => true, scrollIntoView: () => calls.push(id) }
      doc.activeElement = field as unknown as EventTarget
      doc.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: field }))
    }
    t.mock.timers.tick(400)
    assert.deepEqual(calls, [2])
  } finally {
    for (const key of ['document', 'MutationObserver', 'matchMedia']) Reflect.deleteProperty(globalThis, key)
  }
})
