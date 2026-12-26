import assert from 'node:assert/strict'
import { test } from 'node:test'
import { house } from '../agent/santa.ts'
import { paintHouse, turned } from '../web/paint.ts'
import { openHouse } from './index.ts'
import type { House, Order, Piece, Vec3 } from './types.ts'

function place(h: House, order: Order, wish = 1) {
  const [answer] = h.apply([order], wish)
  assert.ok(answer?.status === 'placed', JSON.stringify(answer))
  return answer
}

function castle(x = 0) {
  const h = openHouse()
  place(h, { op: 'add', id: 'tower', part: 'round tower', on: 'board', at: [x, 0], size: [10, 22, 10] })
  place(h, { op: 'add', id: 'cone', part: 'waffle cone', on: 'tower', size: [12, 10, 12] })
  return h
}

const row = { op: 'row', id: 'row', on: 'cone', part: 'cherry gumdrop', count: 3 } as const
const near = (a: number, b: number, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`)

function contact(p: Piece, parent: Piece, hanging = false) {
  const back = turned([0, hanging ? p.size[1] : 0, -p.size[2] / 2], p.quat)
  const [x, y, z] = ([0, 1, 2] as const).map(i => p.pos[i] + back[i] - parent.pos[i]) as Vec3
  const slope = parent.id === 'cone' ? parent.size[0] / (2 * parent.size[1]) : 0
  const radius = Math.hypot(x, z)
  assert.ok(y >= -1e-6 && y <= parent.size[1] + 1e-6)
  const up = y / parent.size[1]
  const waist = parent.id === 'tower' && up > 0.06 && up < 0.92 ? 0.86 : 1
  near(radius, waist * parent.size[0] / 2 - slope * y, 0.3)
  const [nx, ny, nz] = turned([0, 0, 1], p.quat)
  near(nx * z - nz * x, 0)
  assert.ok(nx * x + nz * z > 0)
  near(ny, slope / Math.hypot(1, slope))
  return { y, angle: Math.atan2(x, z) }
}

function ring(h: House, count: number, hanging = false) {
  const pieces = h.state().pieces
  const members = pieces.filter(p => p.row === 'row')
  assert.equal(members.length, count)
  const parent = pieces.find(p => p.id === members[0]?.on)
  assert.ok(parent)
  const points = members.map(p => contact(p, parent, hanging))
  const angles = points.map(p => p.angle).sort((a, b) => a - b)
  const [first] = points
  assert.ok(first && angles[0] !== undefined)
  let previous = Math.max(...angles) - 2 * Math.PI
  for (const angle of angles) {
    near(angle - previous, 2 * Math.PI / count)
    previous = angle
  }
  for (const point of points) near(point.y, first.y)
  return first.y
}

test('a cone top add, short top row and implicit ridge each place just the tip sweet', () => {
  for (const order of [
    { op: 'add', id: 'sweet', on: 'cone', part: row.part, face: 'top', at: [3, 0] },
    { ...row, along: 'ridge' },
    { ...row, along: [[-3, 0], [3, 0]] },
    { ...row, face: 'top', along: [[-3, 0], [3, 0]] },
  ] satisfies Order[]) {
    const answer = place(castle(), order)
    assert.equal(answer.refused, undefined)
    assert.deepEqual(answer.pieces.map(p => p.pos), [[0, 32, 0]])
    assert.equal(answer.pieces[0]?.face, 'top')
  }
})

test('cone drips hang from the rim all the way around, including past the tower box corners', () => {
  const h = castle()
  const answer = place(h, { ...row, along: 'eave', part: 'long drips', count: 12 })
  assert.equal(answer.refused, undefined)
  near(ring(h, 12, true), 0)
})

test('a short icing arc and four side adds follow the local wall and the cone slope', () => {
  const h = castle()
  const [tower, cone] = h.state().pieces
  assert.ok(tower && cone)
  const arc = place(h, { ...row, on: 'tower', face: 'front', part: 'red icing', along: [[-3.5, 4], [3.5, 4]], count: 2 })
  assert.equal(arc.pieces.length, 2)
  for (const [i, p] of arc.pieces.entries()) near(contact(p, tower).angle, (i ? 3.5 : -3.5) / 4.3)
  for (const [i, face] of (['front', 'right', 'back', 'left'] as const).entries()) {
    const [sweet] = place(h, { op: 'add', id: face, on: 'cone', part: row.part, face, at: [1, 5] }).pieces
    assert.ok(sweet)
    const { angle, y } = contact(sweet, cone)
    near(y, 5)
    near(Math.cos(angle - i * Math.PI / 2), Math.cos(1 / 3))
  }
})

test('named rings, full spans and gaps close evenly on the actual circumference', () => {
  for (const on of ['tower', 'cone']) {
    for (const along of ['ridge', 'arch', 'top', 'edge', 'upper edge', 'lower edge', 'eave'] as const) {
      const h = castle()
      place(h, { ...row, on, face: 'front', along, part: 'sugar pearls', count: 6 })
      const y = ring(h, 6)
      if (along === 'eave' || along === 'lower edge') near(y, 0)
      else assert.ok(y >= (on === 'cone' ? 7 : 20))
    }
    const h = castle()
    const half = on === 'tower' ? 4.5 : 6
    place(h, { op: 'row', id: 'row', part: 'sugar pearls', on, along: [[-half, 5], [half, 5]], gap: 3 })
    near(ring(h, Math.floor(Math.PI * (on === 'tower' ? 8.6 : 6) / 3)), 5)
  }
})

test('a close gap fits whole sweets at the narrow end of the cone row', () => {
  const h = castle()
  const answer = place(h, { op: 'row', id: 'row', part: row.part, on: 'cone', along: 'eave', gap: 2 })
  // At the upper back edge the radius is 6 minus the inward tilt of a 2 cm sweet.
  const radius = 6 - 2 * 6 / Math.hypot(6, 10)
  near(ring(h, Math.floor(Math.PI / Math.atan(1 / radius))), 0)
  assert.equal(answer.refused, undefined)
})

test('a wall half a centimetre away, a sweet and the board edge cut out only the blocked members', () => {
  for (const obstacle of ['wall', 'sweet', 'board']) {
    const h = castle(obstacle === 'board' ? 22.5 : 0)
    if (obstacle === 'wall') place(h, { op: 'add', id: 'wall', on: 'board', part: 'plain wall', at: [0, -6] })
    if (obstacle === 'sweet') place(h, { op: 'add', id: 'sweet', on: 'tower', part: row.part, face: 'front', at: [0, 4] })
    const answer = place(h, { ...row, on: 'tower', face: 'front', along: [[-5, 4], [5, 4]], count: 8 })
    assert.ok(answer.pieces.length >= 5 && answer.pieces.length < 8)
    assert.ok(answer.refused)
    assert.equal(answer.pieces.length + answer.refused.length, 8)
    assert.ok(answer.refused.every(r => r.by === obstacle))
    const [tower] = h.state().pieces
    assert.ok(tower)
    for (const p of answer.pieces) {
      contact(p, tower)
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        const [dx, , dz] = turned([x, 0, z], p.quat)
        if (obstacle === 'wall') assert.ok(p.pos[2] + dz <= 5.500001)
        assert.ok(Math.hypot(p.pos[0] + dx, p.pos[2] + dz) <= 28.500001)
      }
    }
  }
})

test('a ring follows a move and resize, removal and undo after remix', () => {
  const h = castle()
  place(h, { ...row, along: 'eave', count: 8 }, 2)
  const before = h.state()
  const remix = openHouse(before)
  place(remix, { op: 'change', id: 'tower', at: [7, 2], size: [12, 20, 12] }, 3)
  near(ring(remix, 8), 0)
  assert.deepEqual(remix.state().pieces[1]?.pos, [7, 20, -2])
  place(remix, { op: 'remove', id: 'tower' }, 4)
  assert.equal(remix.state().pieces.length, 0)
  remix.undo()
  near(ring(remix, 8), 0)
  remix.undo()
  assert.deepEqual(remix.state(), before)
})

test('an old floating row survives reload and a new ring in the same wish', () => {
  const before = castle().state()
  const old = structuredClone(before)
  old.wishes.push({ wish: 2, orders: [{ ...row, along: 'ridge' }] })
  for (const [i, x] of [-5, 0, 5].entries()) old.pieces.push({
    id: `row.${i + 1}`, part: row.part, on: 'cone', row: 'row', face: 'front', side: 'front',
    pos: [x, 32, 7], size: [2, 2, 2], quat: [0, 0, 0, 1],
  })
  const h = openHouse(old)
  assert.deepEqual(h.state().pieces, old.pieces)
  assert.equal(place(h, { ...row, id: 'new', along: 'eave', count: 8 }, 2).pieces.length, 8)
  const again = openHouse(h.state())
  assert.deepEqual(again.state(), h.state())
  again.undo()
  assert.deepEqual(again.state().pieces, before.pieces)
})

test('Santa gives the first sweet in face coordinates and the village hides the far side', () => {
  const h = castle()
  place(h, { ...row, face: 'right', along: [[-2, 4], [2, 4]], count: 2 })
  const line = JSON.parse(house(h.state()).split('\n').at(-1) ?? '')
  assert.deepEqual([line.face, line.at, line.row_of], ['right', [-2, 4], 2])
  const village = castle()
  place(village, { ...row, on: 'tower', along: [[-5, 4], [5, 4]], count: 8 })
  const draws: string[] = []
  const pen = new Proxy({}, { get: (_, key) => (..._args: unknown[]) => {
    if (key === 'createRadialGradient' || key === 'createLinearGradient') {
      draws.push(key === 'createLinearGradient' ? 'body' : 'ball')
      return { addColorStop() {} }
    }
  } })
  paintHouse({ getContext: () => pen, getBoundingClientRect: () => ({ width: 300, height: 400 }) } as unknown as HTMLCanvasElement,
    village.state().pieces)
  assert.equal(draws.slice(draws.indexOf('body')).filter(draw => draw === 'ball').length, 4)
})

test('straight icing closes to a band around a tower, whatever count was asked', () => {
  for (const part of ['red icing', 'piped shells']) {
    const h = castle()
    const { pieces, refused } = place(h, { op: 'row', id: 'row', on: 'tower', face: 'front', part, along: [[-4, 8], [4, 8]], count: 3 })
    assert.equal(refused, undefined)
    assert.ok(pieces.length >= 7)
    near(ring(h, pieces.length), 8)
    const width = pieces[0]?.size[0] ?? 0
    near(width, 2 * 4.3 * Math.tan(Math.PI / pieces.length), 0.05)
  }
})
