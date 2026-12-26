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
