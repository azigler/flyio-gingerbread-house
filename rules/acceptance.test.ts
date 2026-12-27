import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openHouse } from './index.ts'
import type { Answer, Fields, House, Order, Piece, Quat, Vec3, Why } from './types.ts'

function add(id: string, part: string, on = 'board', fields: Fields = {}): Order {
  return { op: 'add', id, part, on, ...fields }
}

function change(id: string, fields: Fields): Order {
  return { op: 'change', id, ...fields }
}

const walls = [
  add('front', 'gable wall', 'board', { at: [0, -9], turn: 0, size: [24, 28, 1] }),
  add('back', 'gable wall', 'board', { at: [0, 9], turn: 180, size: [24, 28, 1] }),
  add('left', 'plain wall', 'board', { at: [-12, 0], turn: 90, size: [18, 16, 1] }),
  add('right', 'plain wall', 'board', { at: [12, 0], turn: 270, size: [18, 16, 1] }),
]
const roofs = [
  add('left-roof', 'ginger shingles', 'left', { at: [0, 16], turn: 90, size: [20, 18, 2] }),
  add('right-roof', 'ginger shingles', 'right', { at: [0, 16], turn: 270, size: [20, 18, 2] }),
]
const door = add('door', 'arched door', 'front', { face: 'front', at: [0, 0], size: [5, 9, 1] })
const leftWindow = add('left-window', 'sugar window', 'front', { face: 'front', at: [-7, 6], size: [4, 5, 1] })
const rightWindow = add('right-window', 'sugar window', 'front', { face: 'front', at: [7, 6], size: [4, 5, 1] })
const snowman = add('snowman', 'snowman', 'board', { at: [6, -20] })
const lamp = add('lamp', 'lamp post', 'board', { at: [-8, -17] })
const trim = add('trim', 'piped shells', 'front', { face: 'front', at: [-9, 12], material: 'royal icing' })
const chimney = add('chimney', 'leaning chimney', 'left-roof', { at: [3, 5], size: [2, 6, 2] })
const cottage = [...walls, ...roofs, door, leftWindow, rightWindow]

function piece(house: House, id: string): Piece {
  const result = house.state().pieces.find((candidate) => candidate.id === id)
  assert.ok(result, `missing ${id}`)
  return result
}

function placed(answer: Answer | undefined) {
  assert.ok(answer)
  assert.equal(answer.status, 'placed', JSON.stringify(answer))
  return answer
}

function refused(answer: Answer | undefined, why: Why) {
  assert.ok(answer)
  assert.equal(answer.status, 'refused', JSON.stringify(answer))
  assert.equal(answer.why, why)
  assert.match(answer.line, /^[A-Z].+[.!?]$/)
  return answer
}

function applyPlaced(house: House, orders: Order[], wish: number) {
  return house.apply(orders, wish).map(placed)
}

function applyChecked(house: House, orders: unknown[], wish: number): Answer[] {
  const answers = house.apply(orders, wish)
  assert.equal(answers.length, orders.length)
  return answers
}

interface Request {
  ask: string
  setup?: Order[]
  orders: unknown[] | ((house: House) => unknown[])
  expected?: Why | Why[]
  before?: (house: House) => void
  after?: (house: House, answers: Answer[]) => void
}

