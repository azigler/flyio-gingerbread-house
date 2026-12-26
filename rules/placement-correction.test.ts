import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openHouse } from './index.ts'
import { CORRECTIONS } from './geometry.ts'
import type { House, Order } from './types.ts'

function add(house: House, order: Order, wish = 1) {
  const [answer] = house.apply([order], wish)
  assert.ok(answer?.status === 'placed', JSON.stringify(answer))
  assert.equal(answer.pieces.length, 1)
  return answer.pieces[0]!
}

test('gumdrop, snow and yard fixtures correct each size axis independently', () => {
  const house = openHouse()
  const orders = [
    { op: 'add', id: 'gumdrop', part: 'lemon gumdrop', on: 'board', size: [0.5, 2, 5] },
    { op: 'add', id: 'snow', part: 'deep snow', on: 'board', at: [10, 18], size: [6, 1, 6] },
    { op: 'add', id: 'chimney', part: 'leaning chimney', on: 'board', at: [-15, 0], size: [5, 23, 5] },
    { op: 'add', id: 'hearth', part: 'hearth glow', on: 'board', at: [10, 5], size: [5, 4, 3] },
    { op: 'add', id: 'lamp', part: 'lamp post', on: 'board', at: [-5, -16], size: [3, 11, 3] },
    { op: 'add', id: 'step', part: 'peppermint', on: 'board', at: [0, -10], size: [5, 1, 3] },
  ] satisfies Order[]
  assert.deepEqual(orders.map(order => add(house, order).size), [
    [1.2, 2, 3.6], [12, 1, 12], [5, 16, 5], [3.6, 3.6, 3], [2.7, 11, 2.7], [4.5, 1, 3],
  ])
  const [mutant] = openHouse(undefined, { disabledRule: CORRECTIONS.rule }).apply(orders.slice(0, 1), 1)
  assert.equal(mutant?.status === 'refused' && mutant.why, 'too_big')
})

test('openings fit on their wall and keep the closest free space', () => {
  const house = openHouse()
  add(house, { op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [22, 12, 1] })
  const door = add(house, {
    op: 'add', id: 'door', part: 'arched door', on: 'wall', at: [0, 1], turn: 6, size: [5, 12, 1],
  })
  assert.deepEqual(door.pos, [0, 0, 0.5])
  assert.deepEqual(door.quat, [0, 0, 0, 1])
  assert.equal(door.size[1], 12 * 0.85)
  const window = add(house, { op: 'add', id: 'window', part: 'sugar window', on: 'wall', at: [1, 5] })
  assert.deepEqual(window.pos, [6, 5, 0.5])
  assert.equal(window.face, 'front')
})

test('snow and trees are moved inside the circular board and undo is exact', () => {
  const house = openHouse()
  const before = house.state()
  const snow = add(house, { op: 'add', id: 'snow', part: 'deep snow', on: 'board', at: [21, 21], size: [36, 1, 36] })
  const tree = add(house, { op: 'add', id: 'tree', part: 'pine tree', on: 'board', at: [28, 0] })
  for (const piece of [snow, tree]) {
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      assert.ok(Math.hypot(piece.pos[0] + dx * piece.size[0] / 2,
        piece.pos[2] + dz * piece.size[2] / 2) <= 28.5 + 1e-7)
    }
  }
  assert.deepEqual(snow.size, [36, 1, 36])
  house.undo()
  assert.deepEqual(house.state(), before)
})

test('a board wall uses the named side and keeps its outside face when thickened', () => {
  for (const face of ['front', 'back', 'left', 'right'] as const) {
    const house = openHouse()
    const wall = add(house, { op: 'add', id: 'wall', part: 'plain wall', on: 'board', face })
    assert.equal(wall.side, face)
    assert.ok(Math.hypot(wall.pos[0], wall.pos[2]) > 20)
  }
  const request = { op: 'add', id: 'wall', part: 'plain wall', on: 'board', at: [0, -10] } satisfies Order
  const thin = add(openHouse(), request)
  const thick = add(openHouse(), { ...request, size: [18, 16, 7] })
  assert.equal(thick.size[2], 7)
  assert.equal(thick.pos[2] + thick.size[2] / 2, thin.pos[2] + thin.size[2] / 2)
})

test('wide thin almond stripes lie flush across a chocolate roof', () => {
  const house = openHouse()
  add(house, { op: 'add', id: 'wall', part: 'plain wall', on: 'board', at: [0, -9], size: [24, 16, 1] })
  const roof = add(house, { op: 'add', id: 'roof', part: 'chocolate squares', on: 'wall' })
  const stripe = add(house, {
    op: 'add', id: 'stripe', part: 'almond slices', on: 'roof', face: 'top', at: [0, 4], size: [20, 2, 1],
  })
  assert.deepEqual(stripe.quat, roof.quat)
  assert.deepEqual(stripe.size, [20, 2, 1])
  assert.equal(stripe.on, roof.id)
})
