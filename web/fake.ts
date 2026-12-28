// Only the dev server and the tests use these recordings. The browser gets the same stream as at the bakery.
import { readFileSync, readdirSync } from 'node:fs'
import { apply, count, empty, read } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import type { HouseReply, SayLine, Trouble, VillageHouse, VillageOne } from '../server/wire.ts'

interface Kept extends HouseReply {
  stop: boolean
  look: boolean
  turn: Promise<void>
}

export interface FakeOptions {
  pace?: number
  fault?: (line: SayLine, n: number) => SayLine | false
  empty?: boolean
}

const builds = new URL('../fixtures/builds/', import.meta.url)
const files = readdirSync(builds).filter(file => file.endsWith('.txt')).sort().reverse()
const neighbours = [
  ['The Sugar Sea', 'Marta', 'whale'],
  ['The Taj Mahal', 'Idris and Bo', 'taj'],
  ['Tea for Two', 'Priya', 'teapot'],
  ['A Trip to the Moon', 'Jun', 'rocket'],
  ['The Night Watch', 'Noor', 'dragon'],
] as const

function fixture(words: string) {
  const wish = words.toLowerCase().replace('baba yaga', 'hut')
  const file = files.find(file => wish.includes(file.split('--')[0]!)) ?? 'whale--r2-opus-low.txt'
  const [speech, , ...lines] = readFileSync(new URL(file, builds), 'utf8').trim().split('\n')
  return { speech: speech!.replace(/[–—]/g, ', '), lines }
}

function recipe(state: State2, words?: string) {
  function one(speech: string, op: object) {
    return { speech, lines: [JSON.stringify(op)] }
  }
  if (words === undefined) return one('I’ll just put a little shine on that.', { id: 'shine', shape: 'star', of: 'gold leaf', at: [-17, 27, 4], size: 4 })
  if (/undo|take it back/i.test(words)) return one('There we are, just as you had it.', { op: 'undo' })
  if (/clear|start over/i.test(words)) return one('A clean board it is.', { op: 'clear' })
  if (!count(state.board)) return fixture(words)
  if (/show|turn it|spin/i.test(words)) return one('Here, have a closer look.', { op: 'show', id: state.board.lines[0]?.id })
  if (/snowman/i.test(words)) return one('I know just the spot for a snowman.', { id: 'snowman', shape: 'snowman', at: [-12, 0, 16] })
  if (/tree/i.test(words)) return one('I’ll plant a little forest.', { id: 'trees', shape: 'pine tree', at: [0, 0, -16], many: { grid: [3, 1, 1], step: [11, 0, 0] } })
  if (/chocolate/i.test(words)) return one('Let’s dip it in chocolate.', { op: 'change', id: state.board.lines[0]?.id, of: 'chocolate' })
  return one('I’ve saved you a whole bag of gumdrops.', { shape: 'gumdrop', many: { ring: 28, radius: 25 } })
}

