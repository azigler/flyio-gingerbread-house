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

test('edits share one undo per wish and replay on the wire', () => {
  let server = empty(), client = open(undefined)
  for (const fields of [
    { make: 'moon', shape: 'ball' },
    { id: 'sky', use: 'moon', many: { ring: 2, rock: 30 } },
    { id: 'sky', op: 'change', at: [2, 4, 1] },
    { make: 'moon', shape: 'star' },
    { id: 'table', shape: 'door' },
    { id: 'sky', shape: 'box' },
    { op: 'remove', id: 'table' },
    { op: 'clear' },
  ]) {
    const before = structuredClone(server)
    const op = parse(fields, server)
    const copy = structuredClone(op)
    const result = apply(server, op, true)
    assert.ok(result.answer.ok)
    assert.deepEqual(server, before)
    assert.deepEqual(op, copy)
    server = result.state
    client = apply(client, JSON.parse(JSON.stringify(op)), true).state
    assert.deepEqual(client, server)
    const draw = (s: State2) => s.board.lines.flatMap(line => expand(line.body, s.board))
    assert.deepEqual(draw(client), draw(server))
    assert.equal(result.answer.pieces, draw(server).length)
    assert.deepEqual(apply(server, { op: 'undo' }, true).state, before)
    if (server.board.lines.length) assert.equal(server.board.lines[0]!.id, 'sky')
    if (fields.shape === 'star') assert.equal(result.answer.pieces, 4)
  }
  const a = place(empty(), { shape: 'ball' })
  const b = place(a, { shape: 'star' }, false)
  assert.deepEqual(place(b, { op: 'show', id: 'piece-2' }), b)
  assert.deepEqual(place(b, { op: 'undo' }), empty())
  assert.deepEqual(apply(empty(), { op: 'undo' }, true).answer, { ok: false, why: 'nothing_to_undo' })
})

test('the last ten wishes fit within 400 kB, discarding oldest boards first', () => {
  let state = empty()
  for (let i = 0; i < 15; i++) state = place(state, { shape: 'star' })
  assert.equal(state.before.length, 10)
  assert.equal(state.before[0]!.lines.length, 5)
  const path = Array.from({ length: 80 }, (_, i) => [i / 3, i / 7, i / 9])
  for (let i = 0; i < 24; i++) state = place(state, { shape: 'tube', path })
  assert.ok(state.before.length > 0 && state.before.length < 10)
  assert.equal(state.before.at(-1)!.lines.length, state.board.lines.length - 1)
  assert.ok(Buffer.byteLength(JSON.stringify(state)) <= 400_000)
})

test('old pieces, rows and everything on them can go, leaving free shapes', async () => {
  const { openHouse } = await import('../rules/index.ts')
  const sample = JSON.parse(readFileSync(new URL('../rules/example-house.json', import.meta.url), 'utf8'))
  const house = openHouse()
  house.apply(sample.orders, sample.wish)
  house.look('left')
  const legacy = house.state()
  const s = open(legacy)
  assert.equal(s.sees, 'left')
  assert.deepEqual(s.board.old, legacy.pieces)
  assert.equal(count(s.board), 18)
  assert.deepEqual(open(s), s)
  const scene = place(s, { id: 'moon', shape: 'ball', at: [1, 40, 2], turn: 30, size: 9 })
  const description = describe(scene.board).split('\n').map(line => JSON.parse(line))
  assert.equal(description.length, 12)
  const row = description.filter(l => l.id === 'ridge-gumdrops')
  assert.equal(row.length, 1)
  assert.equal(row[0].old, true)
  assert.equal(row[0].at.length, 3)
  assert.deepEqual(description.at(-1), { id: 'moon', shape: 'ball', of: 'gingerbread', at: [1, 40, 2], turn: 30, size: 9 })
  const take = (id: string) => place(scene, { op: 'remove', id })
  assert.equal(count(take('ridge-gumdrops.1').board), 18)
  assert.equal(count(take('ridge-gumdrops').board), 11)
  const left = take('left')
  assert.equal(count(left.board), 9)
  assert.equal(left.board.lines[0]!.id, 'moon')
  assert.deepEqual(place(left, { op: 'undo' }).board, scene.board)
  assert.deepEqual(read('{"op":"change","id":"front","color":"red"}', scene.board),
    { ok: false, why: 'no_such_id', id: 'front' })
  assert.equal(count(s.board), 18)
})

test('read, apply and expand 60 lines into 800 things in under 50 ms', t => {
  const lines = Array.from({ length: 60 }, (_, i) => JSON.stringify({
    id: 'sweets-' + i, shape: 'gumdrop', many: { ring: i < 20 ? 14 : 13, rock: 10 }, at: [0, i, 0],
  }))
  let state = empty()
  const start = performance.now()
  for (const line of lines) {
    const r = read(line, state.board)
    assert.ok(r.ok)
    state = apply(state, r.op, !state.before.length).state
  }
  const things = state.board.lines.flatMap(l => expand(l.body, state.board))
  const ms = performance.now() - start
  t.diagnostic(`${things.length} things in ${ms.toFixed(2)} ms`)
  assert.equal(things.length, 800)
  assert.ok(ms < 50, String(ms))
})
