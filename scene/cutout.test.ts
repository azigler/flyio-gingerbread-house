import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { empty, read } from '../sculpt/index.ts'
import { SHAPES, STUFFS, type Line, type Vec3 } from '../sculpt/types.ts'
import { bakery, model, sculpture } from './model.ts'
import { random } from './parts/geometry.ts'
import { createPowder } from './powder.ts'
import { createShow } from './show.ts'

test('a saved cutout that throws leaves the other pieces on the table and in the village', async () => {
  const state = empty()
  const place = { at: [0, 0, 0] as Vec3, turn: [0, 0, 0] as Vec3 }
  const good: Line = { id: 'base', body: { ...place, shape: 'box', of: 'icing' } }
  state.board.lines.push(good)
  const powder = createPowder()
  const show = createShow(new T.Group(), powder, () => false, () => {}, () => {})
  show.stop(state)
  const bad: Line = { id: 'bad', body: { ...place, shape: 'cutout', of: 'gingerbread',
    outline: [[0, 0], [6, 0], [6, 6], [0, 6]], holes: [[[1, 1], [1, 1], [1, 1]]] } }
  const mixed = { ...state, board: { ...state.board, lines: [bad, good] } }
  for (const detail of ['table', 'village'] as const) {
    const expected = model(state, detail)
    const built = model(mixed, detail)
    assert.equal(built.triangles, expected.triangles)
    assert(built.triangles > 0)
    expected.dispose()
    built.dispose()
  }
  show.play({ op: 'add', ...bad }, mixed)
  show.update(0)
  assert(show.find('base'))
  assert.equal(show.find('bad'), undefined)
  assert.equal(show.count, 1)
  assert(!show.busy())
  await show.settled()
  show.dispose()
  powder.dispose()
})

test('6000 seeded clean bodies all draw through the template cache', () => {
  const rng = random(336)
  const pick = <T>(values: readonly T[]) => values[Math.floor(rng() * values.length)]!
  const length = () => .1 + rng() * 8
  const kitchen = bakery()
  for (let batch = 0; batch < 60; batch++) {
    const { board } = empty()
    for (let i = 0; i < 100; i++) {
      const side = 4 + length()
      const result = read(JSON.stringify({
        shape: pick(SHAPES), of: pick(STUFFS), size: [length(), length(), length()],
        piped: rng() < .1, thick: length(), smooth: rng() < .5, closed: rng() < .5,
        path: Array.from({ length: 4 }, () => [length(), length(), length()]),
        profile: [[0, 0], [length(), 1], [length(), 3], [0, 5]],
        outline: [[0, 0], [side, 0], [side, side], [0, side]],
        holes: [rng() < .5 ? [[1, 1], [1, 1], [1, 1]] : [[1, 1], [3, 1], [1, 3]]],
      }), board)
      assert(result.ok && result.op.op === 'add')
      board.lines.push({ id: result.op.id, body: result.op.body })
    }
    const built = sculpture(board, 'table', 150000, kitchen, 6)
    for (const { id, body } of board.lines) {
      assert(built.copies.get(id)?.[0]?.ranges.length, JSON.stringify(body))
    }
    built.dispose()
  }
  kitchen.dispose()
})