function* think(house: Kept, words?: string): Generator<SayLine> {
  const { speech, lines } = recipe(house.state, words)
  let first = words !== undefined
  let added = 0, refused = 0
  if (first) yield { t: 'heard', text: words!, rev: house.rev }
  for (const text of speech.match(/\S+\s*/g) ?? []) {
    if (house.stop) break
    yield { t: 'say', text, rev: house.rev }
  }
  for (const raw of lines) {
    if (house.stop) break
    const order = read(raw, house.state.board)
    if (!order.ok) { refused++; continue }
    const { op } = order
    const { state, answer } = apply(house.state, op, first)
    if (!answer.ok) { refused++; continue }
    if (op.op !== 'show') {
      house.rev++
      first = false
    }
    if (op.op === 'add') added++
    house.state = state
    yield { t: 'part', rev: house.rev, op }
  }
  house.look = !house.stop && added >= 8
  yield { t: 'done', rev: house.rev, pieces: count(house.state.board), refused, open: true, look: house.look }
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
const sorry = (status: number, body: Trouble) => json(body, status)

// A board is immutable, so fresh test bakeries can share the same five village originals.
const originals = new Map<string, State2>()

export function createFake(options: FakeOptions = {}): (req: Request) => Promise<Response> {
  const pace = options.pace ?? 0
  const houses = new Map<string, Kept>()
  const village: VillageOne[] = []
  const reply = ({ id, rev, state }: Kept): HouseReply => ({ id, rev, state, open: true })
  const create = (state = empty()): Kept => ({
    id: `house-${houses.size + 1}`, rev: 0, state, open: true, stop: false, look: false, turn: Promise.resolve(),
  })
  const setOut = (name: string, by: string, state: State2): VillageHouse => {
    const tag = { id: `v-${village.length + 1}`, name, by, at: new Date().toISOString(), pieces: count(state.board) }
    village.unshift({ ...tag, state: { ...state, before: [] } })
    return tag
  }
  if (!options.empty) for (const [name, by, wish] of [...neighbours].reverse()) {
    if (!originals.has(wish)) {
      const house = create()
      Array.from(think(house, wish))
      originals.set(wish, house.state)
    }
    setOut(name, by, originals.get(wish)!)
  }

  function talk(house: Kept, words?: string): Response {
    const before = house.turn
    let free = () => {}
    house.turn = new Promise((r) => (free = r))
    const encoder = new TextEncoder()
    let gone = false
    const body = new ReadableStream<Uint8Array>({
      async start(out) {
        try {
          await before
          house.stop = house.look = false
          let n = 0
          for (const made of think(house, words)) {
            if (gone) return
            const line = options.fault ? options.fault(made, n++) : made
            if (!line) return
            out.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
            if (pace && line.t !== 'done') await new Promise(r => setTimeout(r, line.t === 'heard' ? pace * 8 : line.t === 'part' ? pace * 5 : pace))
          }
        } finally {
          free()
          if (!gone) out.close()
        }
      },
      cancel() {
        gone = true
      },
    })
    return new Response(body, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } })
  }

  return async (req) => {
    const [, , what, id, verb] = new URL(req.url).pathname.split('/')
    const lost = () => sorry(404, { error: 'not_found', line: 'I’ve looked in every cupboard and I can’t find that anywhere.' })
    if (what === 'houses') {
      if (!id) {
        const { from } = await req.json() as { from?: string }
        const neighbour = village.find(v => v.id === from)
        if (from && !neighbour) return lost()
        const house = create(neighbour?.state)
        houses.set(house.id, house)
        return json(reply(house))
      }
      const house = houses.get(id)
      if (!house) return lost()
      if (!verb) return json(reply(house))
      if (verb === 'stop') {
        house.stop = true
        return json({ ok: true })
      }
      if (verb === 'look') {
        const { rev, picture } = await req.json() as { rev: number; picture: string }
        if (!house.look || rev !== house.rev || !picture || picture.length > 400_000) {
          return sorry(400, { error: 'bad_request', line: 'I’ve already had a look.' })
        }
        house.look = false
        return talk(house)
      }
      if (req.headers.get('content-type')?.startsWith('audio/')) {
        if (!(await req.arrayBuffer()).byteLength) return sorry(400, { error: 'bad_request', line: 'That came through without a sound.' })
        return talk(house, count(house.state.board) ? 'A snowman, please.' : 'A whale with a village on its back')
      }
      return talk(house, (await req.json() as { text: string }).text)
    }
    if (what === 'village') {
      if (verb) return lost()
      if (id) {
        const one = village.find(v => v.id === id)
        return one ? json(one) : lost()
      }
      if (req.method === 'POST') {
        const { house, name, by } = await req.json() as { house: string; name: string; by: string }
        const kept = houses.get(house)
        return kept ? json({ ...setOut(name, by, kept.state), changed: [] }) : lost()
      }
      return json({ houses: village.map(({ state: _, ...short }) => short) })
    }
    return lost()
  }
}
