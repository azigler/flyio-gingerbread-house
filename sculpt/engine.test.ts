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
  // The best of five: another program on the machine can slow down one run, and never speeds one up.
  let ms = Infinity
  let things: ReturnType<typeof expand> = []
  for (let run = 0; run < 5; run++) {
    let state = empty()
    const start = performance.now()
    for (const line of lines) {
      const r = read(line, state.board)
      assert.ok(r.ok)
      state = apply(state, r.op, !state.before.length).state
    }
    things = state.board.lines.flatMap(l => expand(l.body, state.board))
    ms = Math.min(ms, performance.now() - start)
  }
  t.diagnostic(`${things.length} things in ${ms.toFixed(2)} ms`)
  assert.equal(things.length, 800)
  assert.ok(ms < 50, String(ms))
})

test('untrusted text, huge numbers and lists stay bounded', t => {
  const board = empty().board
  const malformed = [
    'null', '[]', '{"id":"x","shape":"ball","size":NaN}',
    '{"shape":"tube","path":' + '['.repeat(5000) + '0' + ']'.repeat(5000) + '}',
    JSON.stringify({ shape: 'cutout', outline: Array(10000).fill([1, 2]) }),
    JSON.stringify({ shape: 'tube', path: Array(81).fill([0, 1, 2]) }),
    '{"shape":"constructor"}', '{"shape":"__proto__"}',
  ]
  for (const text of malformed) assert.deepEqual(read(text, board), { ok: false, why: 'unreadable' })
  const huge = body({ shape: 'box', size: 1e300, glow: 1e300, sides: 1e300, turn: 1e300,
    many: { ring: 1e300, grow: 1e300, radius: 0, rock: 1e300 } })
  assert.ok('shape' in huge && huge.glow === 1 && huge.sides! <= 80)
  assert.equal(huge.many!.ring, 200)
  assert.ok(expand(huge, board).every(t => t.matrix.every(Number.isFinite)))
  assert.equal(expand(body({ shape: 'box', size: 'NaN', many: { grid: [200, 200, 200], step: [0, 0, 0] } }), board).length, 200)
  const path = Array.from({ length: 80 }, (_, i) => [Math.sin(i), i / 3, 0])
  const text = JSON.stringify({ shape: 'ball', many: { along: path, count: 200 } })
  const start = performance.now()
  const r = read(text, board)
  assert.ok(r.ok)
  const answer = apply(empty(), r.op, true).answer
  t.diagnostic(`80 points, 200 copies in ${(performance.now() - start).toFixed(2)} ms`)
  assert.ok(answer.ok && answer.pieces === 200)
})

function refuses(state: State2, fields: unknown, why: string) {
  const r = apply(state, parse(fields, state), true)
  assert.ok(!r.answer.ok)
  assert.equal(r.answer.why, why)
  assert.equal(r.state, state)
}

test('part and line names are data, including constructor and __proto__', () => {
  for (const name of ['constructor', '__proto__']) {
    refuses(empty(), { use: name }, 'no_such_part')
    const s = place(empty(), { make: name, shape: 'box' })
    const line = place(s, { id: name, use: name })
    assert.equal(count(line.board), 1)
    assert.equal(Object.getPrototypeOf(line.board.makes), Object.prototype)
    assert.deepEqual(place(line, { op: 'remove', id: name }).board, s.board)
  }
  const r = read('{"shape":"star","__proto__":{"use":"fake"},"constructor":{}}', empty().board)
  assert.deepEqual(r, { ok: true, op: parse({ shape: 'star' }) })
})

test('four part levels work. A cycle, a fifth level or a huge product fails before expansion', t => {
  let s = place(empty(), { make: 'a', shape: 'cone' })
  s = place(s, { make: 'b', use: 'a' })
  refuses(s, { make: 'a', use: 'b' }, 'no_such_part')
  s = place(s, { make: 'c', use: 'b' })
  s = place(s, { make: 'd', use: 'c' })
  assert.equal(count(place(s, { use: 'd' }).board), 1)
  refuses(s, { make: 'e', use: 'd' }, 'no_such_part')
  const loop = body({ use: 'loop' })
  assert.deepEqual(expand(loop, { makes: { loop: [loop] } }), [])
  const many = { ring: 200, radius: 0 }
  const base = place(empty(), { make: 'a', shape: 'star', many })
  refuses(base, { make: 'b', use: 'a', many }, 'full')
  refuses(base, { use: 'a', many }, 'full')
  let visits = 0
  const leaf = body({ shape: 'ball', many })
  Object.defineProperty(leaf, 'at', { get() { visits++; return [0, 0, 0] } })
  const child = body({ use: 'a', many })
  const root = body({ use: 'b', many })
  const graph = { makes: { a: [leaf], b: [child] } }
  const start = performance.now()
  assert.deepEqual(expand(root, graph), [])
  t.diagnostic(`200 x 200 x 200 refused in ${(performance.now() - start).toFixed(3)} ms`)
  assert.equal(visits, 0)
  assert.equal(expand(leaf, graph).length, 200)
  assert.ok(visits > 0)
})

