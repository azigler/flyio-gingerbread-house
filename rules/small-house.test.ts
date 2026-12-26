import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openHouse } from './index.ts'
import type { House, Order } from './types.ts'

function placed(house: House, order: Order) {
  const [answer] = house.apply([order], 1)
  assert.ok(answer?.status === 'placed', JSON.stringify(answer))
  assert.equal(answer.refused, undefined)
  return answer.pieces
}

test('a round window shrinks in place before it is moved away from its neighbor', () => {
  const house = openHouse()
  placed(house, { op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [14, 8, 1] })
  placed(house, { op: 'add', id: 'left', part: 'round window', on: 'wall', at: [-2.75, 1.5] })
  const [right] = placed(house, { op: 'add', id: 'right', part: 'round window', on: 'wall', at: [2.25, 1.5] })
  assert.deepEqual(right!.pos, [2.25, 1.5, 0.5])
  assert.equal(right!.size[0], right!.size[1])
  assert.ok(right!.size[0] >= 2.5 && right!.size[0] <= 3.5)
})

test('a wall shorter than the minimum door fit cannot take a door', () => {
  const house = openHouse()
  placed(house, { op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [14, 4, 1] })
  const [door] = house.apply([{ op: 'add', id: 'door', part: 'arched door', on: 'wall' }], 1)
  assert.equal(door?.status, 'refused')
})

test('a stepped crown supports a line of sweets on its upper surface', () => {
  const house = openHouse()
  placed(house, { op: 'add', id: 'wall', part: 'stepped front', on: 'board', size: [24, 22, 1] })
  const sweets = placed(house, {
    op: 'row', id: 'sweets', part: ['cherry gumdrop', 'peppermint'], on: 'wall', face: 'front',
    along: [[-3, 20], [3, 20]], count: 3,
  })
  assert.equal(sweets.length, 3)
  assert.ok(sweets.every(piece => piece.pos[1] === 22 && piece.pos[2] === 0.5))
})

test('fairy lights requested on the face of a low path can sit on its top', () => {
  const house = openHouse()
  const [path] = placed(house, { op: 'add', id: 'path', part: 'deep snow', on: 'board', size: [16, 1, 12] })
  const lights = placed(house, {
    op: 'row', id: 'lights', part: 'fairy lights', on: 'path', face: 'front',
    along: [[-5, 3], [5, 3]], count: 3,
  })
  assert.equal(lights.length, 3)
  assert.ok(lights.every(piece => piece.face === 'top' && piece.pos[1] === path!.size[1]))
})
