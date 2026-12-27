import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openHouse, PARTS } from './index.ts'
import type { Order, Piece, Vec2 } from './types.ts'

function add(id: string, part: string, at: Vec2 = [0, 0]): Order {
  return { op: 'add', id, part, on: 'board', at }
}

test('a mixed list places valid orders and names the refused parent', () => {
  const house = openHouse()
  const answers = house.apply([
    add('good', 'lemon gumdrop'),
    add('missing', 'dragon', [2, 2]),
    { op: 'add', id: 'child', part: 'sugar pearls', on: 'missing' },
    add('other', 'cherry gumdrop', [8, -6]),
  ], 1)
  assert.deepEqual(answers.map(answer => answer.status === 'placed' ? answer.status : answer.why),
    ['placed', 'no_such_part', 'no_parent', 'placed'])
  const child = answers[2]
  assert.equal(child?.status === 'refused' && child.by, 'missing')
  assert.equal(child?.status === 'refused' && child.line.endsWith('?'), true)
  assert.deepEqual(house.stop(), { landed: ['good', 'other'], discarded: ['missing', 'child'] })
  assert.deepEqual(house.stop(), { landed: [], discarded: [] })
})

test('undo restores the prior wish across streamed calls, clear, and a saved state', () => {
  const house = openHouse()
  house.apply([add('one', 'cherry gumdrop', [5, -5])], 1)
  house.look('right')
  const one = house.state()
  house.apply([add('two', 'lemon gumdrop', [-5, -5])], 2)
  house.apply([{ op: 'change', id: 'one', material: 'white' }, add('three', 'cherry gumdrop', [0, -7])], 2)
  const three = house.state()
  const clear = house.clear(3)
  assert.ok(clear.status === 'placed')
  assert.deepEqual(clear.gone, ['one', 'two', 'three'])
  const loaded = openHouse(house.state())
  assert.deepEqual(loaded.state(), house.state())
  const restored = loaded.undo()
  assert.ok(restored.status === 'placed')
  assert.deepEqual(restored.pieces.map(piece => piece.id), ['one', 'two', 'three'])
  assert.deepEqual(loaded.state(), three)
  const next = loaded.undo()
  assert.ok(next.status === 'placed')
  assert.deepEqual(next.moved.map(piece => piece.id), ['one'])
  assert.deepEqual(next.gone, ['two', 'three'])
  assert.equal(JSON.stringify(loaded.state()), JSON.stringify(one))
})

test('load rejects a failed replay and keeps its current house', () => {
  const house = openHouse()
  house.apply([add('good', 'peppermint')], 1)
  const before = house.state()
  const faulty = structuredClone(before)
  faulty.wishes[0]!.orders.push(add('good', 'peppermint'))
  assert.deepEqual(house.load(faulty), before)
  assert.deepEqual(house.state(), before)
})

test('undo restores the view from before an in-wish show', () => {
  const house = openHouse()
  house.apply([add('front', 'lemon gumdrop', [0, -6])], 1)
  house.look('right')
  const before = house.state()
  house.apply([{ op: 'show', id: 'front' }, add('back', 'cherry gumdrop', [0, 6])], 2)
  assert.equal(house.state().sees, 'front')
  house.undo()
  assert.deepEqual(house.state(), before)
})

test('row capacity counts pieces, and removing a row names all its pieces', () => {
  const house = openHouse()
  const orders: Order[] = []
  for (let column = 0; column < 10; column++) {
    orders.push({
      op: 'row', id: `lights-${column}`, on: 'board', part: 'sugar pearls',
      along: [[-17, 2 * (column - 5)], [17, 2 * (column - 5)]], count: 25, size: 0.6,
    })
  }
  const answers = house.apply(orders, 1)
  assert.equal(answers.length, 10)
  assert.equal(house.state().pieces.length, 250)
  const extra = house.apply([add('extra', 'sugar pearls', [0, 19])], 2)[0]
  assert.ok(extra?.status === 'refused')
  assert.equal(extra.why, 'full')
  const removed = house.apply([{ op: 'remove', id: 'lights-3' }], 3)[0]
  assert.ok(removed?.status === 'placed')
  assert.deepEqual(removed.gone, Array.from({ length: 25 }, (_, i) => `lights-3.${i + 1}`))
  assert.equal(house.state().pieces.length, 225)
})

