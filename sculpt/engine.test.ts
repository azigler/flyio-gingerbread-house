import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { apply, count, describe, empty, expand, open, read } from './index.ts'
import type { Body, Op, State2 } from './types.ts'

const fixtures = new URL('../fixtures/builds/', import.meta.url)

function parse(fields: unknown, state = empty()): Op {
  const r = read(JSON.stringify(fields), state.board)
  assert.ok(r.ok, JSON.stringify(r))
  return r.op
}

function body(fields: unknown, state = empty()): Body {
  const op = parse(fields, state)
  assert.ok('body' in op)
  return op.body
}

function place(state: State2, fields: unknown, wish = true) {
  const r = apply(state, parse(fields, state), wish)
  assert.ok(r.answer.ok, JSON.stringify(r.answer))
  return r.state
}

function fixture(file: string, id: string) {
  const line = readFileSync(new URL(file + '.txt', fixtures), 'utf8')
    .split('\n').find(l => l.startsWith('{"id":"' + id + '"'))
  assert.ok(line)
  return JSON.parse(line)
}

test('every JSON line of the forty builds lands and every final matrix is finite', t => {
  const files = readdirSync(fixtures).filter(f => f.endsWith('.txt'))
  assert.equal(files.length, 40)
  const broken = []
  let lines = 0, things = 0
  for (const file of files) {
    let state = empty()
    for (const line of readFileSync(new URL(file, fixtures), 'utf8').split('\n')) {
      if (!line.trim().startsWith('{')) continue
      const r = read(line, state.board)
      try { JSON.parse(line) } catch {
        assert.equal(r.ok, false)
        broken.push(file)
        continue
      }
      assert.ok(r.ok, file + ' ' + line)
      const result = apply(state, r.op, !state.before.length)
      assert.ok(result.answer.ok, file + ' ' + JSON.stringify(result.answer))
      state = result.state
      lines++
    }
    const all = state.board.lines.flatMap(l => expand(l.body, state.board))
    assert.equal(all.length, count(state.board))
    assert.ok(all.length > 0)
    for (const { matrix } of all) {
      assert.equal(matrix.length, 16)
      assert.ok(matrix.every(Number.isFinite))
    }
    things += all.length
  }
  assert.deepEqual(broken, ['octopus--r3-opus.txt'])
  assert.equal(lines, 1893)
  t.diagnostic(`${lines} JSON lines accepted, ${things} things on ${files.length} boards`)
})

test('at offsets a path unless it repeats a place along it', () => {
  const rail = fixture('whale--r2-sol-low', 'rail-posts')
  const posts = body(rail)
  assert.deepEqual(posts.at, [0, 0, 0])
  assert.deepEqual(expand(posts, empty().board)[0]!.matrix.slice(12, 15), [-10.5, 16.8, 5.6])
  const trees = body(fixture('eiffel--r3-opus', 'trees'))
  assert.deepEqual(trees.at, [0, 0, 0])
  const bananas = body(fixture('monolith--r2-opus-low', 'bananas'))
  assert.deepEqual(bananas.at, [0, 2, 0])
  assert.deepEqual(expand(bananas, empty().board)[0]!.matrix.slice(12, 15), [-3, 4, 8])
  const relative = body({ ...rail, many: { along: [[-2, 0, 0], [2, 0, 0]], count: 3 } })
  assert.deepEqual(relative.at, rail.at)
  assert.deepEqual(expand(relative, empty().board)[1]!.matrix.slice(12, 15), rail.at)
  const matches = body({ shape: 'ball', at: [1, 2, 3], many: { spots: [[1, 2, 28]] } })
  assert.deepEqual(matches.at, [0, 0, 0])
})

test('only clean words and bounded fields reach a body', () => {
  const op = parse({ id: 'ICE_Cream!', shape: 'ball', size: 3, of: 'red candy', turn: 20, text: 'hide' })
  assert.deepEqual(op, { op: 'add', id: 'ice-cream-', body: {
    shape: 'ball', size: [3, 3, 3], of: 'candy', color: '#ff0000', turn: [0, 20, 0], at: [0, 0, 0],
  } })
  for (const [given, expected] of [['lightSlateGrey', '#778899'], ['#1Ac', '#11aacc'], ['#abcdef', '#abcdef']]) {
    assert.deepEqual(body({ shape: 'box', of: 'milk chocolate', color: given }), {
      shape: 'box', of: 'chocolate', color: expected, size: [4, 4, 4], at: [0, 0, 0], turn: [0, 0, 0],
    })
  }
  for (const id of ['a<b', 'a>b', 'a@b', 'https://example.org', 'www.example.org']) {
    const clean = parse({ id, shape: 'gumdrop', of: id, color: id })
    assert.ok('id' in clean && clean.id === 'piece-1')
    assert.ok(!JSON.stringify(clean).includes(id))
  }
  assert.deepEqual(body({ shape: 'window' }), {
    shape: 'window', of: 'candy glass', size: [3, 4, .6], glow: .6, at: [0, 0, 0], turn: [0, 0, 0],
  })
})

test('change preserves omitted fields, including the other copy settings', () => {
  const s = place(empty(), { shape: 'ball', many: { ring: 5, radius: 7, mirror: 'x' } })
  const b = body({ op: 'change', id: 'piece-1', many: { radius: 0 } }, s)
  assert.deepEqual(b.many, { ring: 5, radius: 0, mirror: 'x' })
  assert.deepEqual(body({ op: 'change', id: 'piece-1', many: { spots: [[0, 0, 1]] } }, s).many,
    { spots: [[0, 0, 1]], mirror: 'x' })
})
