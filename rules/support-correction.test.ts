import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CORRECTIONS } from './geometry.ts'
import { openHouse } from './index.ts'
import type { Answer, House, Piece, Vec3 } from './types.ts'

const fixture = JSON.parse(readFileSync(new URL('./example-house.json', import.meta.url), 'utf8'))

function cottage(disabledRule?: number): House {
  const house = openHouse(undefined, disabledRule === undefined ? undefined : { disabledRule })
  const answers = house.apply(fixture.orders.slice(0, 6), 1)
  assert.ok(answers.every(answer => answer.status === 'placed'))
  return house
}

function placed(answer: Answer | undefined): Piece[] {
  assert.ok(answer?.status === 'placed', JSON.stringify(answer))
  assert.equal(answer.refused, undefined, JSON.stringify(answer.refused))
  return answer.pieces
}

function rotate(piece: Piece, [x, y, z]: Vec3): Vec3 {
  const [a, b, c, d] = piece.quat
  const tx = 2 * (b * z - c * y)
  const ty = 2 * (c * x - a * z)
  const tz = 2 * (a * y - b * x)
  return [x + d * tx + b * tz - c * ty, y + d * ty + c * tx - a * tz, z + d * tz + a * ty - b * tx]
}

function surfaceAt(roof: Piece, x: number, z: number): number {
  const [a, b, c] = rotate(roof, [0, 0, 1])
  return roof.pos[1] + (roof.size[2] / 2 - a * (x - roof.pos[0]) - c * (z - roof.pos[2])) / b
}

test('an upright chimney seats on either roof half and across the ridge', () => {
  for (const [on, ridge] of [['left-roof', false], ['right-roof', false], ['right-roof', true]] as const) {
    const house = cottage()
    const roof = house.state().pieces.find(piece => piece.id === on)!
    const slope = ridge ? roof.size[1] : 8
    const chimney = { op: 'add', id: 'chimney', part: 'leaning chimney', on, at: [3, slope], turn: 15 }
    const before = JSON.stringify(house.state())
    const [piece] = placed(house.apply([chimney], 2)[0])
    assert.ok(piece)
    assert.ok(rotate(piece, [0, 1, 0])[1] > 0.999)
    assert.ok(surfaceAt(roof, piece.pos[0], piece.pos[2]) > piece.pos[1])
    assert.ok(surfaceAt(roof, piece.pos[0], piece.pos[2]) < piece.pos[1] + piece.size[1])
    house.undo()
    assert.equal(JSON.stringify(house.state()), before)
    assert.equal(cottage(CORRECTIONS.rule).apply([chimney], 2)[0]?.status, 'refused')
  }
})

test('an upright mouse touches the slab on a steep roof', () => {
  const house = cottage()
  const on = 'left-roof'
  const roof = house.state().pieces.find(piece => piece.id === on)!
  const mouse = { op: 'add', id: 'roof-mouse', part: 'mouse, red scarf', on, at: [-6, 8], turn: 0 }
  const [piece] = placed(house.apply([mouse], 2)[0])
  assert.ok(piece)
  assert.ok(rotate(piece, [0, 1, 0])[1] > 0.999)
  const feet = [-1, 1].map(x => surfaceAt(roof, piece.pos[0] + x * piece.size[2] / 2, piece.pos[2]))
  assert.ok(Math.abs(Math.min(...feet) - piece.pos[1]) < 1e-6)
  assert.equal(cottage(CORRECTIONS.rule).apply([mouse], 2)[0]?.status, 'refused')
})

test('fairy lights and icicles follow the face of a gable', () => {
  const house = cottage()
  const lights = {
    op: 'row', id: 'shop-lights', part: 'fairy lights', on: 'front', along: [[-9, 13], [9, 13]], count: 5,
  }
  const pieces = placed(house.apply([lights], 2)[0])
  assert.equal(pieces.length, 5)
  assert.ok(pieces.every(piece => piece.face === 'front' && piece.pos[1] === 13))
  assert.equal(cottage(CORRECTIONS.rule).apply([lights], 2)[0]?.status, 'refused')
  const dripHouse = cottage()
  const drips = {
    op: 'row', id: 'icicles', part: 'long drips', on: 'front', face: 'front', along: [[-10, 15], [-2, 23]], count: 3,
  }
  const dripsPlaced = placed(dripHouse.apply([drips], 2)[0])
  assert.equal(dripsPlaced.length, 3)
  assert.ok(dripsPlaced.every(piece => piece.face === 'front'))
  assert.ok(dripsPlaced.every((piece, i) => i === 0 || piece.pos[1] > dripsPlaced[i - 1]!.pos[1]))
})

