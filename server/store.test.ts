import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { haiku, opus, sol } from '../agent/connectors.ts'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { empty } from '../sculpt/index.ts'
import { Store } from './store.ts'

const day = 86_400_000

test('admission cleans activity older than two days at most once a day', t => {
  let now = 0
  const store = new Store(':memory:', () => now)
  t.after(() => store.db.close())
  const visits = () => store.db.prepare('SELECT at FROM activity ORDER BY at').all().map(row => row.at)
  store.admit('a', 'turn')
  now = 1
  store.admit('a', 'turn')
  now += 2 * day
  store.admit('a', 'turn')
  assert.deepEqual(visits(), [1, now])
  now++
  store.admit('a', 'turn')
  assert.deepEqual(visits(), [1, now - 1, now])
  now += day - 1
  store.admit('a', 'turn')
  assert.deepEqual(visits(), [now - day, now - day + 1, now])
})

test('private houses expire after 60 days without an owner read or save', t => {
  let now = 0
  const store = new Store(':memory:', () => now)
  t.after(() => store.db.close())
  const state = empty()
  const idle = store.create('guest', state)
  const read = store.create('guest', state)
  const edited = store.create('guest', state)
  const entry = store.publish(state, 'Snow', 'Baker', idle.id + ':0')
  store.db.exec("INSERT INTO calls(day,model,cost) VALUES('2026-12-26','test',42); INSERT INTO audio VALUES(15)")

  now = day
  assert.equal(store.house(idle.id, 'other'), undefined)
  assert.deepEqual(store.house(read.id, 'guest'), read)
  store.save(edited)
  now += 60 * day
  store.admit('a', 'house')
  assert.equal(store.house(idle.id, 'guest'), undefined)
  assert.deepEqual(store.house(read.id, 'guest'), read)
  assert.deepEqual(store.house(edited.id, 'guest'), edited)
  assert.deepEqual(store.village(entry.id), entry)
  assert.equal(store.db.prepare('SELECT cost FROM calls').get()?.cost, 42)
  assert.equal(store.db.prepare('SELECT seconds FROM audio').get()?.seconds, 15)
})

