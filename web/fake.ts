// A bakery that answers like the server, so that the page works alone. It thinks nothing: it looks for words.
// `npm run dev` puts it behind /api; the tests call it straight. It never goes into the build.
import type { Answer, Order, Piece, Quat, Side, State, Vec3 } from '../rules/types.ts'
import type { HouseReply, SayLine, Trouble, VillageHouse, VillageOne } from '../server/wire.ts'
import example from '../rules/example-house.json' with { type: 'json' }

interface Kept {
  id: string
  rev: number
  wish: number
  pieces: Piece[]
  past: Piece[][]
  stop: boolean
  turn: Promise<void>
}

export interface FakeOptions {
  /** Milliseconds between two lines. */
  pace?: number
  /** Something may go wrong with a line: return false to break the stream there. */
  fault?: (line: SayLine, n: number) => SayLine | false
  empty?: boolean
}

const yaw = (deg: number): Quat => [0, Math.sin((-deg * Math.PI) / 360), 0, Math.cos((-deg * Math.PI) / 360)]
const times = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]

function piece(id: string, part: string, pos: Vec3, size: Vec3, turn = 0, on = 'board', side: Side = 'front', quat: Quat = yaw(turn)): Piece {
  return { id, part, on, face: 'top', pos, quat, size, side }
}

/** A whole house from a few numbers. */
export function cottage(w: number, d: number, wall: number, ridge: number, look: { roof: string; walls?: string; door?: string; windows?: string }): Piece[] {
  const walls = look.walls ?? 'plain wall'
  const lean = (Math.atan2(w / 2, ridge - wall) * 180) / Math.PI
  const slope = Math.hypot(w / 2, ridge - wall) + 2
  const drop = 2 * Math.cos((lean * Math.PI) / 180)
  const out = 2 * Math.sin((lean * Math.PI) / 180)
  const tilt: Quat = [Math.sin((-lean * Math.PI) / 360), 0, 0, Math.cos((-lean * Math.PI) / 360)]
  const windows = look.windows ?? 'sugar window'
  return [
    piece('front', 'gable wall', [0, 0, d / 2], [w, ridge, 1], 0),
    piece('back', 'gable wall', [0, 0, -d / 2], [w, ridge, 1], 180, 'board', 'back'),
    piece('left', walls, [-w / 2, 0, 0], [d, wall, 1], 90, 'board', 'left'),
    piece('right', walls, [w / 2, 0, 0], [d, wall, 1], 270, 'board', 'right'),
    piece('left-roof', look.roof, [-w / 2 - out, wall - drop, 0], [d + 2, slope, 1], 90, 'left', 'left', times(yaw(90), tilt)),
    piece('right-roof', look.roof, [w / 2 + out, wall - drop, 0], [d + 2, slope, 1], 270, 'right', 'right', times(yaw(270), tilt)),
    piece('front-door', look.door ?? 'arched door', [0, 0, d / 2 + 0.5], [w * 0.24, wall * 0.58, 1], 0, 'front'),
    piece('front-window-left', windows, [-w * 0.3, wall * 0.36, d / 2 + 0.5], [w * 0.17, wall * 0.32, 1], 0, 'front'),
    piece('front-window-right', windows, [w * 0.3, wall * 0.36, d / 2 + 0.5], [w * 0.17, wall * 0.32, 1], 0, 'front'),
    piece('front-window-top', 'round window', [0, wall * 1.02, d / 2 + 0.5], [w * 0.17, w * 0.17, 1], 0, 'front'),
    piece('right-window', windows, [w / 2 + 0.5, wall * 0.36, 0], [d * 0.24, wall * 0.34, 1], 270, 'right', 'right'),
  ]
}

const rowOf = (id: string, parts: string[], from: Vec3, to: Vec3, count: number, size: Vec3, turn = 0): Piece[] =>
  Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1)
    const pos = from.map((a, k) => a + ((to[k] ?? 0) - a) * t) as Vec3
    return { ...piece(`${id}.${i + 1}`, parts[i % parts.length] ?? 'marshmallow', pos, size, turn), row: id }
  })

