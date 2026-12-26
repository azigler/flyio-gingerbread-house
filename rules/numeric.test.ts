import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openHouse } from './index.ts'
import type { Answer, Fields, House, Order, Piece, Quat, Vec3 } from './types.ts'

function add(id: string, part: string, fields: Fields = {}): Order {
  return { op: 'add', id, part, on: 'board', ...fields }
}

function piece(house: House, order: Order): Piece {
  const [answer] = house.apply([order], 1)
  assert.equal(answer?.status, 'placed', `expected ${JSON.stringify(order)} to be placed: ${JSON.stringify(answer)}`)
  assert.equal(answer.pieces.length, 1)
  return answer.pieces[0]!
}

function run(house: House, order: Order): Answer {
  const [answer] = house.apply([order], 1)
  assert.ok(answer)
  return answer
}

function rule(number: number, name: string, check: (disabled?: number) => void): void {
  test(`rule ${number}: ${name}`, () => {
    check()
    assert.throws(() => check(number), new RegExp(`rule ${number} boundary`))
  })
}

function rotate([x, y, z, w]: Quat, [a, b, c]: Vec3): Vec3 {
  const tx = 2 * (y * c - z * b)
  const ty = 2 * (z * a - x * c)
  const tz = 2 * (x * b - y * a)
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]
}

function world(piece: Piece, point: Vec3): Vec3 {
  const [x, y, z] = rotate(piece.quat, point)
  return [x + piece.pos[0], y + piece.pos[1], z + piece.pos[2]]
}

