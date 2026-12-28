import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import * as T from 'three'
import { empty } from '../sculpt/index.ts'
import { frontAngle } from './framing.ts'
import type { Session } from '../web/session.ts'

// Keep the real scene and geometry. Only the WebGL renderer needs a GPU.
const stub = `
  export * from '${import.meta.resolve('three')}'
  export class WebGLRenderer {
    constructor({ canvas }) { return canvas.renderer }
  }
`
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'three') return next(name, context)
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stub) }
  },
})
const { lightVillage } = await import('../web/village-scene.ts')
hooks.deregister()

function street(still = true) {
  const calls: string[] = []
  const frames: FrameRequestCallback[] = []
  const turns: number[] = []
  Object.assign(globalThis, {
    document: new EventTarget(), devicePixelRatio: 1,
    matchMedia: () => Object.assign(new EventTarget(), { matches: still }),
    requestAnimationFrame: (fn: FrameRequestCallback) => frames.push(fn),
    cancelAnimationFrame() {},
  })
  const canvas = Object.assign(new EventTarget(), {
    getContext: () => ({}), clientWidth: 600, clientHeight: 400,
    renderer: {
      setPixelRatio() {},
      getSize: () => new T.Vector2(600, 400),
      render(scene: T.Scene) {
        let houses = 0
        scene.traverse(obj => {
          if (!(obj instanceof T.Mesh && obj.geometry.hasAttribute('localCm'))) return
          houses++
          turns.push(new T.Euler().setFromQuaternion(obj.getWorldQuaternion(new T.Quaternion()), 'YXZ').y)
        })
        calls.push('draw ' + houses)
      },
      dispose() { calls.push('dispose') },
      forceContextLoss() {
        calls.push('loss')
        canvas.dispatchEvent(new Event('webglcontextlost'))
      },
    },
  })
  const houses = ['good', 'bad'].map(id => ({ id, name: id, by: '', at: '', pieces: 1 }))
  const session = {
    async neighbour(id: string) {
      const state = empty()
      if (id === 'bad') Object.defineProperty(state, 'board', { get() {
        calls.push('bad')
        throw new Error('cannot bake')
      } })
      else state.board.lines.push({ id, body: { shape: 'box', of: 'icing', at: [0, 0, 0], turn: [0, 0, 0] } })
      return { state }
    },
  }
  const village = lightVillage(canvas as unknown as HTMLCanvasElement, session as Session, houses, () => calls.push('failed'))
  return { village, calls, frames, turns }
}

test('a failed bake is consumed once and the next house draws even with reduced motion', async () => {
  const { village, calls, frames } = street()
  village.move([{ index: 0, x: 100, visible: true }, { index: 1, x: 300, visible: true }], 200, 0, 300)
  await Promise.resolve()
  for (let i = 0; i < 3; i++) frames.shift()!(i * 16)
  assert.deepEqual(calls, ['bad', 'draw 0', 'draw 1', 'draw 1'])
  assert.equal(frames.length, 0)
  village.dispose()
})

test('leaving releases the village context after disposal without reporting a failure', () => {
  const { village, calls } = street()
  village.dispose()
  assert.deepEqual(calls, ['dispose', 'loss'])
})

test('a house swings around the side that its baker saw, and a hand can turn it further', async () => {
  const { village, frames, turns } = street(false)
  village.move([{ index: 0, x: 100, visible: true }], 200, 0, 300)
  await Promise.resolve()
  const minute = () => { for (let i = 0; i < 1200; i++) frames.shift()!((now += 50)) }
  let now = 0
  minute()
  const off = turns.map(turn => turn - frontAngle)
  assert.ok(Math.max(...off) > .5 && Math.min(...off) < -.5, 'it moves to both sides')
  assert.ok(off.every(turn => Math.abs(turn) < .6), 'it never shows its back')
  turns.length = 0
  village.turn(0, 1)
  minute()
  const middle = (Math.max(...turns) + Math.min(...turns)) / 2
  assert.ok(Math.abs(middle - frontAngle - 1) < .02, 'the hand moves the middle of the swing')
  village.dispose()
})