const NEIGHBOURS: { name: string; by: string; pieces: Piece[] }[] = [
  {
    name: 'The Sleepy Reindeer',
    by: 'Marta',
    pieces: [
      ...cottage(24, 18, 14, 27, { roof: 'almond slices' }),
      ...rowOf('ridge', ['cherry gumdrop', 'lemon gumdrop', 'lime gumdrop'], [0, 27, 8], [0, 27, -8], 6, [2.2, 2, 2.2]),
      piece('tree', 'pine tree', [-18, 0, 8], [8, 14, 8]),
      ...rowOf('fence', ['pretzel fence'], [8, 0, 18], [18, 0, 14], 3, [5, 4, 1]),
    ],
  },
  {
    name: 'Lantern Point',
    by: 'Idris and Bo',
    pieces: [
      piece('tower', 'round tower', [0, 0, 0], [14, 30, 14]),
      piece('cap', 'waffle cone', [0, 30, 0], [17, 14, 17], 0, 'tower'),
      piece('tower-door', 'arched door', [0, 0, 6.8], [4.5, 8, 1], 0, 'tower'),
      piece('tower-window', 'round window', [0, 19, 6.8], [4, 4, 1], 0, 'tower'),
      piece('tower-window-low', 'round window', [0, 12, 6.8], [4, 4, 1], 0, 'tower'),
      piece('snowman', 'snowman', [13, 0, 10], [6, 10, 6]),
      piece('tree', 'snowy tree', [-14, 0, 4], [8, 13, 8]),
    ],
  },
  {
    name: 'Grandad’s Barn',
    by: 'Priya',
    pieces: [
      ...cottage(28, 20, 13, 23, { roof: 'wheat thatch', door: 'barn door' }),
      piece('tree', 'snowy tree', [20, 0, 8], [7, 12, 7]),
      piece('baker', 'ginger baker', [-9, 0, 17], [4, 6, 1.5]),
    ],
  },
  {
    name: 'The Last Cabin Before the Pole',
    by: 'Jun',
    pieces: [
      ...cottage(22, 20, 9, 29, { roof: 'chocolate squares', walls: 'pretzel logs' }),
      piece('snow', 'deep snow', [-6, 0, 16], [14, 2, 6]),
      piece('tree', 'pine tree', [18, 0, 6], [9, 16, 9]),
      piece('tree-2', 'snowy tree', [-18, 0, 4], [7, 12, 7]),
    ],
  },
  {
    name: 'Peppermint Post Office',
    by: 'Noor, 9',
    pieces: [
      ...cottage(20, 16, 17, 29, { roof: 'candy button tiles', windows: 'shuttered window' }),
      piece('mint', 'peppermint', [0, 21.5, 8.7], [3, 3, 1], 0, 'front'),
      piece('lamp', 'lamp post', [13, 0, 13], [3, 14, 3]),
      piece('mouse', 'mouse, red scarf', [-8, 0, 15], [3, 4.5, 3]),
    ],
  },
]

