import { createScene } from '../index.ts'
import type { Answer } from '../../rules/types.ts'
import example from '../../rules/example-house.json' with { type: 'json' }

const scene = createScene(document.querySelector('canvas')!)
function replay() {
  scene.load({ v: 1, sees: 'front', wishes: [], pieces: [] })
  scene.play(example.answers[0] as Answer)
}
document.getElementById('replay')!.addEventListener('click', replay)
document.getElementById('stop')!.addEventListener('click', scene.stop)
replay()
