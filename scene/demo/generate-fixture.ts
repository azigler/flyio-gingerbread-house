import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import workedHouse from '../../rules/example-house.json' with { type: 'json' }
import { openHouse } from '../../rules/index.ts'
import type { Fields, Order } from '../../rules/types.ts'

function add(id: string, part: string, on: string, fields: Fields): Order {
  return { op: 'add', id, part, on, ...fields }
}

const [front, back, left, right] = (workedHouse.orders as Order[]).slice(0, 4)
assert(front && back && left && right)

const orders: Order[] = [
  front, back, left, right,
  add('left-roof', 'ginger shingles', 'left', { at: [0, 16], turn: 90, size: [20, 18, 2] }),
  add('right-roof', 'ginger shingles', 'right', { at: [0, 16], turn: 270, size: [20, 18, 2] }),
  add('front-door', 'arched door', 'front', { at: [0, 0] }),
  add('front-window-left', 'sugar window', 'front', { at: [-7, 6] }),
  add('front-window-right', 'sugar window', 'front', { at: [7, 6] }),
  add('gable-window', 'sugar window', 'front', { at: [0, 17] }),
  add('left-window', 'sugar window', 'left', { at: [2.5, 6] }),
  add('right-window', 'sugar window', 'right', { at: [-2.5, 6] }),
  add('chimney', 'leaning chimney', 'right-roof', { at: [3.5, 13], size: [2, 6, 2] }),
  add('shells-left', 'piped shells', 'front', { at: [-7, 4.9] }),
  add('shells-right', 'piped shells', 'front', { at: [7, 4.9] }),
  add('shells-left-wall', 'piped shells', 'left', { at: [2.5, 4.9] }),
  add('shells-right-wall', 'piped shells', 'right', { at: [-2.5, 4.9] }),
  add('left-drips-front', 'long drips', 'left', { face: 'front', at: [6.8, 12.15] }),
  add('left-drips-middle', 'long drips', 'left', { face: 'front', at: [1.5, 12.15] }),
  add('left-drips-back', 'long drips', 'left', { face: 'front', at: [-4.9, 12.15] }),
  add('right-drips-front', 'long drips', 'right', { face: 'front', at: [-6.8, 12.15] }),
  add('right-drips-middle', 'long drips', 'right', { face: 'front', at: [-1.5, 12.15] }),
  add('right-drips-back', 'long drips', 'right', { face: 'front', at: [4.9, 12.15] }),
  { op: 'row', id: 'ridge', on: 'left-roof', along: 'ridge', count: 7,
    part: ['lemon gumdrop', 'cherry gumdrop', 'lime gumdrop', 'plum gumdrop'] },
  add('cone-roof', 'waffle cone', 'right-roof', { at: [0, 8] }),
  add('cane-door-left', 'candy cane', 'board', { at: [-4.5, -11.5] }),
  add('cane-door-right', 'candy cane', 'board', { at: [4.5, -11.5] }),
  add('cane-garden-left', 'candy cane', 'board', { at: [-12.9, -12.3] }),
  add('cane-garden-right', 'candy cane', 'board', { at: [12.9, -12.3] }),
  add('tree-left', 'snowy tree', 'board', { at: [-17.4, -8.5] }),
  add('tree-right', 'snowy tree', 'board', { at: [17.4, -8.5] }),
  add('garden-lemon', 'lemon gumdrop', 'board', { at: [-11.2, -15.3] }),
  add('garden-plum', 'plum gumdrop', 'board', { at: [11.2, -15.3] }),
  add('baker-left', 'ginger baker', 'board', { at: [-5.5, -15.5], turn: -25 }),
  add('baker-right', 'ginger baker', 'board', { at: [5.5, -17.2], turn: 15 }),
]

// Regenerate with: nice -n 19 node scene/demo/generate-fixture.ts
const kitchen = openHouse()
const answers = kitchen.apply(orders, 1)
const refusals = answers.flatMap((answer) => answer.status === 'refused' ? [answer] : answer.refused ?? [])
assert.deepEqual(refusals.map(({ id, why, by }) => [id, why, by]), [
  ['cone-roof', 'wrong_roof', 'right-roof'],
])

const { pieces } = kitchen.state()
assert.equal(pieces.length, 40)
const shapes = new Set(pieces.map(({ part }) => part.endsWith(' gumdrop') ? 'gumdrop' : part))
assert.deepEqual(shapes, new Set([
  'plain wall', 'gable wall', 'ginger shingles', 'arched door', 'sugar window',
  'leaning chimney', 'piped shells', 'long drips', 'gumdrop', 'candy cane',
  'snowy tree', 'ginger baker',
]))
writeFileSync(new URL('./answers.json', import.meta.url), '[\n' + answers.map((answer) => '  ' + JSON.stringify(answer)).join(',\n') + '\n]\n')
console.log(`Recorded ${pieces.length} pieces, ${shapes.size} shapes, ${refusals.length} refusal.`)
