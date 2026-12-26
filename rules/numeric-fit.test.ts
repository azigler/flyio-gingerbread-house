import assert from 'node:assert/strict'
import { test } from 'node:test'
import { flatContact, place, validOrientation } from './geometry.ts'
import type { Placement } from './geometry.ts'
import { openHouse } from './index.ts'
import type { Piece, Quat, Why } from './types.ts'

const wall: Piece = {
  id: 'wall', part: 'plain wall', on: 'board', face: 'top',
  pos: [0, 0, 0], quat: [0, 0, 0, 1], size: [18, 16, 1], side: 'front',
}
const wallMap = new Map([[wall.id, wall]])

function validate(order: Placement, pieces: ReadonlyMap<string, Piece>, disabledRule?: number): 'placed' | Why {
  const answer = place(order, pieces, disabledRule)
  return 'why' in answer ? answer.why : 'placed'
}

function slope(angle: number): ReadonlyMap<string, Piece> {
  const half = (90 - angle) * Math.PI / 360
  const quat: Quat = [-Math.sin(half), 0, 0, Math.cos(half)]
  return new Map([['slope', {
    id: 'slope', part: 'ginger shingles', on: 'wall', face: 'top',
    pos: [0, 10, 0], quat, size: [18, 20, 2], side: 'front',
  }]])
}

test('rule 3: a face anchor may cross its edge by 0.5 cm', () => {
  const trim: Placement = { id: 'trim', part: 'piped shells', on: 'wall', face: 'front', at: [9.49, 8] }
  const outside: Placement = { ...trim, at: [9.51, 8] }
  assert.equal(validate(trim, wallMap), 'placed')
  assert.equal(validate(outside, wallMap), 'floating')
  assert.equal(validate(outside, wallMap, 3), 'placed', 'disabling the rule admits the outside anchor')
})

test('rule 3 on change: an anchor moves at most 2 cm or goes', () => {
  const house = openHouse()
  const setup = house.apply([
    { op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [18, 16, 1] },
    { op: 'add', id: 'near', part: 'piped shells', on: 'wall', face: 'front', at: [-7.1, 8] },
    { op: 'add', id: 'far', part: 'piped shells', on: 'wall', face: 'front', at: [8.9, 8] },
  ], 1)
  assert.ok(setup.every((answer) => answer.status === 'placed'))
  const before = house.state().pieces.find((piece) => piece.id === 'near')!
  const answer = house.apply([{ op: 'change', id: 'wall', size: [12, 16, 1] }], 2)[0]
  assert.ok(answer?.status === 'placed', JSON.stringify(answer))
  assert.deepEqual(answer.gone, ['far'])
  assert.deepEqual(answer.moved.map((piece) => piece.id), ['near'])
  const after = answer.moved[0]!
  const movement = Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1], after.pos[2] - before.pos[2])
  assert.ok(movement > 0 && movement <= 2)
})

test('rule 4: flat contact tolerates 0.3 cm of sink and 0.2 cm of air gap', () => {
  assert.equal(flatContact(-0.29), true)
  assert.equal(flatContact(0.19), true)
  assert.equal(flatContact(-0.31), false)
  assert.equal(flatContact(0.21), false)
  assert.equal(flatContact(-0.31, 4), true, 'disabling the rule admits a buried foot')
  assert.equal(flatContact(0.21, 4), true, 'disabling the rule admits a floating foot')
})