/** What he finds when a word fits. Places are on the board, around the house. */
const WISHES: { word: RegExp; says: string; pieces: () => Piece[] }[] = [
  { word: /snowm[ae]n/i, says: 'One snowman, coming up! I’ll give him a good spot out front so he can say hello to everybody.', pieces: () => [piece('snowman', 'snowman', [-14, 0, 16], [6, 10, 6])] },
  {
    word: /tree/i,
    says: 'Trees it is! I’ll plant them out back, and I promise I only snapped one of them on the way in.',
    pieces: () => rowOf('trees', ['snowy tree', 'pine tree'], [-17, 0, -14], [17, 0, -14], 3, [8, 14, 8]),
  },
  {
    word: /m(ouse|ice)/i,
    says: 'Mice! They never knock, so I’ll sit them right by the door where we can keep an eye on them.',
    pieces: () => rowOf('mice', ['mouse, red scarf'], [5, 0, 15], [10, 0, 16], 2, [3, 4.5, 3], -10),
  },
  {
    word: /fence/i,
    says: 'A pretzel fence, then. I’ll leave a gap at the front, because somebody always forgets the gate.',
    pieces: () => [...rowOf('fence-left', ['pretzel fence'], [-19, 0, 17], [-7, 0, 21], 3, [5.5, 4, 1], -15), ...rowOf('fence-right', ['pretzel fence'], [7, 0, 21], [19, 0, 17], 3, [5.5, 4, 1], 15)],
  },
  { word: /lamp|lantern|light/i, says: 'Let there be light! I’ll stand a lamp post by the door so nobody trips over the gumdrops.', pieces: () => [piece('lamp', 'lamp post', [9, 0, 16], [3, 14, 3])] },
  {
    word: /cane/i,
    says: 'Two candy canes, one on each side of the door. Mrs. Claus says it looks very smart.',
    pieces: () => [piece('cane-left', 'candy cane', [-4.4, 0, 11.4], [2.5, 11, 1]), piece('cane-right', 'candy cane', [4.4, 0, 11.4], [2.5, 11, 1])],
  },
  {
    word: /gumdrop|sweet|cand/i,
    says: 'More gumdrops it is! Mrs. Claus says there’s such a thing as too many, but she’s out feeding the reindeer, so I’m sneaking another row in before she gets back.',
    pieces: () => rowOf('path-gumdrops', ['cherry gumdrop', 'lime gumdrop', 'orange gumdrop', 'plum gumdrop'], [-10, 0, 21], [10, 0, 21], 7, [2, 1.8, 2]),
  },
]

const HEARD = [
  'I want a crooked cottage for two mice, and the chimney should lean.',
  'Can you put a snowman out front?',
  'More gumdrops. No, more.',
  'Change the roof to chocolate squares.',
  'Plant three snowy trees behind the house.',
]

const redDoorWish = /\b(?:red|crimson|cherry|scarlet|ruby|burgundy|maroon)\s+door\b|\bdoor\s+(?:(?:in|to|is)\s+)?(?:red|crimson|cherry|scarlet|ruby|burgundy|maroon)\b/i

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const sorry = (status: number, body: Trouble) => json(body, status)