test('a partially refused row lands its good pieces with deterministic IDs', () => {
  const house = openHouse()
  const [answer] = house.apply([{
    op: 'row', id: 'trim', on: 'board', part: ['sugar pearls', 'unavailable'],
    along: [[-6, 0], [6, 0]], count: 3,
  }], 1)
  assert.ok(answer?.status === 'placed')
  assert.deepEqual(answer.pieces.map(piece => piece.id), ['trim.1', 'trim.3'])
  assert.deepEqual(answer.refused?.map(item => [item.id, item.why]), [['trim.2', 'no_such_part']])
  assert.deepEqual(house.stop(), { landed: ['trim.1', 'trim.3'], discarded: ['trim.2'] })
  const [duplicate] = house.apply([add('trim', 'peppermint', [0, 5])], 2)
  assert.ok(duplicate?.status === 'refused')
  assert.equal(duplicate.why, 'id_taken')
  const [removed] = house.apply([{ op: 'remove', id: 'trim' }], 2)
  assert.ok(removed?.status === 'placed')
  assert.deepEqual(removed.gone, ['trim.1', 'trim.3'])
})

test('a client can retry the returned nearest board position unchanged', () => {
  const house = openHouse()
  const order = add('near-edge', 'sugar pearls', [30, 0])
  const [answer] = house.apply([order], 1)
  assert.ok(answer?.status === 'refused')
  assert.equal(answer.why, 'off_board')
  assert.ok(answer.nearest)
  const [retry] = house.apply([{ ...order, ...answer.nearest }], 1)
  assert.equal(retry?.status, 'placed')
})

test('known fields are copied and reserved text gets a spoken alternative', () => {
  const house = openHouse()
  const [accepted] = house.apply([add('candy', 'lemon gumdrop', [2, -3])], 1)
  assert.ok(accepted?.status === 'placed')
  const candy: Piece = accepted.pieces[0]!
  assert.deepEqual(candy.pos, [2, 0, 3])
  const before = house.state()
  candy.pos[0] = 500
  const [text] = house.apply([{ op: 'add', id: 'lettering', text: 'Merry Christmas' }], 2)
  assert.ok(text?.status === 'refused')
  assert.equal(text.why, 'not_yet')
  assert.match(text.line, /icing/i)
  const [long] = house.apply([{ op: 'add', id: 'lettering', text: 'a'.repeat(25) }], 2)
  assert.ok(long?.status === 'refused')
  assert.equal(long.why, 'bad_order')
  assert.deepEqual(house.state(), before)
  assert.equal(Object.keys(PARTS).length, 49)
})

test('changing a host can move or remove a child without resizing it', () => {
  const house = openHouse()
  const setup = house.apply([
    add('wall', 'plain wall'),
    { op: 'add', id: 'window', part: 'sugar window', on: 'wall', face: 'front', at: [0, 1.5], size: [4, 7.5, 1] },
  ], 1)
  assert.ok(setup.every(answer => answer.status === 'placed'))
  const [answer] = house.apply([{ op: 'change', id: 'wall', size: [18, 8.2, 1] }], 2)
  assert.ok(answer?.status === 'placed')
  assert.deepEqual(answer.gone, ['window'])
  assert.equal(answer.moved.length, 0)
  const undo = house.undo()
  assert.ok(undo.status === 'placed')
  assert.deepEqual(undo.pieces.map(piece => [piece.id, piece.size]), [['window', [4, 7.5, 1]]])
})

test('wall decorations need real contact and exterior decorations stay outside', () => {
  const house = openHouse()
  const { orders }: { orders: Order[] } = JSON.parse(
    readFileSync(new URL('./example-house.json', import.meta.url), 'utf8'),
  )
  assert.ok(house.apply(orders.slice(0, 6), 1).every(answer => answer.status === 'placed'))
  const answers = house.apply([
    { op: 'add', id: 'unsupported', part: 'candy buttons', on: 'left', face: 'front', at: [0, 16.01], size: 0.6 },
    { op: 'add', id: 'inside', part: 'lemon gumdrop', on: 'front', face: 'back', at: [0, 5] },
    { op: 'add', id: 'outside', part: 'lemon gumdrop', on: 'front', face: 'front', at: [0, 5] },
    { op: 'add', id: 'hearth', part: 'hearth glow', on: 'board' },
  ], 2)
  assert.deepEqual(answers.map(answer => answer.status === 'refused' ? answer.why : answer.status),
    ['floating', 'through', 'placed', 'placed'])
})

