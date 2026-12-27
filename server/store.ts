import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { haiku, sol } from '../agent/connectors.ts'
import type { Exchange } from '../agent/santa.ts'
import type { State } from '../rules/types.ts'
import type { VillageOne, VillagePage } from './wire.ts'

const pacific = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' })
const dollar = 1_000_000_000
const dayMs = 86_400_000
export type Saved = { id: string; rev: number; state: State; history: Exchange[]; wish: number }
const summary = 'id,name,by,at,pieces'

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
      CREATE TABLE IF NOT EXISTS reports(id TEXT, address TEXT, PRIMARY KEY(id,address));
      CREATE TABLE IF NOT EXISTS activity(address TEXT, kind TEXT, at INTEGER, day TEXT);
      CREATE INDEX IF NOT EXISTS visitor ON activity(address,kind,at);
      CREATE TABLE IF NOT EXISTS calls(day TEXT, model TEXT, cost INTEGER);
      CREATE TABLE IF NOT EXISTS audio(seconds REAL);
    `)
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

  private cleanup(now: number) {
    if (now < this.nextCleanup) return
    this.db.prepare('DELETE FROM activity WHERE at < ?').run(now - 2 * dayMs)
    // The village keeps its own snapshot, separate from the guest's private copy.
    this.db.prepare('DELETE FROM houses WHERE touched < ?').run(now - 60 * dayMs)
    this.nextCleanup = now + dayMs
  }

  day() { return pacific.format(this.now()) }

  model(cheap = false) {
    const day = this.day()
    const { total, today } = this.db.prepare(`SELECT total(cost) + round((SELECT total(seconds) FROM audio) * 0.0043 * ${dollar} / 60) total,
      total(cost) FILTER (WHERE day=? AND model=?) today FROM calls`).get(day, sol)!
    if (Number(total) >= (day < '2027-01-02' ? 16 : 24) * dollar) return null
    return cheap || Number(today) >= 1.5 * dollar ? haiku : sol
  }

  reserve(model: string) {
    if (this.model(model === haiku) !== model) return null
    const estimate = model === sol ? 0.03 : 0.005
    const { lastInsertRowid } = this.db.prepare('INSERT INTO calls VALUES(?,?,?)')
      .run(this.day(), model, estimate * dollar)
    return (cost: number) => {
      this.db.prepare('UPDATE calls SET cost=? WHERE rowid=?').run(Math.round(cost * dollar), lastInsertRowid)
    }
  }

  // Low-rate Opus may contain much more than the page's 30 seconds.
  recording(bytes: number) {
    const reserve = Math.max(30, bytes / 750)
    const used = this.db.prepare('SELECT total(seconds) used FROM audio').get()!
    if (!this.model() || Number(used.used) + reserve > 36_000) return null
    const { lastInsertRowid } = this.db.prepare('INSERT INTO audio VALUES(?)').run(reserve)
    return (seconds: number) => {
      if (Number.isFinite(seconds) && seconds >= 0)
        this.db.prepare('UPDATE audio SET seconds=? WHERE rowid=?').run(seconds, lastInsertRowid)
    }
  }

  admit(address: string, kind: 'turn' | 'house' | 'post' | 'report') {
    const now = this.now()
    this.cleanup(now)
    const day = this.day()
    const { hour, today } = this.db.prepare(`SELECT count(*) FILTER (WHERE at>?) hour,
      count(*) FILTER (WHERE day=?) today FROM activity WHERE address=? AND kind=?`).get(now - 3600000, day, address, kind)!
    // A family, an office or a school can share one address. The money has its own limits.
    const limit = { turn: 60, house: 20, post: 10, report: 20 }[kind]
    if (Number(hour) >= limit || (kind === 'turn' && Number(today) >= 300)) return false
    this.db.prepare('INSERT INTO activity VALUES(?,?,?,?)').run(address, kind, now, day)
    return true
  }

  create(guest: string, state: State) {
    const house: Saved = { id: randomUUID(), rev: 0, state, history: [], wish: state.wishes.at(-1)?.wish ?? 0 }
    this.db.prepare('INSERT INTO houses(id,guest,data,touched) VALUES(?,?,?,?)').run(house.id, guest, JSON.stringify(house), this.now())
    return house
  }

  house(id: string, guest: string): Saved | undefined {
    const row = this.db.prepare('UPDATE houses SET touched=? WHERE id=? AND guest=? RETURNING data').get(this.now(), id, guest)
    return row && JSON.parse(String(row.data))
  }

  save(house: Saved) {
    this.db.prepare('UPDATE houses SET data=?, touched=? WHERE id=?').run(JSON.stringify(house), this.now(), house.id)
  }

  published(source: string) {
    return !!this.db.prepare('SELECT 1 FROM village WHERE source=?').get(source)
  }

  publish(state: State, name: string, by: string, source: string): VillageOne {
    const id = randomUUID(), at = new Date(this.now()).toISOString(), pieces = state.pieces.length
    this.db.prepare('INSERT INTO village(id,name,by,at,pieces,state,source) VALUES(?,?,?,?,?,?,?)')
      .run(id, name, by, at, pieces, JSON.stringify(state), source)
    return { id, name, by, at, pieces, state }
  }

  village(id: string): VillageOne | undefined {
    const row = this.db.prepare(`SELECT ${summary},state FROM village WHERE id=? AND NOT hidden`).get(id)
    if (row) return { ...row, state: JSON.parse(String(row.state)) } as VillageOne
  }

  page(after: string | null): VillagePage {
    const houses = this.db.prepare(`SELECT ${summary} FROM village
      WHERE NOT hidden AND (? IS NULL OR rowid < (SELECT rowid FROM village WHERE id=?))
      ORDER BY rowid DESC LIMIT 21`).all(after, after) as unknown as VillagePage['houses']
    if (houses.length <= 20) return { houses }
    return { houses: houses.slice(0, 20), next: houses[19]!.id }
  }

  report(id: string, address: string) {
    this.db.prepare('INSERT OR IGNORE INTO reports VALUES(?,?)').run(id, address)
    this.db.prepare(`UPDATE village SET hidden=1 WHERE id=? AND NOT ours
      AND (SELECT count(*) FROM reports WHERE id=?)>=3`).run(id, id)
  }
}