const requests: Request[] = [
  { ask: 'Build me a simple cottage.', orders: cottage, after: (house) => assert.equal(house.state().pieces.length, 9) },
  {
    ask: 'Add an arched door on the front.', setup: walls, orders: [door, { op: 'show', id: 'door' }],
    after: (house) => {
      assert.equal(piece(house, 'door').pos[1], 0)
      assert.equal(house.state().sees, 'front')
    },
  },
  {
    ask: 'Put a round window above the door.', setup: [...walls, door],
    orders: [add('round', 'round window', 'front', { face: 'front', at: [0, 11] })],
    after: (house) => {
      const window = piece(house, 'round')
      const frontDoor = piece(house, 'door')
      assert.equal(window.pos[0], frontDoor.pos[0])
      assert.ok(window.pos[1] - frontDoor.size[1] >= 1.5)
    },
  },
  { ask: 'Add a leaning chimney on the roof.', setup: [...walls, ...roofs], orders: [chimney],
    after: (house) => assert.equal(piece(house, 'chimney').on, 'left-roof') },
  { ask: 'Put a snowman in the front yard.', setup: cottage, orders: [snowman],
    after: (house) => assert.deepEqual(piece(house, 'snowman').pos, [6, 0, 20]) },
  {
    ask: 'Plant three snowy trees behind the house.', setup: cottage,
    orders: [{ op: 'row', id: 'trees', part: 'snowy tree', on: 'board', along: [[-12, 19], [12, 19]], count: 3 }],
    after: (house) => assert.deepEqual(house.state().pieces.filter((p) => p.row === 'trees').map((p) => p.pos[2]), [-19, -19, -19]),
  },
  {
    ask: 'Put a ginger baker by the door.', setup: cottage,
    orders: [add('baker', 'ginger baker', 'board', { at: [6, -15] })],
    after: (house) => assert.equal(piece(house, 'baker').pos[1], 0),
  },
  {
    ask: 'Put a mouse on the roof.', setup: cottage,
    orders: [{ op: 'row', id: 'mouse', part: 'mouse, red scarf', on: 'left-roof', along: 'ridge', count: 1 }],
    after: (house) => assert.equal(piece(house, 'mouse.1').on, 'left-roof'),
  },
  {
    ask: 'Add a pretzel fence along the front.', setup: cottage,
    orders: [
      { op: 'row', id: 'fence-left', part: 'pretzel fence', on: 'board', along: [[-15, -19], [-6, -19]], count: 2 },
      { op: 'row', id: 'fence-right', part: 'pretzel fence', on: 'board', along: [[6, -19], [15, -19]], count: 2 },
    ],
    after: (house) => assert.equal(house.state().pieces.filter((p) => p.row?.startsWith('fence') && Math.abs(p.pos[0]) >= 6).length, 4),
  },
  {
    ask: 'Put a sugar lantern beside the door.', setup: [...walls, door],
    orders: [add('lantern', 'sugar lantern', 'front', { face: 'front', at: [6, 3] })],
    after: (house) => assert.equal(piece(house, 'lantern').on, 'front'),
  },
  {
    ask: 'Make it taller.', setup: cottage,
    orders: [change('front', { size: [24, 31, 1] }), change('back', { size: [24, 31, 1] }),
      change('left', { size: [18, 19, 1] }), change('right', { size: [18, 19, 1] })],
    after: (house) => {
      const front = piece(house, 'front').size[1]
      const back = piece(house, 'back').size[1]
      const gableEaves = [front * 4 / 7, back * 4 / 7]
      const sideEaves = [piece(house, 'left').size[1], piece(house, 'right').size[1]]
      assert.ok(front > 28 && back > 28 && sideEaves.every((height) => height > 16))
      for (const gable of gableEaves) {
        for (const side of sideEaves) assert.ok(Math.abs(gable - side) <= 0.5, `corner eaves differ: ${gable} and ${side}`)
      }
      assert.ok(piece(house, 'left-roof').pos[1] > 16)
      assert.equal(piece(house, 'door').pos[1], 0)
    },
  },
  {
    ask: 'Make the chimney bigger.', setup: [...cottage, chimney],
    orders: [change('chimney', { size: [2, 7, 2] })],
    after: (house) => assert.equal(piece(house, 'chimney').size[1], 7),
  },
  {
    ask: 'Change the roof to chocolate squares.', setup: [...cottage, chimney],
    orders: [change('left-roof', { part: 'chocolate squares' }), change('right-roof', { part: 'chocolate squares' })],
    after: (house) => {
      assert.equal(piece(house, 'left-roof').part, 'chocolate squares')
      assert.equal(piece(house, 'chimney').on, 'left-roof')
    },
  },
  {
    ask: 'Use red icing instead of white on the trim.', setup: [...cottage, trim],
    orders: [change('trim', { material: 'red icing' })],
    after: (house) => assert.equal(piece(house, 'trim').material, 'red icing'),
  },
  {
    ask: 'Paint the door red.', setup: [...walls, add('door', 'arched door', 'front', { face: 'front', at: [-2, 0], size: [4, 7, 1] })],
    orders: [{ op: 'change', id: 'door', part: 'red door' }],
    after: (house, answers) => {
      const painted = piece(house, 'door')
      assert.equal(painted.part, 'red door')
      assert.equal(painted.on, 'front')
      assert.equal(painted.face, 'front')
      assert.deepEqual(painted.pos, [-2, 0, 9.5])
      assert.deepEqual(painted.size, [4, 7, 1])
      assert.deepEqual(placed(answers[0]).pieces, [painted])
    },
  },
  {
    ask: 'Turn the snowman so he faces the door.', setup: [...cottage, snowman],
    orders: [change('snowman', { turn: 150 })],
    after: (house) => {
      const figure = piece(house, 'snowman')
      assert.deepEqual(figure.pos, [6, 0, 20])
      assert.ok(rotate(figure.quat, [0, 0, 1])[2] < 0)
    },
  },
  {
    ask: 'Move the lamp post a little to the left.', setup: [...cottage, lamp],
    orders: [change('lamp', { at: [-10, -17] })],
    after: (house) => assert.equal(piece(house, 'lamp').pos[0], -10),
  },
  {
    ask: 'Take off the birthday candle.', setup: [...cottage, add('candle', 'birthday candle', 'board', { at: [-7, -17] })],
    orders: [{ op: 'remove', id: 'candle' }],
    after: (house, answers) => {
      assert.deepEqual(placed(answers[0]).gone, ['candle'])
      assert.equal(house.state().pieces.length, 9)
    },
  },
  {
    ask: 'Actually, undo that.', setup: cottage,
    before: (house) => {
      applyPlaced(house, [lamp], 2)
      applyPlaced(house, [snowman], 2)
    },
    orders: [{ op: 'undo' }],
    after: (house, answers) => {
      assert.deepEqual(placed(answers[0]).gone.toSorted(), ['lamp', 'snowman'])
      assert.equal(house.state().pieces.length, 9)
    },
  },
  {
    ask: 'Pipe icicle drips along the roof edge.', setup: cottage,
    orders: [{ op: 'row', id: 'drips', part: 'long drips', on: 'left-roof', along: 'eave', count: 4 }],
    after: (house) => {
      const drips = house.state().pieces.filter((p) => p.row === 'drips')
      assert.equal(drips.length, 4)
      for (const drip of drips) assert.ok(rotate(drip.quat, [0, 1, 0])[1] >= 0.985)
    },
  },
  {
    ask: 'String fairy lights all the way around the eaves.', setup: cottage,
    orders: [
      { op: 'row', id: 'lights-left', part: 'fairy lights', on: 'left-roof', along: 'eave', count: 4 },
      { op: 'row', id: 'lights-right', part: 'fairy lights', on: 'right-roof', along: 'eave', count: 4 },
    ],
    after: (house) => assert.equal(house.state().pieces.filter((p) => p.part === 'fairy lights').length, 8),
  },
  {
    ask: 'No, the other window.', setup: cottage,
    before: (house) => { applyPlaced(house, [change('left-window', { material: 'red icing' })], 2) },
    orders: [{ op: 'undo' }, change('right-window', { material: 'red icing' })],
    after: (house) => {
      assert.equal(piece(house, 'left-window').material, undefined)
      assert.equal(piece(house, 'right-window').material, 'red icing')
    },
  },
  {
    ask: 'Put gumdrops along the ridge, alternating lemon and cherry.', setup: cottage,
    orders: [{ op: 'row', id: 'sweets', part: ['lemon gumdrop', 'cherry gumdrop'], on: 'left-roof', along: 'ridge', count: 4 }],
    after: (house) => {
      const sweets = house.state().pieces.filter((p) => p.row === 'sweets')
      assert.deepEqual(sweets.map((p) => p.part), ['lemon gumdrop', 'cherry gumdrop', 'lemon gumdrop', 'cherry gumdrop'])
      const gaps = sweets.slice(1).map((p, i) => distance(p.pos, sweets[i]!.pos))
      assert.ok(gaps.every((gap) => gap > 0 && Math.abs(gap - gaps[0]!) < 1e-6))
      for (const sweet of sweets) assert.ok(rotate(sweet.quat, [0, 1, 0])[1] >= 0.985)
    },
  },
  {
    ask: 'Add a round tower on the right corner with a waffle cone roof.', setup: cottage,
    orders: [add('tower', 'round tower', 'board', { at: [18, -10], size: [6, 16, 6] }),
      add('cone', 'waffle cone', 'tower')],
    after: (house) => {
      const tower = piece(house, 'tower')
      const cone = piece(house, 'cone')
      assert.ok(Math.hypot(tower.pos[0] - cone.pos[0], tower.pos[2] - cone.pos[2]) <= 0.5)
      assert.ok(cone.size[0] / tower.size[0] >= 1.05 && cone.size[0] / tower.size[0] <= 1.35)
    },
  },
  {
    ask: 'Spin it around so I can see the back.', setup: cottage, orders: [{ op: 'show', id: 'back' }],
    after: (house) => {
      assert.equal(house.state().sees, 'back')
      assert.equal(house.state().pieces.length, 9)
    },
  },
  {
    ask: 'Make the windows glow brighter.', setup: cottage,
    orders: [{ op: 'light', id: 'left-window', intensity: 2 }], expected: 'bad_order',
  },
  {
    ask: 'Switch the room to blue hour.', setup: cottage,
    orders: [{ op: 'light', preset: 'blue hour' }], expected: 'bad_order',
  },
  {
    ask: 'Put a candy cane arch over the front door.', setup: [...walls, door],
    orders: [
      add('hook-left', 'candy cane', 'front', { face: 'front', at: [-3, 10], turn: 15 }),
      add('hook-right', 'candy cane', 'front', { face: 'front', at: [3, 10], turn: -15 }),
    ],
    after: (house) => {
      assert.ok(rotate(piece(house, 'hook-left').quat, [0, 1, 0])[0] > 0)
      assert.ok(rotate(piece(house, 'hook-right').quat, [0, 1, 0])[0] < 0)
    },
  },
  {
    ask: 'Cover the yard in deep snow and bury the fence posts a bit.', setup: cottage,
    orders: [add('snowbank', 'deep snow', 'board', { at: [0, -19], size: [12, 1, 12] }),
      add('fence', 'pretzel fence', 'snowbank')],
    after: (house) => assert.equal(piece(house, 'fence').on, 'snowbank'),
  },
  {
    ask: 'Mirror what you put on the left side onto the right side.', setup: [...cottage, trim],
    orders: [add('trim-copy', 'piped shells', 'front', { face: 'front', at: [9, 12], material: 'royal icing' })],
    after: (house) => {
      const original = piece(house, 'trim').pos
      assert.deepEqual(piece(house, 'trim-copy').pos, [-original[0], original[1], original[2]])
    },
  },
  {
    ask: 'Start over from scratch.', setup: cottage, orders: [{ op: 'clear' }],
    after: (house, answers) => {
      assert.equal(placed(answers[0]).gone.length, 9)
      assert.equal(house.state().pieces.length, 0)
      placed(house.undo())
      assert.equal(house.state().pieces.length, 9)
    },
  },
  {
    ask: 'Wait, stop building, I changed my mind.',
    orders: [lamp, add('lost', 'dragon')], expected: ['no_such_part'],
    after: (house) => {
      const result = house.stop()
      assert.deepEqual(result.landed, ['lamp'])
      assert.deepEqual(result.discarded, ['lost'])
      assert.equal(house.state().pieces.length, 1)
    },
  },
  {
    ask: 'Load the castle from the gallery and give it a wheat thatch roof.',
    before: (house) => {
      const gallery = openHouse()
      applyPlaced(gallery, cottage, 1)
      house.load(JSON.parse(JSON.stringify(gallery.state())))
    },
    orders: [change('left-roof', { part: 'wheat thatch' }), change('right-roof', { part: 'wheat thatch' })],
    after: (house) => {
      assert.equal(piece(house, 'left-roof').part, 'wheat thatch')
      placed(house.undo())
      assert.equal(piece(house, 'left-roof').part, 'ginger shingles')
    },
  },
  {
    ask: 'Make it look like my grandma’s house.', orders: cottage,
    after: (house) => assert.equal(house.state().pieces.length, 9),
  },
  {
    ask: 'Write “Merry Christmas” in icing on the roof.', setup: cottage,
    orders: [add('words', 'piped shells', 'left-roof', { text: 'Merry Christmas' })], expected: 'not_yet',
  },
  { ask: 'Add a dragon sleeping around the tower.', orders: [add('dragon', 'dragon')], expected: 'no_such_part' },
  { ask: 'Put a working model train running around the house.', orders: [add('train', 'working model train')], expected: 'no_such_part' },
  { ask: 'Cut a bite out of the roof.', setup: cottage, orders: [{ op: 'carve', id: 'left-roof' }], expected: 'bad_order' },
  { ask: 'Make the snowman melt next to the fireplace.', setup: [snowman], orders: [{ op: 'melt', id: 'snowman' }], expected: 'bad_order' },
  { ask: 'Zoom inside the house so I can decorate the living room.', setup: cottage, orders: [{ op: 'zoom', at: 'inside' }], expected: 'bad_order' },
  { ask: 'Send me a 3D print file and a real baking recipe.', orders: [{ op: 'export', format: 'stl' }], expected: 'bad_order' },
]

