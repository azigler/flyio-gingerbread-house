import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { sound } from './sound.ts'

const piece = { of: 'icing', shape: 'ball', weight: 1, pan: 0, copies: 1 } as const

function visit(t: TestContext, first = () => Promise.resolve(), saved = new Map<string, string>()) {
  const log: unknown[] = []
  const listening: boolean[] = []
  const button = Object.assign(new EventTarget(), {
    textContent: '', setAttribute() {}, append() {}, remove() { log.push('removed') },
  })
  const view = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    },
  })
  Object.assign(globalThis, { window: view, document: { createElement: () => button } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
  })
  let tries = 0
  const room = sound({ append() {} } as HTMLElement, {
    createKitchenSound() {
      log.push('create')
      return {
        unlock() {
          log.push('unlock')
          return ++tries === 1 ? first() : Promise.resolve()
        },
        fire() { log.push('fire') },
        music(options) { log.push(options) },
        land(hit) { log.push(hit) },
        listening(on) { listening.push(on) },
        stop() { log.push('stop') },
      }
    },
  })
  function gesture(type: string, target: EventTarget = view) {
    // The window sees the gesture in capture before the button sees its click.
    view.dispatchEvent(Object.defineProperty(new Event(type), 'target', { value: target }))
    if (target === button) button.dispatchEvent(new Event(type))
  }
  return { room, log, saved, button, gesture, listening }
}

// ruling: helium-336p.11
test('the first tap lights the fire and the first piece starts the old record just once', async t => {
  const { room, gesture, log } = visit(t)
  room.land(piece)
  gesture('pointerdown')
  await settle()
  assert.deepEqual(log, [])
  gesture('pointerup')
  await settle()
  assert.deepEqual(log, ['create', 'unlock', 'fire'])
  room.land(piece)
  room.land(piece)
  assert.deepEqual(log.slice(3), [{ set: 'gramophone', once: true }, piece, piece])
})

// ruling: helium-336p.11
test('the first tap can choose quiet, even for the next visit', async t => {
  const { button, gesture, log, saved } = visit(t)
  assert.equal(button.textContent, 'Turn the sound off')
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) gesture(type, button)
  await settle()
  assert.deepEqual(log, [])
  assert.equal(saved.get('ginger.sound'), 'off')
  const next = visit(t, undefined, saved)
  assert.equal(next.button.textContent, 'Turn the sound on')
  next.gesture('pointerup')
  next.gesture('keydown')
  await settle()
  assert.deepEqual(next.log, [])
  next.gesture('click', next.button)
  await settle()
  assert.deepEqual(next.log, ['create', 'unlock', 'fire'])
})

test('a refusal leaves the button in place and the next gesture can try again', async t => {
  const { gesture, log } = visit(t, () => Promise.reject(new Error('refused')))
  gesture('pointerup')
  await settle()
  assert.deepEqual(log, ['create', 'unlock'])
  gesture('touchend')
  await settle()
  assert.deepEqual(log.slice(2), ['unlock', 'fire'])
})

test('two quick taps light one fire even if the first unlock is still waiting', async t => {
  const wait = Promise.withResolvers<void>()
  const { room, gesture, log } = visit(t, () => wait.promise)
  gesture('pointerup')
  room.land(piece)
  gesture('click')
  await settle()
  const once = ['create', 'unlock', 'unlock', 'fire', { set: 'gramophone', once: true }, piece]
  assert.deepEqual(log, once)
  wait.resolve()
  await settle()
  assert.deepEqual(log, once)
})

test('turning sound off cancels an unlock still in flight', async t => {
  const wait = Promise.withResolvers<void>()
  const { gesture, button, log } = visit(t, () => wait.promise)
  gesture('pointerup')
  gesture('click', button)
  wait.resolve()
  await settle()
  assert.deepEqual(log, ['create', 'unlock', 'stop'])
})

test('a key can open the kitchen, but the fire waits until the microphone is done', async t => {
  const { room, gesture, log, listening } = visit(t)
  gesture('keydown')
  room.listening(true)
  await settle()
  room.land(piece)
  assert.deepEqual(log, ['create', 'unlock'])
  room.listening(false)
  await settle()
  assert.deepEqual(log.slice(2), ['fire'])
  assert.deepEqual(listening, [true, false])
})