test('capacity applies to the whole board, including later additions to a part', () => {
  const base = place(empty(), { make: 'a', shape: 'star', many: { ring: 200, radius: 0 } })
  const full = place(base, { id: 'stars', use: 'a', many: { ring: 8 } })
  assert.equal(count(full.board), 1600)
  refuses(full, { shape: 'star' }, 'full')
  refuses(full, { make: 'a', shape: 'ball' }, 'full')
  assert.equal(count(place(full, { id: 'stars', shape: 'star' }).board), 1)
  refuses(full, { op: 'remove', id: 'missing' }, 'no_such_id')
})

function rounded(ns: number[]) {
  return ns.map(n => Math.round(n * 1e6) / 1e6 || 0)
}

test('turns use the center of a sized shape and the origin of a path or part', () => {
  const turn = [90, 90, 0]
  const matrix = (fields: unknown) => rounded(expand(body(fields), empty().board)[0]!.matrix)
  assert.deepEqual(matrix({ shape: 'box', size: [2, 4, 2], turn }),
    [0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, -2, 2, 0, 1])
  assert.deepEqual(matrix({ shape: 'tube', path: [[0, 0, 0], [0, 4, 0]], turn }).slice(12), [0, 0, 0, 1])
  const s = place(empty(), { make: 'pair', shape: 'box', at: [0, 0, 3], many: { mirror: 'z' } })
  const line = body({ use: 'pair', at: [0, 2, 0], many: { ring: 2, from: 90, radius: 0 }, scale: 2 })
  const pair = expand(line, s.board)
  assert.deepEqual(pair.map(t => t.copy), [0, 0, 1, 1])
  assert.deepEqual(pair.map(t => rounded(t.matrix.slice(12, 15))), [[6, 2, 0], [-6, 2, 0], [-6, 2, 0], [6, 2, 0]])
})

test('copy spacing, growth, mirrors and deterministic rocking', () => {
  const places = (many: unknown) => expand(body({ shape: 'star', many }), empty().board)
    .map(t => rounded(t.matrix.slice(12, 15)))
  assert.deepEqual(places({ ring: 3, arc: 180 }), [[0, 0, 10], [10, 0, 0], [0, 0, -10]])
  assert.deepEqual(places({ spiral: 3, rise: 8, to: 0 }), [[0, 0, 10], [0, 4, -5], [0, 8, 0]])
  assert.deepEqual(places({ grid: [2, 1, 2], step: [4, 5, 6] }), [[-2, 0, -3], [2, 0, -3], [-2, 0, 3], [2, 0, 3]])
  assert.deepEqual(places({ spots: [[1, 2, 3]], mirror: 'xz' }), [[1, 2, 3], [-1, 2, 3], [1, 2, -3], [-1, 2, -3]])
  assert.deepEqual(places({ along: [[1, 0, 0], [1, 0, 0], [2, 0, 0], [2, 5, 0]], count: 3 }),
    [[1, 0, 0], [2, 2, 0], [2, 5, 0]])
  const fields = { shape: 'star', many: { grid: [3, 1, 1], grow: .5, rock: 30 } }
  const s = place(place(empty(), fields), fields)
  const lines = s.board.lines.map(l => expand(l.body, s.board))
  assert.deepEqual(lines[0]!.map(t => t.matrix[5]), [1, .5, .25])
  assert.notEqual(lines[0]![0]!.matrix[0], lines[0]![1]!.matrix[0]!*2)
  assert.notDeepEqual(lines[0], lines[1])
  const saved = open(JSON.parse(JSON.stringify(s)))
  assert.deepEqual(saved.board.lines.map(l => expand(l.body, saved.board)), lines)
})

test('copies outside the world leave. Low feet come inside the board', () => {
  const spots = [[32, 0, 0], [32, 2, 0], [35, 0, 0], [0, 69, 0], [0, 68, 0]]
  const b = body({ shape: 'box', many: { spots } })
  const things = expand(b, empty().board)
  assert.deepEqual(things.map(t => t.copy), [0, 1, 4])
  assert.deepEqual(things.map(t => t.matrix.slice(12, 15)), [[28, 0, 0], [32, 2, 0], [0, 68, 0]])
  refuses(empty(), { shape: 'ball', at: [30, 0, 30] }, 'outside')
})

test('wire damage leaves the state intact and turns have stable precision', () => {
  const s = place(empty(), { shape: 'ball' })
  for (const op of [null, { op: 'add' }, { op: 'unknown', id: 'other', body: s.board.lines[0]!.body }]) {
    const result = apply(s, op as Op, true)
    assert.equal(result.state, s)
    assert.ok(!result.answer.ok && result.answer.why === 'unreadable')
  }
  const b = body({ shape: 'box', turn: 45 })
  assert.equal(expand(b, s.board)[0]!.matrix[0], .707106781)
})

test('cutouts keep only holes with three distinct points after clamping', () => {
  const valid = [[1, 1], [3, 1], [3, 3], [1, 1]]
  const cut = body({
    shape: 'cutout', outline: [[0, 0], [5, 0], [5, 5], [0, 5]],
    holes: [Array(72).fill([1, 1]), [[1, 1], [1, 2], [1, 1]], [[101, 0], [102, 0], [2, 2]], valid],
  })
  assert('holes' in cut)
  assert.deepEqual(cut.holes, [valid])
})