assert.equal(requests.length, 41)
for (const [index, request] of requests.entries()) {
  test(`request ${index + 1}: ${request.ask}`, () => {
    const house = openHouse()
    if (request.setup) applyPlaced(house, request.setup, 1)
    request.before?.(house)
    const before = JSON.stringify(house.state())
    const orders = typeof request.orders === 'function' ? request.orders(house) : request.orders
    const answers = applyChecked(house, orders, 3)
    if (request.expected === undefined) {
      answers.forEach(placed)
    } else if (Array.isArray(request.expected)) {
      const bad = answers.filter((answer) => answer.status === 'refused')
      assert.equal(bad.length, request.expected.length)
      request.expected.forEach((why, i) => refused(bad[i], why))
    } else {
      assert.equal(answers.length, 1)
      refused(answers[0], request.expected)
      assert.equal(JSON.stringify(house.state()), before)
    }
    request.after?.(house, answers)
  })
}

function rotate([x, y, z, w]: Quat, [a, b, c]: Vec3): Vec3 {
  const tx = 2 * (y * c - z * b)
  const ty = 2 * (z * a - x * c)
  const tz = 2 * (x * b - y * a)
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]
}

function localPoint(parent: Piece, local: Vec3): Vec3 {
  const turned = rotate(parent.quat, local)
  return [turned[0] + parent.pos[0], turned[1] + parent.pos[1], turned[2] + parent.pos[2]]
}