export function createFake(options: FakeOptions = {}): (req: Request) => Promise<Response> {
  const pace = options.pace ?? 0
  const houses = new Map<string, Kept>()
  const village: VillageOne[] = []
  let count = 0
  let spoken = 0

  const state = (pieces: Piece[]): State => ({ v: 1, wishes: [], pieces, sees: 'front' })
  const reply = (house: Kept): HouseReply => ({ id: house.id, rev: house.rev, state: state(house.pieces), open: true })
  const create = (pieces: Piece[] = []): Kept => {
    const house: Kept = { id: `house-${++count}`, rev: pieces.length ? 1 : 0, wish: 0, pieces, past: [], stop: false, turn: Promise.resolve() }
    houses.set(house.id, house)
    return house
  }
  const setOut = (name: string, by: string, pieces: Piece[]): VillageHouse => {
    const one = { id: `v-${village.length + 1}`, name, by, at: new Date().toISOString(), pieces: pieces.length, state: state(structuredClone(pieces)) }
    village.unshift(one)
    const { state: _, ...short } = one
    return short
  }
  if (!options.empty) for (const n of [...NEIGHBOURS].reverse()) setOut(n.name, n.by, n.pieces)

  /** The new pieces, as one answer. */
  function change(house: Kept, op: 'add' | 'row' | 'change' | 'undo' | 'clear', next: Piece[], id?: string): Answer {
    const was = new Map(house.pieces.map((p) => [p.id, JSON.stringify(p)]))
    const stay = new Set(next.map((p) => p.id))
    const answer: Answer = {
      status: 'placed',
      op,
      ...(id ? { id } : {}),
      pieces: next.filter((p) => was.get(p.id) !== JSON.stringify(p)),
      moved: [],
      gone: house.pieces.filter((p) => !stay.has(p.id)).map((p) => p.id),
    }
    house.pieces = next
    house.rev++
    return answer
  }

  function* think(house: Kept, words: string): Generator<SayLine> {
    const say = function* (text: string): Generator<SayLine> {
      for (const bit of text.match(/\S+\s*/g) ?? []) yield { t: 'say', rev: house.rev, text: bit }
    }
    const refused: { id?: string; why: string }[] = []
    const kept = structuredClone(house.pieces)
    const wantsRedDoor = redDoorWish.test(words)
    const door = wantsRedDoor ? house.pieces.find((p) => p.side === 'front' && / door$/.test(p.part)) : undefined
    let line: string | undefined
    if (/undo|take (that|it) back/i.test(words)) {
      yield* say('Never happened! I’ve eaten the evidence.')
      yield { t: 'part', order: { op: 'undo' }, answer: change(house, 'undo', house.past.pop() ?? house.pieces), rev: house.rev }
    } else if (/start over|scratch|clear/i.test(words)) {
      yield* say('A clean board it is. I’ll have the crumbs, if nobody else wants them.')
      house.past.push(kept)
      yield { t: 'part', order: { op: 'clear' }, answer: change(house, 'clear', []), rev: house.rev }
    } else if (/\bback\b|spin|turn it/i.test(words) && house.pieces.length) {
      yield* say('Round she goes! There’s the back of it.')
      yield { t: 'part', rev: house.rev, order: { op: 'show', id: 'back' }, answer: { status: 'placed', op: 'show', id: 'back', pieces: [], moved: [], gone: [] } }
    } else if (!house.pieces.length) {
      yield* say(
        /mice|mouse|crooked/i.test(words)
          ? 'Well now, a crooked cottage for two mice! I know just the kind you mean. I’ll bend the walls a little and leave the door open a crack, since mice never did learn how to knock.'
          : 'Oh, I like the sound of that one. I’ll start with the walls while the icing is still soft, and then we’ll see about the roof.',
      )
      house.past.push(kept)
      for (const [i, saved] of (example.orders as Order[]).entries()) {
        let order = saved
        let answer = example.answers[i] as Answer
        if (wantsRedDoor && order.op === 'add' && order.part === 'arched door' && answer.status === 'placed') {
          order = { ...order, part: 'red door' }
          answer = { ...answer, pieces: answer.pieces.map((p) => ({ ...p, part: 'red door' })) }
        }
        if (answer.status === 'placed') {
          house.pieces = [...house.pieces, ...answer.pieces]
          house.rev++
        } else refused.push({ ...(answer.id ? { id: answer.id } : {}), why: answer.why })
        yield { t: 'part', rev: house.rev, order, answer }
      }
      line = 'That waffle cone only sits on a tower, so I’ve kept it aside for you. Shall I build you a tower for it?'
    } else if (door) {
      yield* say('A red door it is! I’ll give it an icing wreath, too.')
      house.past.push(kept)
      const order = { op: 'change', id: door.id, part: 'red door' } as const
      const answer = change(house, order.op, house.pieces.map((p) => p.id === order.id ? { ...p, part: order.part } : p), order.id)
      yield { t: 'part', rev: house.rev, order, answer }
    } else {
      const roof = /chocolate/i.test(words) ? 'chocolate squares' : /almond/i.test(words) ? 'almond slices' : /thatch/i.test(words) ? 'wheat thatch' : /button|tile/i.test(words) ? 'candy button tiles' : null
      if (/roof/i.test(words) && roof) {
        yield* say(`Off with the old roof and on with the ${roof}! Would you look at that shine.`)
        house.past.push(kept)
        for (const id of ['left-roof', 'right-roof']) {
          const answer = change(house, 'change', house.pieces.map((p) => (p.id === id ? { ...p, part: roof } : p)), id)
          yield { t: 'part', rev: house.rev, order: { op: 'change', id, part: roof }, answer }
        }
      } else {
        const has = (p: Piece) => house.pieces.some((q) => q.id === p.id)
        const wish = WISHES.find((w) => w.word.test(words)) ?? WISHES.find((w) => !w.pieces().some(has)) ?? WISHES[0]
        if (!wish) return
        yield* say(wish.says)
        const fresh = wish.pieces().map((p) => (has(p) ? { ...p, id: p.id.replace(/(\.|$)/, `-${house.rev}$1`), pos: [p.pos[0], 0, p.pos[2] + 4] as Vec3 } : p))
        house.past.push(kept)
        for (const p of fresh) {
          const answer = change(house, 'add', [...house.pieces, p], p.id)
          yield { t: 'part', rev: house.rev, order: { op: 'add', id: p.id, part: p.part, on: 'board' }, answer }
        }
      }
    }
    yield { t: 'done', rev: house.rev, pieces: house.pieces.length, refused, open: true, ...(line ? { line } : {}) }
  }

  function talk(house: Kept, words: string): Response {
    const before = house.turn
    let free = () => {}
    house.turn = new Promise((r) => (free = r))
    const encoder = new TextEncoder()
    let gone = false
    const body = new ReadableStream<Uint8Array>({
      async start(out) {
        const send = (line: SayLine) => out.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
        try {
          await before
          house.stop = false
          let n = 0
          const all = function* (): Generator<SayLine> {
            yield { t: 'heard', rev: house.rev, text: words }
            yield* think(house, words)
          }
          for (const made of all()) {
            if (gone) return
            const line = options.fault ? options.fault(made, n++) : made
            if (!line) return
            if (house.stop && line.t !== 'done') {
              send({ t: 'done', rev: house.rev, pieces: house.pieces.length, refused: [], open: true })
              return
            }
            send(line)
            if (pace) await new Promise((r) => setTimeout(r, line.t === 'heard' ? pace * 8 : line.t === 'part' ? pace * 5 : pace))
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
    const url = new URL(req.url)
    const [, , what, id, verb] = url.pathname.split('/')
    const lost = () => sorry(404, { error: 'not_found', line: 'I’ve looked in every cupboard and I can’t find that house anywhere.' })
    if (what === 'houses') {
      if (!id) {
        const { from } = (await req.json()) as { from?: string }
        const neighbour = village.find((v) => v.id === from)
        if (from && !neighbour) return lost()
        return json(reply(create(structuredClone(neighbour?.state.pieces ?? []))))
      }
      const house = houses.get(id)
      if (!house) return lost()
      if (!verb) return json(reply(house))
      if (verb === 'stop') {
        house.stop = true
        return json({ ok: true })
      }
      if (req.headers.get('content-type')?.startsWith('audio/')) {
        const sound = await req.arrayBuffer()
        if (!sound.byteLength) return sorry(400, { error: 'bad_request', line: 'That came through without a sound.' })
        return talk(house, HEARD[spoken++ % HEARD.length] ?? '')
      }
      return talk(house, ((await req.json()) as { text: string }).text)
    }
    if (what === 'village') {
      if (id && verb === 'report') return json({ ok: true })
      if (id) {
        const one = village.find((v) => v.id === id)
        return one ? json(one) : lost()
      }
      if (req.method === 'POST') {
        const { house, name, by } = (await req.json()) as { house: string; name: string; by: string }
        const kept = houses.get(house)
        return kept ? json(setOut(name, by, kept.pieces)) : lost()
      }
      return json({ houses: village.map(({ state: _, ...short }) => short) })
    }
    return lost()
  }
}