function gap(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

rule(1, 'a cone stays close to the tower axis and fits the rim', disabledRule => {
  for (const [offset, requestedRatio] of [[0.49, 1.06], [0.51, 1.04], [0.49, 1.36]] as const) {
    const house = openHouse(undefined, { disabledRule })
    const tower = piece(house, add('tower', 'round tower', { size: [8, 22, 8] }))
    const cone = piece(house, add('cone', 'waffle cone', {
      on: tower.id, at: [offset, 0], size: [8 * requestedRatio, 10, 8 * requestedRatio],
    }))
    const across = Math.hypot(cone.pos[0] - tower.pos[0], cone.pos[2] - tower.pos[2])
    const height = cone.pos[1] - (tower.pos[1] + tower.size[1])
    const ratio = cone.size[0] / tower.size[0]
    assert.ok(across <= 0.5 && ratio >= 1.05 - 1e-9 && ratio <= 1.35 + 1e-9 && height >= -0.5 && height <= 0.2,
      `rule 1 boundary: offset ${across}, rim gap ${height}, diameter ratio ${ratio}`)
    if (requestedRatio === 1.06) {
      assert.equal(across, offset)
      assert.equal(ratio, requestedRatio)
    }
  }
  const house = openHouse(undefined, { disabledRule })
  piece(house, add('tower', 'round tower'))
  const mismatch = run(house, add('roof', 'ginger shingles', { on: 'tower' }))
  assert.ok(mismatch.status === 'refused' && mismatch.why === 'wrong_roof' && mismatch.by === 'tower')
})

rule(2, 'overlap is limited by both depth and the thinner piece', disabledRule => {
  for (const [inside, outside] of [[0.09, 0.11], [0.49, 0.51]] as const) {
    for (const depth of [inside, outside]) {
      const house = openHouse(undefined, { disabledRule })
      const thin = outside === 0.11
      const obstacle = piece(house, add('blocker', thin ? 'plain wall' : 'snowman'))
      const candidateDepth = thin ? 1.5 : 6
      const centreDistance = (obstacle.size[2] + candidateDepth) / 2 - depth
      const answer = run(house, add('piece', thin ? 'candy cane' : 'snowman', { at: [0, -centreDistance] }))
      if (depth === inside) assert.equal(answer.status, 'placed')
      else assert.ok(answer.status === 'refused' && answer.why === 'through' && answer.by === 'blocker',
        `rule 2 boundary: overlap ${depth} cm should be stopped`)
    }
  }
})

function wallPair(house: House): [Piece, Piece] {
  return [
    piece(house, add('front', 'plain wall', { at: [0, -9], size: [18, 16, 1], turn: 0 })),
    piece(house, add('back', 'plain wall', { at: [0, 9], size: [18, 16, 1], turn: 180 })),
  ]
}

rule(5, 'opposing roof edges close when the suggested gap crosses 0.4 cm', disabledRule => {
  const angle = 35 * Math.PI / 180
  for (const suggestedGap of [0.39, 0.41]) {
    const house = openHouse(undefined, { disabledRule })
    const walls = wallPair(house)
    // For two raw 35-degree panels, the lower edges are 12 cm off centre and
    // the upper icing faces sit outward by half the thickness times sin(35).
    const slopedLength = (12 + Math.sin(angle) / 2 - suggestedGap / 2) / Math.cos(angle)
    const slopes = walls.map(wall => piece(house, add(`${wall.id}-roof`, 'ginger shingles', {
      on: wall.id, at: [0, 0], turn: 55, size: [23, slopedLength, 1],
    })))
    const [front, back] = slopes as [Piece, Piece]
    const ridge = (p: Piece, side: number) => world(p, [side * p.size[0] / 2, p.size[1], p.size[2] / 2])
    for (const side of [-1, 1]) {
      const seam = gap(ridge(front, side), ridge(back, -side))
      assert.ok(seam <= 0.4 + 1e-9, `rule 5 boundary: ridge seam ${seam} cm`)
    }
    if (disabledRule === undefined) {
      for (const [i, wall] of walls.entries()) {
        const slope = slopes[i]!
        const [,, lowerZ] = world(slope, [0, 0, -slope.size[2] / 2])
        const [,, upperZ] = world(slope, [0, slope.size[1], -slope.size[2] / 2])
        const outerWallZ = wall.pos[2] + Math.sign(wall.pos[2]) * wall.size[2] / 2
        const overhang = Math.abs(lowerZ - outerWallZ)
        const section = (outerWallZ - lowerZ) / (upperZ - lowerZ)
        const [, undersideY] = world(slope, [0, section * slope.size[1], -slope.size[2] / 2])
        assert.ok(section >= 0 && section <= 1 && overhang >= 1 && overhang <= 4)
        assert.ok(Math.abs(undersideY - wall.size[1]) <= 0.4)
      }
    }
  }
})

rule(8, 'the farthest corner is inside the board margin', disabledRule => {
  const edge = Math.sqrt(28.5 ** 2 - 1) - 1
  const inside = openHouse(undefined, { disabledRule })
  const fit = piece(inside, add('near', 'lemon gumdrop', { at: [edge - 0.01, 0] }))
  assert.ok(Math.hypot(fit.pos[0] + 1, 1) < 28.5)
  const outside = openHouse(undefined, { disabledRule })
  const miss = run(outside, add('far', 'lemon gumdrop', { at: [edge + 0.01, 0] }))
  assert.ok(miss.status === 'refused' && miss.why === 'off_board' && miss.by === 'board',
    'rule 8 boundary: the footprint corner needs the full 1.5 cm margin')
})

rule(9, 'wall ends close when the suggested gap crosses 0.5 cm', disabledRule => {
  for (const suggestedGap of [0.49, 0.51]) {
    const house = openHouse(undefined, { disabledRule })
    const front = piece(house, add('front', 'plain wall', { at: [0, -9] }))
    const side = piece(house, add('right', 'plain wall', { at: [9, suggestedGap], turn: 270 }))
    for (const level of [0, 1]) {
      const frontEnd = world(front, [front.size[0] / 2, level * front.size[1], 0])
      const sideEnd = world(side, [-side.size[0] / 2, level * side.size[1], 0])
      const seam = gap(frontEnd, sideEnd)
      assert.ok(seam <= 0.5 + 1e-9, `rule 9 boundary: wall corner gap ${seam} cm`)
    }
  }
})

rule(10, 'a closed house keeps exterior parts out and accepts its hearth', disabledRule => {
  const house = openHouse(undefined, { disabledRule })
  for (const [id, at, turn] of [
    ['front', [0, -9], 0], ['back', [0, 9], 180], ['right', [9, 0], 270], ['left', [-9, 0], 90],
  ] as const) {
    piece(house, add(id, 'plain wall', { at: [...at], turn, size: [18, 16, 0.01] }))
  }
  piece(house, add('left-roof', 'ginger shingles', { on: 'left' }))
  piece(house, add('right-roof', 'ginger shingles', { on: 'right' }))
  // The half-centimetre pearl clears the wall even on its inside. A rule 2
  // collision therefore cannot hide a missing rule 10 volume check.
  piece(house, add('outside', 'sugar pearls', { at: [0, -9.31], size: 0.6 }))
  const inside = run(house, add('inside', 'sugar pearls', { at: [0, -8.69], size: 0.6 }))
  assert.ok(inside.status === 'refused' && inside.why === 'through' && inside.by?.endsWith('-roof'),
    'rule 10 boundary: the interior side of the front wall is reserved for interior light')
  piece(house, add('hearth', 'hearth glow', { at: [0, -8.69] }))
})