function roofContact(roof: Piece, support: Piece): number {
  const wallNormal = rotate(support.quat, [0, 0, 1])
  const outsideWall = localPoint(support, [0, support.size[1], support.size[2] / 2])
  const underside = localPoint(roof, [0, 0, -roof.size[2] / 2])
  const uphill = rotate(roof.quat, [0, 1, 0])
  const horizontalProjection = (a: Vec3) => a[0] * wallNormal[0] + a[2] * wallNormal[2]
  const climb = (horizontalProjection(outsideWall) - horizontalProjection(underside)) / horizontalProjection(uphill)
  assert.ok(climb >= 0 && climb <= roof.size[1], `roof misses wall ${support.id}`)
  return underside[1] + climb * uphill[1] - outsideWall[1]
}

function ridgeCorner(roof: Piece, end: number): Vec3 {
  return localPoint(roof, [end * roof.size[0] / 2, roof.size[1], roof.size[2] / 2])
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function randomFrom(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

test('200 structural orders with up to 3 cm and 15 degrees of error snap into place', (context) => {
  const random = randomFrom(1226)
  let snapped = 0
  let worstRidge = 0
  let worstWallGap = 0
  const structure = [...walls, ...roofs]
  for (let i = 0; i < 34; i++) {
    const house = openHouse()
    const jittered = (i === 33 ? walls.slice(0, 2) : structure).map((order) => {
      assert.equal(order.op, 'add')
      const [a, b] = order.at!
      const drift = (maximum: number) => (2 * random() - 1) * maximum
      return { ...order, at: [a + drift(3), b + drift(3)], turn: order.turn! + drift(15) }
    })
    for (const answer of applyChecked(house, jittered, 1)) {
      snapped += placed(answer).pieces.length
    }
    if (i < 33) {
      const left = piece(house, 'left-roof')
      const right = piece(house, 'right-roof')
      for (const roof of [left, right]) {
        const gap = Math.abs(roofContact(roof, piece(house, roof.on)))
        assert.ok(gap <= 0.4, `house ${i}, ${roof.id} misses wall top by ${gap} cm`)
        worstWallGap = Math.max(worstWallGap, gap)
      }
      for (const end of [-1, 1]) {
        const a = ridgeCorner(left, end)
        const b = ridgeCorner(right, -end)
        const gap = distance(a, b)
        assert.ok(gap <= 0.4, `house ${i}, ridge end ${end} misses by ${gap} cm`)
        worstRidge = Math.max(worstRidge, gap)
      }
    }
  }
  assert.equal(snapped, 200)
  context.diagnostic(`${snapped} placements, 0 refused, ridge gap <= ${worstRidge.toFixed(4)} cm, wall top gap <= ${worstWallGap.toFixed(4)} cm`)
})

test('one tall wall resize keeps all joined walls and both roof slopes in contact', () => {
  const house = openHouse()
  applyPlaced(house, cottage, 1)
  const [answer] = applyPlaced(house, [change('left', { size: [18, 30.5, 1] })], 2)
  const changed = new Set([...(answer?.pieces ?? []), ...(answer?.moved ?? [])].map((p) => p.id))
  for (const id of ['left', 'right', 'front', 'back', 'left-roof', 'right-roof']) assert.ok(changed.has(id), id)
  for (const id of ['left', 'right']) assert.equal(piece(house, id).size[1], 30.5)
  for (const id of ['front', 'back']) assert.ok(Math.abs(piece(house, id).size[1] * 4 / 7 - 30.5) <= 0.5)
  const left = piece(house, 'left-roof')
  const right = piece(house, 'right-roof')
  for (const end of [-1, 1]) assert.ok(distance(ridgeCorner(left, end), ridgeCorner(right, -end)) <= 0.4)
  for (const roof of [left, right]) assert.ok(Math.abs(roofContact(roof, piece(house, roof.on))) <= 0.4)
})

test('1,000 seeded wishes retain finite, supported pieces and undo byte for byte', () => {
  const random = randomFrom(26022026)
  const house = openHouse()
  applyPlaced(house, cottage, 1)
  const base = JSON.stringify(house.state())
  for (let i = 0; i < 1_000; i++) {
    const draw = () => Math.floor(random() * 11) - 5
    const list: unknown[] = [add('new', 'peppermint', 'board', { at: [draw(), -22], turn: draw() * 20 })]
    for (let j = 0; j < 1 + random() * 9; j++) {
      const id = `p-${j}`
      const at: [number, number] = [draw() * 8, draw() * 8]
      const choices: unknown[] = [
        add(id, 'snowman', 'board', { at }),
        add(id, 'sugar lantern', 'front', { face: 'front', at }),
        add(id, 'candy cane', 'board', { at, size: 10 ** draw() }),
        add(id, 'sugar pearls', 'missing', { at }),
        add(id, 'snowman', 'board', { at: [Infinity, 0] }),
        change('right-window', { size: [4, 5, 1], at: [7, draw() + 10] }),
        { op: 'remove', id: 'left' },
        null,
        { op: 'row', id, part: ['lemon gumdrop', 'cherry gumdrop'], on: 'board', count: draw(), along: [[-10, 21], [10, 21]] },
      ]
      list.push(choices[Math.floor(random() * choices.length)])
    }
    const answers = applyChecked(house, list, i + 2)
    placed(answers[0])
    const pieces = house.state().pieces
    const parents = new Map(pieces.map((p) => [p.id, p]))
    for (const p of pieces) {
      assert.ok([...p.pos, ...p.quat, ...p.size].every(Number.isFinite), `non-finite ${p.id}`)
      assert.ok(Math.abs(Math.hypot(...p.quat) - 1) < 1e-6, `non-unit ${p.id}`)
      if (p.on === 'board') {
        assert.ok(p.pos[1] >= -0.3 && p.pos[1] <= 0.2, `unsupported on board: ${p.id}`)
      } else {
        const parent = parents.get(p.on)
        assert.ok(parent, `missing support: ${p.on} for ${p.id}`)
        if (p.face === 'front') {
          const [x, y, z, w] = parent.quat
          const relative: Vec3 = [p.pos[0] - parent.pos[0], p.pos[1] - parent.pos[1], p.pos[2] - parent.pos[2]]
          const anchor = rotate([-x, -y, -z, w], relative)
          const supportPlane = parent.size[2] / 2
          const inner = anchor[2] - p.size[2] / 2
          const outer = anchor[2] + p.size[2] / 2
          assert.ok(inner <= supportPlane + 0.3 && outer >= supportPlane - 0.3, `unsupported on front: ${p.id}`)
        } else if (p.part === 'ginger shingles') {
          assert.ok(Math.abs(roofContact(p, parent)) <= 0.4, `unsupported roof: ${p.id}`)
        }
      }
    }
    for (let j = 0; j < answers.length; j++) {
      const answer = answers[j]
      if (!answer || answer.status !== 'refused' || !answer.nearest) continue
      const replay = openHouse(JSON.parse(base))
      replay.apply(list.slice(0, j), i + 2)
      const order = list[j]
      assert.ok(order && typeof order === 'object')
      const retried = replay.apply([{ ...order, ...answer.nearest }], i + 2)
      placed(retried[0])
    }
    placed(house.undo())
    assert.equal(JSON.stringify(house.state()), base, `wish ${i + 2}`)
  }
})

test('40 accepted board pieces fit within 25 ms at the warmed 95th percentile', (context) => {
  const orders = Array.from({ length: 40 }, (_, i) => add(`p-${i}`, 'lemon gumdrop', 'board', {
    at: [(i % 8 - 3.5) * 5, (Math.floor(i / 8) - 2) * 5],
  }))
  const elapsed: number[] = []
  for (let i = 0; i < 100; i++) {
    const house = openHouse()
    const start = performance.now()
    const answers = house.apply(orders, 1)
    const took = performance.now() - start
    assert.equal(answers.filter((answer) => answer.status === 'placed').length, 40)
    if (i >= 20) elapsed.push(took)
  }
  const p95 = elapsed.toSorted((a, b) => a - b)[Math.ceil(elapsed.length * 0.95) - 1]!
  context.diagnostic(`40 pieces per apply, 80 warmed samples, p95=${p95.toFixed(3)} ms`)
  // Usually under 5 ms. The limit leaves room for an old laptop and a busy one, and still catches a slow rule.
  assert.ok(p95 < 25, `40-piece p95: ${p95.toFixed(3)} ms`)
})

const rawLog = process.env.GINGERBREAD_RAW_LOG
// This is the change prompt's starting board described in bench/b60.py.
const benchHouse: Order[] = [
  add('front-wall', 'gable wall', 'board', { face: 'top', at: [0, -9], turn: 0, size: [24, 26, 1] }),
  add('left-roof', 'ginger shingles', 'front-wall', { face: 'top', at: [-7, 0], turn: 0, size: [16, 18, 1] }),
  add('right-roof', 'ginger shingles', 'front-wall', { face: 'top', at: [7, 0], turn: 0, size: [16, 18, 1] }),
  add('front-door', 'arched door', 'front-wall', { face: 'front', at: [0, 0], turn: 0, size: [5, 9, 1] }),
  add('front-window-left', 'sugar window', 'front-wall', { face: 'front', at: [-7, 6], turn: 0, size: [4, 5, 1] }),
]

const primaryModel = 'openai/gpt-6.2-sol'
const overflowModel = 'anthropic/claude-haiku-5.5'
const structuralNames = /^(plain wall|gable wall|stepped front|pretzel logs|round tower|almond slices|ginger shingles|wheat thatch|chocolate squares|chocolate tiles|candy button tiles|waffle cone)$/i
type InputFailure = { part: unknown; why: Why }
interface ReplayCounts {
  replies: number
  parsed: number
  structural: number
  unparsed: number
  refusals: string[]
  structuralRefusals: string[]
  why: Map<Why, number>
}

function refusalCause(
  answer: Extract<Answer, { status: 'refused' }>,
  order: Record<string, unknown>,
  part: unknown,
  previous: Piece | undefined,
  parent: Piece | undefined,
  priorFailures: ReadonlyMap<string, InputFailure>,
): string {
  if (order.op === 'add' && previous && answer.why === 'id_taken') return 'input: duplicate id'
  const on = order.on ?? previous?.on
  if (typeof on === 'string' && on !== 'board' && !parent && answer.why === 'no_parent') {
    const prior = priorFailures.get(on)
    return prior ? `input: parent ${on} was refused (${prior.part}: ${prior.why})` : `input: parent ${on} is absent`
  }
  if (answer.why === 'wrong_roof' && parent) {
    if (parent.part === 'round tower' && part !== 'waffle cone') return 'contract: a round tower needs a cone'
    if (part === 'waffle cone' && parent.part !== 'round tower') return 'contract: a cone needs a round tower'
  }
  if (answer.why === 'no_such_part' || answer.why === 'bad_order' || answer.why === 'no_such_id') return 'input: unrecognized part, order or target'
  if (answer.why === 'not_yet') return 'contract: text is reserved'
  if (answer.why === 'off_board') return 'fit: outside the board'
  if (answer.why === 'through') return 'fit: overlapping solids'
  if (answer.why === 'floating') return 'fit: unsafe attachment'
  if (answer.why === 'too_big') return 'fit: size out of range'
  if (answer.why === 'no_parent') return 'fit: required support not found'
  if (answer.why === 'wrong_roof') return 'fit: incompatible roof attachment'
  return answer.why
}

test('recorded primary model replies land their walls and roof slopes', { skip: !rawLog }, (context) => {
  const rows: { raw: string; q: string; m: string }[] = readFileSync(rawLog!, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(rows.length, 80)
  const byModel = new Map<string, ReplayCounts>()
  for (const model of [primaryModel, overflowModel]) {
    byModel.set(model, { replies: 0, parsed: 0, structural: 0, unparsed: 0, refusals: [], structuralRefusals: [], why: new Map() })
  }
  for (const [i, row] of rows.entries()) {
    const count = byModel.get(row.m)
    assert.ok(count, `unknown model in raw row ${i + 1}: ${row.m}`)
    count.replies++
    const house = openHouse()
    if (row.q === 'change') applyPlaced(house, benchHouse, 1)
    else assert.equal(row.q, 'new')
    const separator = row.raw.split('\n---\n')
    assert.equal(separator.length, 2, `separator missing at row ${i + 1}`)
    const lines = separator[1]!.trim().split('\n')
    const orders = lines.flatMap((line): Record<string, unknown>[] => {
      const trimmed = line.trim().replace(/^`+|`+$/g, '')
      if (trimmed === '' || trimmed === 'json') return []
      try {
        const order: unknown = JSON.parse(trimmed)
        if (order !== null && typeof order === 'object' && !Array.isArray(order)) return [order as Record<string, unknown>]
      } catch {
        // Record malformed raw lines in the per-model totals.
      }
      count.unparsed++
      return []
    })
    count.parsed += orders.length
    const priorFailures = new Map<string, InputFailure>()
    for (const order of orders) {
      const existing = house.state().pieces
      const previous = existing.find((p) => p.id === order.id)
      const part = order.part ?? previous?.part
      const parent = existing.find((p) => p.id === (order.on ?? previous?.on))
      const isStructural = (order.op === 'add' || order.op === 'change') && typeof part === 'string' && structuralNames.test(part)
      if (isStructural) count.structural++
      const [answer] = applyChecked(house, [order], 2)
      if (answer?.status === 'placed') {
        for (const landed of answer.pieces) priorFailures.delete(landed.id)
        continue
      }
      if (answer?.status !== 'refused') continue
      const cause = refusalCause(answer, order, part, previous, parent, priorFailures)
      const obstacle = answer.by ? `, by ${answer.by}` : ''
      const detail = `row ${i + 1}, ${order.op} ${String(order.id)} (${String(part)}): ${answer.why}${obstacle} [${cause}]`
      count.why.set(answer.why, (count.why.get(answer.why) ?? 0) + 1)
      count.refusals.push(detail)
      if (isStructural) count.structuralRefusals.push(detail)
      if (order.op === 'add' && typeof order.id === 'string') priorFailures.set(order.id, { part, why: answer.why })
    }
  }
  for (const [model, count] of byModel) {
    assert.equal(count.replies, 40, model)
    assert.equal(count.unparsed, 0, model)
    assert.ok(count.parsed > 100 && count.structural > 50, model)
    const reasons = [...count.why.entries()].map(([why, n]) => `${why}=${n}`).join(', ')
    context.diagnostic(`${model}: ${count.replies} replies, ${count.parsed} orders, ${count.unparsed} unparsed lines`)
    context.diagnostic(`${model}: ${count.structuralRefusals.length}/${count.structural} structural refusals, ${count.refusals.length} top-level order refusals (${reasons})`)
    const details = model === overflowModel ? count.refusals : count.structuralRefusals
    for (const detail of details) context.diagnostic(`${model}: ${detail}`)
  }
  assert.deepEqual(byModel.get(primaryModel)!.structuralRefusals, [])
})
