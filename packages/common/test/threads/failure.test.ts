import test from 'node:test'
import assert from 'node:assert/strict'
import { failureParts } from '../../src/threads/failure.ts'

test('a failed reply links the settings it names, and any other error stays as it is', () => {
  assert.deepEqual(failureParts('Your Claude plan is used up until 4:40 PM. To go on now, pick another model in Mo\'s Desk 2.0\'s settings.'), [
    { text: 'Your Claude plan is used up until 4:40 PM. To go on now, ' }, { text: 'pick another model in Mo\'s Desk 2.0\'s settings', to: 'bot' }, { text: '.' },
  ])
  assert.deepEqual(failureParts('An owner or admin can connect it again in Settings › AI Providers.').map(({ to }) => to), [undefined, 'providers', undefined])
  assert.deepEqual(failureParts('Something broke.'), [{ text: 'Something broke.' }])
})
