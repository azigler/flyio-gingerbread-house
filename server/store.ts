import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { haiku, opus, sol, type Model } from '../agent/connectors.ts'
import type { Exchange } from '../agent/santa.ts'
import { count, open } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import type { VillageOne, VillagePage } from './wire.ts'

const pacific = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' })
const dollar = 1_000_000_000
const prices = { [opus]: 0.50 * dollar, [sol]: 0.15 * dollar, [haiku]: 0.005 * dollar }
const remaining = `(SELECT ${24 * dollar} - total(cost) FROM calls)
  - (SELECT round(total(seconds) * 0.0043 * ${dollar} / 60) FROM audio)`
const share = `(SELECT total(cost) + ${prices[opus]} <= ${6 * dollar}
  AND total(cost) FILTER (WHERE address = $address) + ${prices[opus]} <= ${3 * dollar}
  FROM calls LEFT JOIN call_addresses ON call_id = calls.rowid WHERE day = $day AND model = '${opus}')`
const dayMs = 86_400_000
export type Saved = { id: string; rev: number; state: State2; history: Exchange[]; look?: Model }
const summary = 'id,name,by,at,pieces'

// Keep the current board intact. Only whole undo steps may be dropped.
function fit(state: State2) {
  while (Buffer.byteLength(JSON.stringify(state)) > 400_000) {
    if (!state.before.length) return
    state = { ...state, before: state.before.slice(1) }
  }
  return state
}

