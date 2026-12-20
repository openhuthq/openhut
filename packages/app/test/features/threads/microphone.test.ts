import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { record, VoiceTake } from '../../../src/features/threads/microphone.ts'

function microphone(t: TestContext) {
  const events: string[] = []
  const track = { stop: () => events.push('release') }
  const stream = { getTracks: () => [track] }
  let finish: () => void
  class Recorder {
    state = 'inactive'
    onstop!: () => void
    ondataavailable!: (event: { data: Blob }) => void
    start() {
      events.push('start')
      this.state = 'recording'
      finish = () => {
        this.state = 'inactive'
        this.ondataavailable({ data: new Blob(['last chunk']) })
        this.onstop()
      }
    }
    stop() { events.push('stop'); this.state = 'inactive' }
  }
  class Context {
    createAnalyser() { return { fftSize: 32 } }
    createMediaStreamSource() { return { connect() {} } }
    resume() {}
    close() { events.push('close') }
  }
  Object.assign(navigator, { mediaDevices: { getUserMedia: async () => stream } })
  Object.assign(globalThis, { MediaRecorder: Recorder, AudioContext: Context })
  t.after(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices')
    Reflect.deleteProperty(globalThis, 'MediaRecorder')
    Reflect.deleteProperty(globalThis, 'AudioContext')
  })
  return { events, finish: () => finish() }
}

test('cancel while the permission prompt is open releases a late stream without recording', async (t) => {
  const { events } = microphone(t)
  let active = true
  const pending = record({ current: () => active, onLevel() {} })
  active = false
  assert.equal(await pending, undefined)
  assert.deepEqual(events, ['release'])
})

test('Done stops the mic immediately and keeps the final audio chunk before closing the audio graph', async (t) => {
  const { events, finish } = microphone(t)
  const session = await record({ current: () => true, onLevel() {} })
  assert.ok(session)
  session.stop()
  session.stop()
  assert.deepEqual(events, ['start', 'stop', 'release'])
  finish()
  assert.equal(await (await session.done).text(), 'last chunk')
  assert.deepEqual(events, ['start', 'stop', 'release', 'close'])
})

test('a disconnected device releases the capture and cancels the recording timer', async (t) => {
  const { events, finish } = microphone(t)
  const session = await record({ current: () => true, onLevel() {} })
  assert.ok(session)
  finish()
  await session.done
  assert.deepEqual(events, ['start', 'release', 'close'])
})

test('cover stops attached and late recorders once, and invalidates a requested send across rapid return', async t => {
  const { events, finish } = microphone(t)
  for (const late of [false, true]) {
    const take = new VoiceTake()
    const session = await record({ current: () => true, onLevel() {} })
    assert.ok(session)
    if (late) take.cancel()
    assert.equal(take.attach(session.stop), !late)
    take.cancel()
    take.cancel()
    finish()
    await session.done
  }
  assert.deepEqual(events, ['start', 'stop', 'release', 'close', 'start', 'stop', 'release', 'close'])
  const said: string[] = []
  const receive = (text: string, send: boolean) => said.push(text + ':' + send)
  const old = new VoiceTake()
  old.attach(() => {})
  old.finish(true)
  const late = Promise.withResolvers<string>()
  const pending = old.deliver(() => late.promise, receive)
  old.cancel()
  assert.ok(old.controller.signal.aborted)
  const current = new VoiceTake()
  current.attach(() => {})
  current.finish(true)
  await current.deliver(async () => 'current', receive)
  late.resolve('old')
  await pending
  await old.deliver(async () => 'late decode', receive)
  assert.deepEqual(said, ['current:true'])
})
