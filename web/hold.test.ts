import { Microphone } from './ear.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Ear, Hold, LONGEST } from './hold.ts'

function button(options: { question?: number; no?: boolean } = {}) {
  let clock = 0
  let live = false
  let lost = () => {}
  let alarm: (() => void) | null = null
  const log: string[] = []
  const ear: Ear = {
    async open() {
      log.push('open')
      clock += options.question ?? 0
      if (options.question) hold.release() // the question takes the finger off the button
      if (options.no) throw new Error('no')
      live = true
    },
    live: () => live,
    start: () => void log.push('start'),
    async stop() {
      log.push('stop')
      return new Blob(['sound'])
    },
    onLost: (tell) => void (lost = tell),
  }
  const hold = new Hold({
    ear,
    touch: () => void log.push('touch'),
    send: (sound) => void log.push(`send ${sound.size}`),
    state() {},
    hint: (hint) => void log.push(hint),
    now: () => clock,
    after: (ms, run) => {
      assert.equal(ms, LONGEST)
      alarm = run
      return () => void (alarm = null)
    },
  })
  return { hold, log, wait: (ms: number) => void (clock += ms), hangUp: () => { live = false; lost() }, ring: () => alarm?.() }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

test('the first hold only asks, and nothing goes out', async () => {
  const b = button({ question: 2000 })
  await b.hold.press()
  b.hold.release()
  await settle()
  assert.deepEqual(b.log, ['touch', 'open', 'ready'])
  await b.hold.press()
  b.wait(1500)
  b.hold.release()
  await settle()
  assert.deepEqual(b.log.slice(3), ['touch', 'start', 'stop', 'send 5'])
})

test('no question was shown, because the browser knows us: the first hold talks', async () => {
  const b = button()
  await b.hold.press()
  b.wait(900)
  b.hold.release()
  await settle()
  assert.deepEqual(b.log, ['touch', 'open', 'start', 'stop', 'send 5'])
})

test('no microphone: the hint waits until the finger is up', async () => {
  const b = button({ no: true })
  await b.hold.press()
  assert.deepEqual(b.log, ['touch', 'open'])
  b.hold.release()
  assert.deepEqual(b.log, ['touch', 'open', 'refused'])
})

test('a refusal in the question of the browser gives the hint at once', async () => {
  const b = button({ no: true, question: 3000 })
  await b.hold.press()
  assert.deepEqual(b.log, ['touch', 'open', 'refused'])
})

test('a tap sends nothing', async () => {
  const b = button()
  await b.hold.press()
  b.wait(120)
  b.hold.release()
  await settle()
  assert.deepEqual(b.log.slice(-2), ['stop', 'short'])
})

test('Escape sends nothing', async () => {
  const b = button()
  await b.hold.press()
  b.wait(5000)
  b.hold.drop()
  await settle()
  assert.equal(b.log.at(-1), 'stop')
})

test('a phone call ends the hold, what was said goes out, and the next hold asks anew', async () => {
  const b = button()
  await b.hold.press()
  b.wait(3000)
  b.hangUp()
  b.hold.release()
  await settle()
  assert.equal(b.log.filter((l) => l.startsWith('send')).length, 1)
  await b.hold.press()
  assert.equal(b.log.filter((l) => l === 'open').length, 2)
})

test('thirty seconds are the end of a hold, and a second press in it does nothing', async () => {
  const b = button()
  await b.hold.press()
  await b.hold.press()
  assert.equal(b.log.filter((l) => l === 'start').length, 1)
  b.wait(LONGEST)
  b.ring()
  await settle()
  b.hold.release()
  assert.equal(b.log.filter((l) => l.startsWith('send')).length, 1)
})

function microphone(t: import('node:test').TestContext) {
  const track = Object.assign(new EventTarget(), {
    enabled: true, muted: false, readyState: 'live',
    stop() { this.readyState = 'ended' },
  })
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
  const doc = Object.assign(new EventTarget(), { hidden: false })
  class Recorder extends EventTarget {
    static isTypeSupported() { return true }
    start() { throw new Error('recorder failed') }
  }
  function replace(target: object, key: string, value: unknown) {
    const old = Object.getOwnPropertyDescriptor(target, key)
    Object.defineProperty(target, key, { value, configurable: true })
    t.after(() => {
      if (old) Object.defineProperty(target, key, old)
      else Reflect.deleteProperty(target, key)
    })
  }
  replace(globalThis, 'document', doc)
  replace(globalThis, 'window', new EventTarget())
  replace(globalThis, 'MediaRecorder', Recorder)
  replace(navigator, 'mediaDevices', { getUserMedia: async () => stream })
  return { ear: new Microphone(), track, doc, Recorder }
}

test('a recorder that fails to start leaves no live microphone', async (t) => {
  const { ear, track } = microphone(t)
  await ear.open()
  assert.ok(ear.live())
  assert.throws(() => ear.start(), /recorder failed/)
  assert.equal(track.readyState, 'ended')
  assert.equal(ear.live(), false)
})

test('a disabled microphone expires two minutes after the last hold', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ear, track, Recorder } = microphone(t)
  Object.assign(Recorder.prototype, { state: 'inactive', start() {} })
  await ear.open()
  for (let i = 0; i < 2; i++) {
    ear.start()
    t.mock.timers.tick(1000)
    assert.ok(track.enabled && ear.live())
    await ear.stop()
    assert.equal(track.enabled, false)
    t.mock.timers.tick(119_999)
    assert.ok(ear.live())
  }
  t.mock.timers.tick(1)
  assert.equal(track.readyState, 'ended')
})

test('hiding or closing the page retires a pending grant or an idle track', async (t) => {
  const { ear, track, doc } = microphone(t)
  const opening = ear.open()
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  await assert.rejects(opening, { name: 'AbortError' })
  assert.equal(track.readyState, 'ended')
  doc.hidden = false
  track.readyState = 'live'
  await ear.open()
  assert.ok(ear.live())
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(track.readyState, 'ended')
})