test('rule 6: door sill, frame inset, and the distance from adjacent windows', () => {
  const door: Placement = { id: 'door', part: 'arched door', on: 'wall', face: 'front', at: [0, 0.49] }
  const raised: Placement = { ...door, at: [0, 0.51] }
  assert.equal(validate(door, wallMap), 'placed')
  assert.equal(validate(raised, wallMap), 'floating')
  assert.equal(validate(raised, wallMap, 6), 'placed', 'disabling the rule admits the raised sill')

  const window: Placement = { id: 'window', part: 'sugar window', on: 'wall', face: 'front', at: [-5.49, 5] }
  const overhang: Placement = { ...window, at: [-5.51, 5] }
  assert.equal(validate(window, wallMap), 'placed')
  assert.equal(validate(overhang, wallMap), 'floating')

  const existing = place(window, wallMap)
  assert.ok('id' in existing)
  const neighbors = new Map([...wallMap, ['window', existing]])
  const adjacent: Placement = { ...window, id: 'neighbor', at: [0.02, 5] }
  assert.equal(validate(adjacent, neighbors), 'placed')
  assert.equal(validate({ ...adjacent, at: [0, 5] }, neighbors), 'through')
})

test('rule 7: a mouse away from the ridge can stand upright up to 35 degrees', () => {
  const mouse: Placement = { id: 'mouse', part: 'mouse, red scarf', on: 'slope', face: 'top', at: [0, 6] }
  assert.equal(validate(mouse, slope(34.99)), 'placed')
  assert.equal(validate(mouse, slope(35.01)), 'floating')
  assert.equal(validate(mouse, slope(35.01), 7), 'placed', 'disabling the rule admits the steep perch')
})

test('rule 7: a chimney base seats to the downhill edge and clears the ceiling', () => {
  // At a 30° slope, a 2.8 cm base projects 1.4 cm onto the normal.
  // Adding the 0.3 cm seat leaves 0.3 cm below a 2 cm roof surface.
  const chimney: Placement = {
    id: 'chimney', part: 'leaning chimney', on: 'slope', face: 'top', at: [0, 6], size: [2, 6, 2.79],
  }
  const through: Placement = { ...chimney, size: [2, 6, 2.81] }
  const roof = slope(30)
  assert.equal(validate(chimney, roof), 'placed')
  assert.equal(validate(through, roof), 'through')
  assert.equal(validate(through, roof, 7), 'placed', 'disabling the rule admits penetration')
})

test('rule 11: sweets scale from 0.6 to 1.8 of pantry size', () => {
  const order: Placement = { id: 'sweet', part: 'lemon gumdrop', on: 'board' }
  const board = new Map<string, Piece>()
  for (const size of [0.601, 1.799]) assert.equal(validate({ ...order, size }, board), 'placed')
  for (const size of [0.599, 1.801]) {
    assert.equal(validate({ ...order, size }, board), 'too_big')
    assert.equal(validate({ ...order, size }, board, 11), 'placed', 'disabling the rule admits the wrong scale')
  }
})

test('rule 12: gravity and outward-facing fixtures keep their orientation', () => {
  const dot = (degrees: number) => Math.cos(degrees * Math.PI / 180)
  assert.equal(validOrientation(dot(9.99), 1, 'upright'), true)
  assert.equal(validOrientation(dot(10.01), 1, 'upright'), false)
  assert.equal(validOrientation(dot(14.99), 1, 'chimney'), true)
  assert.equal(validOrientation(dot(15.01), 1, 'chimney'), false)
  assert.equal(validOrientation(1, 0.9851, 'mount'), true)
  assert.equal(validOrientation(1, 0.9849, 'mount'), false)
  assert.equal(validOrientation(dot(10.01), 1, 'upright', 12), true, 'disabling the rule admits a tilted figure')
  assert.equal(validOrientation(1, 0.9849, 'mount', 12), true, 'disabling the rule admits the wrong facing')
})

test('rule 12 on place: a window on the wall refuses at just over ten degrees', () => {
  const window: Placement = { id: 'window', part: 'sugar window', on: 'wall', face: 'front', at: [0, 5], turn: 9.99 }
  const tilted: Placement = { ...window, turn: 10.01 }
  assert.equal(validate(window, wallMap), 'placed')
  assert.equal(validate(tilted, wallMap), 'floating')
  assert.equal(validate(tilted, wallMap, 12), 'placed')
})