test('a second ridge row moves together down its own slab', () => {
  const house = cottage()
  const first = placed(house.apply([
    { op: 'row', id: 'first', part: 'cherry gumdrop', on: 'left-roof', along: 'ridge', count: 8 },
  ], 2)[0])
  const second = placed(house.apply([
    { op: 'row', id: 'second', part: 'lemon gumdrop', on: 'right-roof', along: 'ridge', count: 8 },
  ], 3)[0])
  assert.equal(second.length, 8)
  assert.ok(second.every(piece => piece.pos[0] > 0 && piece.pos[1] < first[0]!.pos[1]))
  assert.ok(second.every(piece => Math.abs(piece.pos[1] - second[0]!.pos[1]) < 1e-6))
})

test('a roof row with obstructed endpoints moves in with even spacing', () => {
  const order = {
    op: 'row', id: 'gumdrops', part: 'cherry gumdrop', on: 'right-roof',
    along: [[-9, 7], [9, 7]], count: 7,
  }
  const legacy = cottage(CORRECTIONS.rule).apply([order], 2)[0]
  assert.ok(legacy?.status === 'placed' && legacy.refused?.length === 2, JSON.stringify(legacy))
  const pieces = placed(cottage().apply([order], 2)[0])
  assert.equal(pieces.length, 7)
  assert.deepEqual(pieces[3], legacy.pieces[2])
  const from = pieces[0]!.pos[2]
  const to = pieces[6]!.pos[2]
  assert.ok(Math.abs(from) < 9 && Math.abs(to) < 9)
  assert.ok(pieces.every((piece, i) => Math.abs(piece.pos[2] - (from + (to - from) * i / 6)) < 1e-6))
})

test('a partial legacy row survives loading, a corrected edit, and undo', () => {
  const old = cottage(CORRECTIONS.rule)
  const row = {
    op: 'row', id: 'gumdrops', part: 'cherry gumdrop', on: 'right-roof',
    along: [[-9, 7], [9, 7]], count: 7,
  }
  const partial = old.apply([row], 2)[0]
  assert.ok(partial?.status === 'placed' && partial.refused?.length === 2)
  const legacy = old.state()
  const house = openHouse(legacy)
  assert.deepEqual(house.state().pieces, legacy.pieces)
  const before = JSON.stringify(house.state())
  const correction = { op: 'add', id: 'small', part: 'lime gumdrop', on: 'board', at: [14, -21], size: 0.4 }
  assert.deepEqual(placed(house.apply([correction], 3)[0])[0]?.size, [1.2, 1.2, 1.2])
  const loaded = openHouse(house.state())
  assert.deepEqual(loaded.state(), house.state())
  loaded.undo()
  assert.equal(JSON.stringify(loaded.state()), before)

  // A correction can continue the same wish after restoring the house.
  const sameWish = openHouse(legacy)
  placed(sameWish.apply([correction], 2)[0])
  assert.equal(sameWish.state().wishes.at(-1)?.legacyOrders, 1)
  const reopened = openHouse(sameWish.state())
  assert.deepEqual(reopened.state(), sameWish.state())
  reopened.undo()
  assert.deepEqual(reopened.state().pieces, cottage().state().pieces)
})

test('two cottages keep separate walls and four supported roofs', () => {
  const house = openHouse()
  for (const [name, x, sidePart] of [['almond', -10, 'plain wall'], ['chocolate', 10, 'pretzel logs']] as const) {
    const walls = [
      { id: `${name}-front`, part: 'gable wall', at: [x, -6], turn: 0, size: [14, 16, 1] },
      { id: `${name}-back`, part: 'gable wall', at: [x, 6], turn: 180, size: [14, 16, 1] },
      { id: `${name}-left`, part: sidePart, at: [x - 7, 0], turn: 90, size: [12, 9, 1] },
      { id: `${name}-right`, part: sidePart, at: [x + 7, 0], turn: 270, size: [12, 9, 1] },
    ]
    const answers = house.apply(walls.map(wall => ({ ...wall, op: 'add', on: 'board' })), 1)
    const pieces = answers.flatMap(placed)
    assert.deepEqual(pieces.map(piece => piece.pos[0]), [x, x, x - 7, x + 7])
    assert.deepEqual(pieces.map(piece => piece.side), ['front', 'back', 'left', 'right'])
  }
  for (const [name, part] of [['almond', 'almond slices'], ['chocolate', 'chocolate squares']]) {
    for (const [side, turn] of [['left', 90], ['right', 270]]) {
      const on = `${name}-${side}`
      const [roof] = placed(house.apply([
        { op: 'add', id: `${on}-roof`, part, on, face: 'top', at: [0, 9], turn, size: [14, 10.9, 1] },
      ], 1)[0])
      assert.equal(roof?.on, on)
    }
  }
})