test('startup gives old houses the migration time only once and clears stale rows', t => {
  mkdirSync('.scratch', { recursive: true })
  const dir = mkdtempSync(join('.scratch', 'bakery-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const path = join(dir, 'bakery.sqlite')
  const old = new DatabaseSync(path)
  old.exec(`
    CREATE TABLE houses(id TEXT PRIMARY KEY, guest TEXT, data TEXT);
    INSERT INTO houses VALUES('old','guest','{"id":"old"}');
    CREATE TABLE activity(address TEXT, kind TEXT, at INTEGER, day TEXT);
    INSERT INTO activity VALUES('a','turn',0,'1970-01-01');
  `)
  old.close()

  let now = 100 * day
  const open = () => new Store(path, () => now)
  const migrated = open()
  assert.equal(migrated.db.prepare('SELECT touched FROM houses').get()?.touched, now)
  assert.equal(migrated.db.prepare('SELECT count(*) n FROM activity').get()?.n, 0)
  migrated.db.close()
  now += 60 * day
  const reopened = open()
  assert.equal(reopened.db.prepare('SELECT touched FROM houses').get()?.touched, now - 60 * day)
  reopened.db.close()
  now++
  const expired = open()
  assert.equal(expired.house('old', 'guest'), undefined)
  expired.db.close()
})

test('the last eight dollars, down to the last reservation, include calls still running', t => {
  const store = new Store(':memory:', () => Date.parse('2026-12-27T12:00:00Z'))
  t.after(() => store.db.close())
  store.db.exec("INSERT INTO calls(day,model,cost) VALUES('2026-12-27','openai/gpt-6.2-sol',16000000000)")
  assert.equal(store.model(), opus)
  const pay = store.reserve(opus, 'a')!
  assert.equal(store.model(), sol)
  assert.equal(store.reserve(opus, 'a'), null)
  assert.equal(store.db.prepare('SELECT cost FROM calls WHERE model=?').get(opus)?.cost, 500_000_000)
  pay(0.09)
  assert.equal(store.db.prepare('SELECT cost FROM calls WHERE model=?').get(opus)?.cost, 90_000_000)
  store.db.exec("INSERT INTO calls(day,model,cost) VALUES('2026-12-27','prior',7760000000)")
  assert.equal(store.model(), sol)
  const last = store.reserve(sol, 'a')!
  assert.equal(store.model(), null)
  assert.equal(store.reserve(sol, 'a'), null)
  assert.equal(store.reserve(haiku, 'a'), null)
  assert.equal(store.recording(100), null)
  last(0.03)
  assert.equal(store.model(), null)
  assert.equal(store.model('a', true), haiku)
})

test('the save budget drops the oldest boards first and leaves a full board intact', t => {
  const store = new Store(':memory:')
  t.after(() => store.db.close())
  const saved = store.create('guest', empty())
  function largeBoard(label: string) {
    const board = empty().board
    for (let i = 0; i < 100; i++) board.lines.push({ id: label + i, body: {
      shape: 'tube', of: 'icing', at: [0, 0, 0], turn: [0, 0, 0],
      path: Array.from({ length: 80 }, (_, j) => [i / 10, j / 10, 0]),
    } })
    return board
  }
  saved.state.board = largeBoard('now')
  saved.state.before = Array.from({ length: 10 }, (_, i) => largeBoard('wish-' + i + '-'))
  assert.ok(Buffer.byteLength(JSON.stringify(saved.state)) > 400_000)
  assert.equal(store.save(saved), true)
  const kept = store.house(saved.id, 'guest')!.state
  assert.ok(Buffer.byteLength(JSON.stringify(kept)) <= 400_000)
  assert.ok(kept.before.length > 0 && kept.before.length < 10)
  assert.equal(kept.before.at(-1)!.lines[0]!.id, 'wish-9-0')
  assert.deepEqual(kept.board, saved.state.board)
  saved.state.board.lines = Array(5).fill(saved.state.board.lines).flat()
  assert.equal(store.save(saved), false)
  assert.deepEqual(store.house(saved.id, 'guest')!.state, kept)
})

test('Opus reservations share six dollars a day and three per address', t => {
  let now = Date.parse('2026-12-27T12:00:00Z')
  const store = new Store(':memory:', () => now)
  t.after(() => store.db.close())
  for (const address of ['a', 'b']) {
    assert.equal(store.model(address), opus)
    for (let i = 0; i < 6; i++) assert.ok(store.reserve(opus, address))
    assert.equal(store.reserve(opus, address), null)
    assert.equal(store.model(address), sol)
    store.reserve(sol, address)!(0.01)
  }
  assert.equal(store.model('e'), sol)
  assert.equal(store.reserve(opus, 'e'), null)
  now += day
  assert.equal(store.model('a'), opus)
  store.reserve(opus, 'a')!(2.76)
  assert.equal(store.model('a'), sol)
  assert.equal(store.model('b'), opus)
  now += 3 * day
  store.admit('a', 'turn')
  assert.equal(store.db.prepare('SELECT count(*) n FROM call_addresses').get()?.n, 0)
  assert.equal(store.db.prepare('SELECT sum(cost) n FROM calls').get()?.n, 8_780_000_000)
})

test('legacy calls keep their cost and count toward the shared Opus limit', t => {
  mkdirSync('.scratch', { recursive: true })
  const dir = mkdtempSync(join('.scratch', 'old-calls-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'bakery.sqlite')
  const old = new DatabaseSync(file)
  old.exec('CREATE TABLE calls(day TEXT, model TEXT, cost INTEGER)')
  old.prepare('INSERT INTO calls VALUES(?,?,?)').run('2026-12-27', opus, 6_000_000_000)
  old.close()
  const store = new Store(file, () => Date.parse('2026-12-27T12:00:00Z'))
  t.after(() => store.db.close())
  assert.equal(store.model(), sol)
  assert.equal(store.db.prepare('SELECT cost FROM calls').get()?.cost, 6_000_000_000)
  assert.equal(store.db.prepare('SELECT count(*) n FROM call_addresses').get()?.n, 0)
})

for (const migrate of [false, true]) test('rollback accepts three call values ' + (migrate ? 'after migration' : 'on a new database'), t => {
  mkdirSync('.scratch', { recursive: true })
  const dir = mkdtempSync(join('.scratch', 'rollback-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'bakery.sqlite')
  if (migrate) {
    using db = new DatabaseSync(file)
    db.exec('CREATE TABLE calls(day TEXT, model TEXT, cost INTEGER, address TEXT)')
    db.prepare('INSERT INTO calls VALUES(?,?,?,?)').run('2026-12-27', opus, 3_000_000_000, 'a')
  }
  const open = () => new Store(file, () => Date.parse('2026-12-27T12:00:00Z'))
  const store = open()
  store.reserve(sol, 'b')!(0.03)
  store.db.close()
  {
    using old = new DatabaseSync(file)
    old.prepare('INSERT INTO calls VALUES(?,?,?)').run('2026-12-27', sol, 20_000_000)
  }
  const reopened = open()
  t.after(() => reopened.db.close())
  assert.equal(reopened.model('a'), migrate ? sol : opus)
  assert.equal(reopened.model('b'), opus)
  assert.equal(reopened.db.prepare('SELECT sum(cost) n FROM calls').get()?.n, migrate ? 3_050_000_000 : 50_000_000)
})

test('the four dollar share counts every model and holds money until settlement', t => {
  let now = Date.parse('2026-12-28T07:59:00Z')
  const store = new Store(':memory:', () => now)
  t.after(() => store.db.close())
  store.reserve(opus, 'a')!(2)
  store.reserve(sol, 'a')!(1.85)
  assert.equal(store.reserve(opus, 'a'), null)
  assert.equal(store.model('a'), sol)
  const settle = store.reserve(sol, 'a')!
  assert.equal(store.reserve(sol, 'a'), null)
  assert.ok(store.reserve(sol, 'b'))
  settle(0)
  store.reserve(haiku, 'a')!(0.001)
  assert.equal(store.reserve(sol, 'a'), null)
  now += 60_000
  assert.equal(store.model('a'), opus)
  assert.ok(store.reserve(opus, 'a'))
})

test('the privacy note accounts for addresses kept while the Sprite sleeps', t => {
  let now = 0
  const store = new Store(':memory:', () => now)
  t.after(() => store.db.close())
  store.admit('a', 'turn')
  store.reserve(sol, 'a')!(0.01)
  const addresses = () => store.db.prepare(`SELECT address FROM activity UNION ALL
    SELECT address FROM call_addresses`).all().map(row => row.address)
  now += 5 * day
  assert.deepEqual(addresses(), ['a', 'a'])
  store.admit('b', 'house')
  assert.deepEqual(addresses(), ['b'])
  const note = readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('## What Santa remembers')[1]!.split('##')[0]!
  assert.match(note, /sleep/i)
  assert.doesNotMatch(note, /up to three days/i)
})
