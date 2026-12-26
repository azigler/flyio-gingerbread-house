import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CORRECTIONS } from './geometry.ts'
import { openHouse } from './index.ts'
import type { Answer, Order, Side } from './types.ts'

function placed(answer: Answer | undefined): Extract<Answer, { status: 'placed' }> {
  assert.equal(answer?.status, 'placed', JSON.stringify(answer))
  if (answer?.status !== 'placed') throw new Error('expected placement')
  return answer
}

const strip = { op: 'add', id: 'trim', part: 'fairy lights', on: 'board', size: [21, 1, 1] } satisfies Order

test('a long strip keeps its length, name, and undo history', () => {
  const house = openHouse()
  const empty = JSON.stringify(house.state())
  const answer = placed(house.apply([strip], 1)[0])
  assert.deepEqual(answer.pieces.map(piece => piece.id), ['trim', 'trim.1', 'trim.2', 'trim.3'])
  assert.equal(answer.pieces.reduce((width, piece) => width + piece.size[0], 0), 21)
  assert.equal(answer.pieces[0]!.pos[0] - answer.pieces[0]!.size[0] / 2, -10.5)
  assert.equal(answer.pieces.at(-1)!.pos[0] + answer.pieces.at(-1)!.size[0] / 2, 10.5)
  assert.deepEqual(openHouse(house.state()).state(), house.state())
  placed(house.show('trim'))

  const original = JSON.stringify(house.state())
  const changed = placed(house.apply([{ op: 'change', id: 'trim', material: 'icing' }], 2)[0])
  assert.deepEqual(changed.pieces.map(piece => piece.material), ['icing', 'icing', 'icing', 'icing'])
  house.undo()
  assert.equal(JSON.stringify(house.state()), original)
  const removed = placed(house.apply([{ op: 'remove', id: 'trim' }], 3)[0])
  assert.deepEqual(removed.gone, answer.pieces.map(piece => piece.id))
  house.undo()
  house.undo()
  assert.equal(JSON.stringify(house.state()), empty)

  const mutant = openHouse(undefined, { disabledRule: CORRECTIONS.rule })
  assert.equal(mutant.apply([strip], 1)[0]?.status, 'refused')
})

test('a blocked strip preserves the old state and does not reserve its id', () => {
  const house = openHouse()
  placed(house.apply([{ op: 'add', id: 'trim.2', part: 'candy buttons', on: 'board', at: [20, 0] }], 1)[0])
  const before = house.state()
  const [answer] = house.apply([strip], 2)
  assert.equal(answer?.status, 'refused')
  if (answer?.status === 'refused') assert.equal(answer.why, 'id_taken')
  assert.deepEqual(house.state(), before)
})

test('red icing, shells and drips can be long strips on a wall', () => {
  for (const [part, width] of [['red icing', 11], ['piped shells', 11], ['long drips', 23]] as const) {
    const house = openHouse()
    placed(house.apply([{ op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [24, 16, 1] }], 1)[0])
    const answer = placed(house.apply([{ ...strip, part, size: [width, 1, 1], on: 'wall', face: 'front', at: [0, 10] }], 2)[0])
    assert.ok(answer.pieces.length > 1)
    assert.ok(Math.abs(answer.pieces.reduce((sum, piece) => sum + piece.size[0], 0) - width) < 1e-7)
    assert.ok(answer.pieces.every(piece => piece.pos[1] === 10 && piece.face === 'front'))
  }
})

test('along uses board compass lines and both edges of a gable', () => {
  const compass: Record<Side, [number, number]> = { front: [2, 15], back: [2, -15], left: [0, -15], right: [0, 15] }
  for (const along of ['front', 'back', 'left', 'right'] as const) {
    const [axis, offset] = compass[along]
    const house = openHouse()
    const answer = placed(house.apply([{ op: 'row', id: 'edge', part: 'fairy lights', on: 'board', along, count: 3 }], 1)[0])
    assert.equal(answer.pieces.length, 3)
    assert.ok(answer.pieces.every(piece => piece.pos[axis] === offset))
  }
  for (const along of ['gable edge', 'arch', 'lower edge'] as const) {
    const house = openHouse()
    placed(house.apply([{ op: 'add', id: 'gable', part: 'gable wall', on: 'board' }], 1)[0])
    const answer = placed(house.apply([{ op: 'row', id: 'edge', part: 'fairy lights', on: 'gable', along, count: 3 }], 2)[0])
    assert.equal(answer.pieces.length, 3)
    const [left, middle, right] = answer.pieces
    assert.ok(left!.pos[1] === right!.pos[1])
    if (along === 'lower edge') assert.equal(middle!.pos[1], 0)
    else assert.ok(middle!.pos[1] > left!.pos[1])
  }
})