export class Store {
  db: DatabaseSync
  now: () => number
  private nextCleanup = -Infinity
  constructor(path: string, now = Date.now) {
    this.now = now
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS houses(id TEXT PRIMARY KEY, guest TEXT, data TEXT, touched INTEGER);
      CREATE TABLE IF NOT EXISTS village(id TEXT UNIQUE, name TEXT, by TEXT, at TEXT, pieces INTEGER,
        state TEXT, ours INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS activity(address TEXT, kind TEXT, at INTEGER, day TEXT);
      CREATE INDEX IF NOT EXISTS visitor ON activity(address,kind,at);
      CREATE TABLE IF NOT EXISTS calls(day TEXT, model TEXT, cost INTEGER);
      CREATE TABLE IF NOT EXISTS call_addresses(call_id INTEGER PRIMARY KEY, address TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audio(seconds REAL);
    `)
    // Older releases insert three values without naming columns.
    if (this.db.prepare("SELECT 1 FROM pragma_table_info('calls') WHERE name='address'").get())
      this.write(() => this.db.exec(`
        INSERT INTO call_addresses SELECT rowid,address FROM calls WHERE address IS NOT NULL;
        ALTER TABLE calls DROP COLUMN address;
      `))
    // Earlier village entries have no source revision. Keep them visible.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('village') WHERE name='source'").get())
      this.db.exec('ALTER TABLE village ADD COLUMN source TEXT')
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS village_source ON village(source)')
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('houses') WHERE name='touched'").get())
      this.db.exec('ALTER TABLE houses ADD COLUMN touched INTEGER')
    const start = this.now()
    this.db.prepare('UPDATE houses SET touched=? WHERE touched IS NULL').run(start)
    this.cleanup(start)
  }

  private write<T>(run: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = run()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  private cleanup(now: number) {
    if (now < this.nextCleanup) return
    this.db.prepare('DELETE FROM activity WHERE at < ?').run(now - 2 * dayMs)
    this.db.prepare('DELETE FROM call_addresses WHERE call_id IN (SELECT rowid FROM calls WHERE day <= ?)')
      .run(pacific.format(now - 2 * dayMs))
    // The village keeps its own snapshot, separate from the guest's private copy.
    this.db.prepare('DELETE FROM houses WHERE touched < ?').run(now - 60 * dayMs)
    this.nextCleanup = now + dayMs
  }

  day() { return pacific.format(this.now()) }

  limited(address: string, model: Model = sol, day = this.day()) {
    // Name checks may still run. Their cost counts toward the next wish.
    if (model === haiku) return false
    if (model === opus && !this.db.prepare(`SELECT ${share} AS available`).get({ address, day })!.available) return true
    const row = this.db.prepare(`SELECT total(cost) AS spent FROM call_addresses
      JOIN calls ON calls.rowid = call_id WHERE address = ? AND day = ?`).get(address, day)!
    return Number(row.spent) + prices[model] > 4 * dollar
  }

  model(address = '', names = false): Model | null {
    const left = Number(this.db.prepare(`SELECT ${remaining} AS left`).get()!.left)
    if (names) return left >= prices[haiku] ? haiku : null
    if (left >= 8 * dollar && !this.limited(address, opus)) return opus
    return left >= prices[sol] ? sol : null
  }

  reserve(model: Model, address: string) {
    const price = prices[model]
    const row = this.write(() => {
      const day = this.day()
      if (this.limited(address, model, day)) return
      const row = this.db.prepare(`INSERT INTO calls(day,model,cost)
        SELECT ?,?,? WHERE ${remaining} >= ? RETURNING rowid`)
        .get(day, model, price, model === opus ? 8 * dollar : price)
      if (row) this.db.prepare('INSERT INTO call_addresses VALUES(?,?)').run(row.rowid!, address)
      return row
    })
    if (!row) return null
    return (cost: number) => {
      this.db.prepare('UPDATE calls SET cost=? WHERE rowid=?').run(Math.round(cost * dollar), row.rowid!)
    }
  }

  // Low-rate Opus may contain much more than the page's 30 seconds.
  recording(bytes: number) {
    const reserve = Math.max(30, bytes / 750)
    const row = this.db.prepare(`INSERT INTO audio SELECT ? WHERE (SELECT total(seconds) FROM audio) + ? <= 36000
      AND ${remaining} >= ? RETURNING rowid`).get(reserve, reserve, prices[sol] + Math.ceil(reserve * 0.0043 * dollar / 60))
    if (!row) return null
    return (seconds: number) => {
      if (Number.isFinite(seconds) && seconds >= 0)
        this.db.prepare('UPDATE audio SET seconds=? WHERE rowid=?').run(seconds, row.rowid!)
    }
  }

  admit(address: string, kind: 'turn' | 'house' | 'post') {
    const now = this.now()
    this.cleanup(now)
    const day = this.day()
    const { hour, today } = this.db.prepare(`SELECT count(*) FILTER (WHERE at>?) hour,
      count(*) FILTER (WHERE day=?) today FROM activity WHERE address=? AND kind=?`).get(now - 3600000, day, address, kind)!
    // A family, an office or a school can share one address. The money has its own limits.
    const limit = { turn: 60, house: 20, post: 10 }[kind]
    if (Number(hour) >= limit || (kind === 'turn' && Number(today) >= 300)) return false
    this.db.prepare('INSERT INTO activity VALUES(?,?,?,?)').run(address, kind, now, day)
    return true
  }

  create(guest: string, initial: State2) {
    const state = fit(initial)
    if (!state) throw Error('Board too large')
    const house: Saved = { id: randomUUID(), rev: 0, state, history: [] }
    this.db.prepare('INSERT INTO houses(id,guest,data,touched) VALUES(?,?,?,?)').run(house.id, guest, JSON.stringify(house), this.now())
    return house
  }

  house(id: string, guest: string): Saved | undefined {
    const row = this.db.prepare('UPDATE houses SET touched=? WHERE id=? AND guest=? RETURNING data').get(this.now(), id, guest)
    if (!row) return
    const saved = JSON.parse(String(row.data))
    return { ...saved, state: open(saved.state) }
  }

  save(house: Saved) {
    const state = fit(house.state)
    if (!state) return false
    house.state = state
    this.db.prepare('UPDATE houses SET data=?, touched=? WHERE id=?').run(JSON.stringify(house), this.now(), house.id)
    return true
  }

  published(source: string) {
    return !!this.db.prepare('SELECT 1 FROM village WHERE source=?').get(source)
  }

  publish(sourceState: State2, name: string, by: string, source: string): VillageOne {
    const state = fit({ ...sourceState, before: [] })
    if (!state) throw Error('Board too large')
    const id = randomUUID(), at = new Date(this.now()).toISOString(), pieces = count(state.board)
    this.db.prepare('INSERT INTO village(id,name,by,at,pieces,state,source) VALUES(?,?,?,?,?,?,?)')
      .run(id, name, by, at, pieces, JSON.stringify(state), source)
    return { id, name, by, at, pieces, state }
  }

  village(id: string): VillageOne | undefined {
    const row = this.db.prepare(`SELECT ${summary},state FROM village WHERE id=? AND NOT hidden`).get(id)
    if (row) return { ...row, state: open(JSON.parse(String(row.state))) } as VillageOne
  }

  page(after: string | null): VillagePage {
    const houses = this.db.prepare(`SELECT ${summary} FROM village
      WHERE NOT hidden AND (? IS NULL OR rowid < (SELECT rowid FROM village WHERE id=?))
      ORDER BY rowid DESC LIMIT 21`).all(after, after) as unknown as VillagePage['houses']
    if (houses.length <= 20) return { houses }
    return { houses: houses.slice(0, 20), next: houses[19]!.id }
  }
}
