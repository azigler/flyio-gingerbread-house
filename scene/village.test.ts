import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import * as T from 'three'
import { empty } from '../sculpt/index.ts'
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

function street() {
  const calls: string[] = []
  const frames: FrameRequestCallback[] = []
  Object.assign(globalThis, {
    document: new EventTarget(), devicePixelRatio: 1,
    matchMedia: () => Object.assign(new EventTarget(), { matches: true }),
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
          if (obj instanceof T.Mesh && obj.geometry.hasAttribute('localCm')) houses++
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
  return { village, calls, frames }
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
