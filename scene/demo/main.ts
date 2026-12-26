import { createScene } from '../index.ts'
import { createKitchen } from '../kitchen.ts'
import { answers } from './fixture.ts'

const canvas = document.querySelector('canvas')!
const params = new URLSearchParams(location.search)
const capture = params.get('capture') === '1' ? createKitchen(canvas, true) : undefined
const scene = capture?.scene ?? createScene(canvas)

function replay() {
  scene.load({ v: 1, sees: 'front', wishes: [], pieces: [] })
  for (const answer of answers) scene.play(answer)
}

document.getElementById('replay')!.addEventListener('click', replay)
document.getElementById('stop')!.addEventListener('click', scene.stop)
replay()

if (capture) {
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
      `${api.partsDrawn}/40 drawn  ·  ${api.partsInAir} in the air`,
      `${api.calls} draws  ·  ${api.triangles.toLocaleString()} triangles  ·  ${api.pixelRatio.toFixed(2)}×`,
      `${(api.textureBytes / 2 ** 20).toFixed(1)} MiB textures  ·  ${fps} fps`,
      `5 s p95 ${p95Ms.toFixed(1)} ms  ·  JS mean ${jsMeanMs.toFixed(2)} ms`,
    ].join('\n')
    setTimeout(read, 400)
  }
  read()
}