test('gumdrops up a gable sit under the roof that hangs over it, and none is lost', () => {
  for (const [width, high, low] of [[16, 26, 15], [12, 35, 20], [28, 25, 14]] as const) {
    const house = openHouse()
    house.apply([
      { op: 'add', id: 'front', part: 'gable wall', on: 'board', at: [0, -8], turn: 0, size: [width, high, 1] },
      { op: 'add', id: 'back', part: 'gable wall', on: 'board', at: [0, 8], turn: 180, size: [width, high, 1] },
      { op: 'add', id: 'left', part: 'plain wall', on: 'board', at: [-width / 2, 0], turn: 90, size: [16, low, 1] },
      { op: 'add', id: 'right', part: 'plain wall', on: 'board', at: [width / 2, 0], turn: 270, size: [16, low, 1] },
      { op: 'add', id: 'left-roof', part: 'ginger shingles', on: 'left', face: 'top', at: [0, low], turn: 90 },
      { op: 'add', id: 'right-roof', part: 'ginger shingles', on: 'right', face: 'top', at: [0, low], turn: 270 },
    ], 1)
    const [row] = house.apply([{ op: 'row', id: 'gable', part: ['cherry gumdrop', 'lime gumdrop'], on: 'front', along: 'gable edge', gap: 3 }], 2)
    assert.equal(row?.status, 'placed')
    assert.ok(row?.status === 'placed' && row.pieces.length >= 6 && (row.refused?.length ?? 0) <= 1, `${width} wide: ${JSON.stringify(row).slice(0, 200)}`)
  }
})

test('taking one sweet leaves the other six in place, including their ids', () => {
  const h = openHouse()
  h.apply([{ op: 'row', id: 'green-door-crown', part: 'peppermint', on: 'board', along: [[-12, 0], [12, 0]], count: 7 }], 1)
  const before = h.state()
  assert.equal(before.pieces.length, 7)
  const [answer] = h.apply([{ op: 'remove', id: 'green-door-crown.2' }], 2)
  assert.ok(answer?.status === 'placed')
  assert.deepEqual(answer.gone, ['green-door-crown.2'])
  const loaded = openHouse(h.state())
  assert.deepEqual(loaded.state().pieces, before.pieces.filter((_, i) => i !== 1))
  loaded.undo()
  assert.deepEqual(loaded.state(), before)
})

test('gable rows keep the middle of every sweet inside both slopes', () => {
  for (let w = 12; w <= 38; w++) for (let g = 12; g <= 36; g++) {
    for (const along of ['gable edge', [[-w / 2, g * .8], [w / 2, g * .8]]]) {
      const h = openHouse()
      const [wall, row] = h.apply([
        { op: 'add', id: 'end', part: 'gable wall', on: 'board', size: [w, g, 1] },
        { op: 'row', id: 'drops', part: 'lime gumdrop', on: 'end', along, count: 5,
          ...(typeof along === 'string' ? {} : { face: 'back' }) },
      ], 1)
      assert.ok(wall?.status === 'placed' && row?.status === 'placed' && row.pieces.length > 0, `${w} x ${g}`)
      for (const p of row.pieces) {
        assert.equal(p.face, typeof along === 'string' ? 'front' : 'back')
        const x = Math.abs(p.pos[0])
        const y = p.pos[1] + p.size[1] / 2
        const half = w / 2 * Math.min(1, (g - y) / (g * 3 / 7))
        assert.ok(y >= 0 && x <= half - .5 + 1e-7, `${w} x ${g} at ${x}, ${y}`)
      }
    }
  }
})

test('an older gable reopens exactly and new rows follow the new slope check', () => {
  const h = openHouse()
  h.apply([add('wall', 'gable wall')], 1)
  const saved = h.state()
  const row = { op: 'row', id: 'old', on: 'wall', part: 'lime gumdrop', along: 'gable edge', count: 3 } as const
  saved.wishes.push({ wish: 2, orders: [row] })
  for (const [i, x] of [-11, 0, 11].entries()) saved.pieces.push({
    id: 'old.' + (i + 1), row: 'old', part: row.part, on: 'wall', face: 'front', side: 'front',
    pos: [x, x === 0 ? 28 : 16, 1.5], quat: [0, 0, 0, 1], size: [2, 2, 2],
  })
  const loaded = openHouse(saved)
  assert.deepEqual(loaded.state().pieces, saved.pieces)
  const [answer] = loaded.apply([{ ...row, id: 'new', face: 'back' }], 2)
  assert.ok(answer?.status === 'placed' && answer.pieces.length === 3)
  assert.ok(answer.pieces[1]!.pos[1] < 27)
  assert.deepEqual(openHouse(loaded.state()).state(), loaded.state())
})
