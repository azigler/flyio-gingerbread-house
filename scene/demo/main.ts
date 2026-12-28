/// <reference types="vite/client" />
import { createKitchen } from '../kitchen.ts'
import { apply, empty, read } from '../../sculpt/index.ts'
import build from '../../fixtures/builds/teapot--r2-opus-low.txt?raw'

const canvas = document.querySelector('canvas')!
const params = new URLSearchParams(location.search)
const manual = params.get('capture') === '1'
const capture = createKitchen(canvas, manual, params.get('weak') === '1')
const scene = capture.scene

function replay() {
  let state = empty()
  scene.load(state)
  for (const line of build.split('\n')) {
    const result = read(line, state.board)
    if (!result.ok) continue
    const { answer, state: next } = apply(state, result.op, false)
    if (answer.ok) scene.play(answer.op, next)
    state = next
  }
}

document.getElementById('replay')!.addEventListener('click', replay)
document.getElementById('stop')!.addEventListener('click', scene.stop)
replay()

if (manual) {
  Object.assign(window, {
    __motionProof: {
      ready: capture.ready,
      canvas,
      seek(t: number) {
        capture.resetClock()
        replay()
        return capture.paint(t, 0)
      },
      step(dt: number, t: number) { return capture.paint(t, dt) },
    },
  })
}

if (params.has('perf')) {
  const output = document.querySelector('output')!
  output.hidden = false
  function read() {
    const api = window.scene
    if (!api) return
    const { meanMs, jsMeanMs, p95Ms } = api.frameTime5s
    const fps = meanMs ? (1000 / meanMs).toFixed(1) : '--'
    output.value = [
      `${api.level}  ·  ${api.partsDrawn} drawn  ·  ${api.partsInAir} in the air`,
      `${api.calls} draws  ·  ${api.triangles.toLocaleString()} triangles  ·  ${api.pixelRatio.toFixed(2)}×`,
      `${(api.textureBytes / 2 ** 20).toFixed(1)} MiB textures  ·  ${fps} fps`,
      `5 s p95 ${p95Ms.toFixed(1)} ms  ·  JS mean ${jsMeanMs.toFixed(2)} ms`,
    ].join('\n')
    setTimeout(read, 400)
  }
  read()
}
