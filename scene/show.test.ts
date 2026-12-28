import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { apply, empty, read } from '../sculpt/index.ts'
import { bakery, model, sculpture } from './model.ts'
import { createPowder } from './powder.ts'
import { createShow } from './show.ts'

function geometry(group: T.Group) {
  const meshes: T.BufferGeometry[] = []
  group.traverse(mesh => {
    if (mesh instanceof T.Mesh) meshes.push(mesh.geometry)
  })
  return meshes.map(g => ({
    indices: g.index!.array,
    fields: Object.values(g.attributes).map(a => a.array),
  }))
}

test('waiting adds share a build but appear and land in order, stopping before replacements', async () => {
  const group = new T.Group()
  const powder = createPowder()
  const hits: string[] = [], prints: number[] = []
  let builds = 0, state = empty()
  const show = createShow(group, powder, () => false, () => {}, () => {}, () => {
    builds++
    return 14
  }, seats => prints.push(seats.length))
  show.onLand(hit => hits.push(hit.shape))
  function play(fields: object) {
    const result = read(JSON.stringify(fields), state.board)
    assert(result.ok)
    const next = apply(state, result.op, false)
    assert(next.answer.ok)
    state = next.state
    show.play(result.op, state)
  }
  play({ id: 'a', shape: 'box' })
  play({ id: 'b', shape: 'window', at: [9, 0, 0] })
  play({ id: 'c', shape: 'ball', at: [-9, 0, 0] })
  play({ id: 'b', shape: 'star' })
  show.update(0)
  assert.equal(show.queued, 3)
  assert.equal(show.inAir, 1)
  assert.equal(show.count, 1)
  assert.equal(show.find('b'), undefined)
  assert.deepEqual(prints, [0])
  const batch = group.children[0]
  show.update(.65)
  assert.equal(prints.at(-1), 1)
  assert.equal(show.count, 2)
  assert.equal(builds, 1)
  assert.equal(group.children[0], batch)
  for (let i = 20; i < 120; i++) show.update(i / 30)
  await show.settled()
  assert.deepEqual(hits, ['box', 'window', 'ball', 'star'])
  assert.equal(builds, 2)
  const expected = model(state, 'table')
  assert.deepEqual(geometry(group), geometry(expected.group))
  expected.dispose()
  show.dispose()
  powder.dispose()
})

test('a changing triangle budget reuses an unchanged reduction and matches a fresh build', () => {
  const { board } = empty()
  const result = read('{"shape":"ball","size":10}', board)
  assert(result.ok && result.op.op === 'add')
  board.lines.push(result.op)
  const kitchen = bakery()
  function draw(budget: number) {
    const warm = sculpture(board, 'table', budget, kitchen)
    const stamp = [...kitchen.cache.values()].find(t => t.triangles === warm.triangles)
    assert(stamp)
    const other = bakery()
    const cold = sculpture(board, 'table', budget, other)
    assert.deepEqual(geometry(warm.group), geometry(cold.group))
    warm.dispose()
    cold.dispose()
    other.dispose()
    return stamp.layers[0]!.geometry.id
  }
  const first = draw(100)
  assert.equal(draw(101), first)
  assert.notEqual(draw(112), first)
  for (const budget of [300, 50, 49, 20, 21, 90, 100]) draw(budget)
  kitchen.dispose()
})
