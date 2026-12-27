import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Answer, State } from '../rules/types.ts'
import type { SayLine } from '../server/wire.ts'
import { createFake, type FakeOptions } from './fake.ts'
import { SANTA } from './lines.ts'
import { KEYS, Session, type Store } from './session.ts'

/** A store that two tabs may share. */
function memory(): Store {
  const kept = new Map<string, string>()
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) }
}

/** A table that remembers how each piece came to it. */
function table() {
  const log: string[] = []
  const fell = new Map<string, number>()
  let there = new Set<string>()
  return {
    log,
    fell,
    get there() {
      return [...there].sort()
    },
    kitchen: {
      load(state: State) {
        log.push('load')
        there = new Set(state.pieces.map((p) => p.id))
      },
      play(answer: Answer) {
        if (answer.status === 'refused') return void log.push('puff')
        log.push(`play ${answer.op}`)
        for (const id of answer.gone) there.delete(id)
        for (const p of answer.pieces) {
          // A piece that stands already, loaded or fallen, must not fall again.
          if (there.has(p.id) && (answer.op === 'add' || answer.op === 'row')) fell.set(p.id, 9)
          there.add(p.id)
          if (answer.op !== 'change') fell.set(p.id, (fell.get(p.id) ?? 0) + 1)
        }
      },
      stop: () => void log.push('stop'),
      show: (where: unknown) => void log.push(`show ${JSON.stringify(where)}`),
    },
  }
}

function page(bakery: (req: Request) => Promise<Response>, store = memory(), now?: () => number) {
  const t = table()
  const said: { mine?: string; heard: string; santa: string; added: string[] }[] = []
  const back: string[] = []
  const asked: string[] = []
  const working: boolean[] = []
  const open: boolean[] = []
  const session = new Session({
    store,
    kitchen: t.kitchen,
    ...(now ? { now } : {}),
    patience: 300,
    fetch: (path, init) => {
      asked.push(`${init?.method ?? 'GET'} ${path}`)
      return bakery(new Request(`http://kitchen${path}`, init))
    },
    leaf: {
      note(words) {
        const note = { heard: '', santa: '', added: [] as string[], ...(words ? { mine: words } : {}) }
        said.push(note)
        return { heard: (w) => void (note.heard = w), says: (b) => void (note.santa += b), adds: (l) => void note.added.push(l), slept() {}, end() {} }
      },
      working: (on) => void working.push(on),
      landing() {},
      count() {},
      open: (on) => void open.push(on),
      giveBack: (w) => void back.push(w),
    },
  })
  return { session, t, said, back, asked, working, open, store }
}

const sound = () => new Blob([new Uint8Array(900)], { type: 'audio/webm;codecs=opus' })
const broken = (fault: FakeOptions['fault']) => createFake({ ...(fault ? { fault } : {}) })

test('a first wish makes a house, and every piece falls once', async () => {
  const p = page(createFake())
  await p.session.start()
  assert.deepEqual(p.asked, [], 'a first visit asks for nothing')
  await p.session.say(sound())
  assert.equal(p.said[0]?.heard, 'I want a crooked cottage for two mice, and the chimney should lean.')
  assert.match(p.said[0]?.santa ?? '', /^Well now, a crooked cottage/)
  assert.equal(p.said[0]?.added.length, 1, 'one closing line about the cone')
  assert.equal(p.t.there.length, p.session.pieces.size)
  assert.ok(p.t.there.includes('ridge-gumdrops.3'))
  assert.ok([...p.t.fell.values()].every((n) => n === 1))
  assert.equal(p.t.log.filter((l) => l === 'load').length, 1, 'only the empty board was loaded')
  assert.deepEqual(p.working, [true, false])
})

test('a red door wish chooses the red door and painting keeps the existing door in place', async () => {
  const red = page(createFake())
  await red.session.say('a cherry door')
  assert.equal(red.session.pieces.get('front-door')?.part, 'red door')

  const orders: unknown[] = []
  const green = page(broken((line) => {
    if (line.t === 'part' && line.order.op === 'change') orders.push(line.order)
    return line
  }))
  await green.session.say('a door')
  const before = green.session.pieces.get('front-door')
  assert.equal(before?.part, 'arched door')
  await green.session.say('paint the door red')
  assert.deepEqual(orders, [{ op: 'change', id: 'front-door', part: 'red door' }])
  assert.deepEqual(green.session.pieces.get('front-door'), { ...before, part: 'red door' })
  assert.equal(green.t.fell.get('front-door'), 1)
})

test('a stream that ends without done: the house is fetched and loaded, and nothing falls twice', async () => {
  const q = page(broken((line) => (line.t === 'part' && line.order.op === 'add' && line.order.id === 'left-roof' ? false : line)))
  await q.session.say('a cottage')
  assert.deepEqual(q.asked.at(-1), `GET /api/houses/${q.session.id}`)
  assert.equal(q.t.log.at(-1), 'load')
  assert.ok(q.t.there.includes('left-roof'), 'what the server has kept is on the table')
  assert.equal(q.t.fell.get('left-roof'), undefined, 'and it did not fall')
  assert.ok([...q.t.fell.values()].every((n) => n === 1))
  assert.deepEqual(q.said[0]?.added, [SANTA.broke])
})

test('a line with a rev from the future: the house is fetched, and the parts it already has are skipped', async () => {
  let lost = false
  const p = page(
    broken((line) => {
      // One part line never reaches the page: it becomes a word of Santa.
      if (!lost && line.t === 'part' && line.order.op === 'add' && line.order.id === 'left') {
        lost = true
        return { t: 'say', rev: line.rev - 1, text: ' ' } satisfies SayLine
      }
      return line
    }),
  )
  await p.session.say('a cottage')
  assert.ok(lost)
  assert.ok(p.t.there.includes('left'))
  assert.equal(p.t.there.length, p.session.pieces.size)
  assert.ok([...p.t.fell.values()].every((n) => n === 1), 'nothing falls twice')
  assert.deepEqual(p.said[0]?.added.length, 1)
})

test('a second tab: its next wish finds a newer house and loads it first', async () => {
  const bakery = createFake()
  const store = memory()
  const one = page(bakery, store)
  await one.session.say('a cottage')
  const two = page(bakery, store)
  await two.session.start()
  assert.deepEqual(two.t.there, one.t.there)
  await one.session.say('a snowman please')
  assert.ok(!two.t.there.includes('snowman-11'))
  await two.session.say('and a fence')
  assert.deepEqual(two.t.there.length, two.session.pieces.size)
  assert.ok(one.t.there.every((id) => two.t.there.includes(id)), 'the wish of the first tab is there too')
  assert.ok([...two.t.fell.values()].every((n) => n === 1))
  // The first tab hears about it through the store, without a timer.
  const asked = one.asked.length
  await one.session.elsewhere(store.getItem(KEYS.news))
  assert.equal(one.asked.length, asked + 1)
  assert.deepEqual(one.t.there, two.t.there)
  await one.session.elsewhere(store.getItem(KEYS.news))
  assert.equal(one.asked.length, asked + 1, 'old news asks for nothing')
})

test('a second wish while Santa talks waits for the first', async () => {
  const p = page(createFake({ pace: 1 }))
  const first = p.session.say('a cottage')
  await new Promise((r) => setTimeout(r, 20))
  const second = p.session.say('a snowman')
  assert.equal(p.asked.filter((a) => a.endsWith('/say')).length, 1)
  assert.equal(p.session.busy, true)
  await Promise.all([first, second])
  assert.equal(p.asked.filter((a) => a.endsWith('/say')).length, 2)
  assert.deepEqual(p.working, [true, true, false])
  assert.match(p.said[1]?.santa ?? '', /snowman/)
  assert.ok([...p.t.fell.values()].every((n) => n === 1))
})

test('stop ends the turn, and the table has what the server has', async () => {
  const p = page(createFake({ pace: 2 }))
  const turn = p.session.say('a cottage')
  while (!p.t.there.includes('back')) await new Promise((r) => setTimeout(r, 2))
  await p.session.stop()
  await turn
  assert.ok(p.t.log.includes('stop'))
  const there = p.t.there.length
  assert.ok(there < 10, `${there} pieces`)
  await p.session.start()
  assert.equal(p.t.there.length, there)
})

test('Santa says no before the first line: his words are shown and typed words come back', async () => {
  const fake = createFake()
  const p = page(async (req) =>
    req.url.endsWith('/say') ? Response.json({ error: 'too_many', line: 'My mittens are on fire, give me a minute.' }, { status: 429 }) : fake(req),
  )
  await p.session.say('a cottage')
  assert.deepEqual(p.said[0]?.added, ['My mittens are on fire, give me a minute.'])
  assert.deepEqual(p.back, ['a cottage'])
  assert.notEqual(p.open.at(-1), false)
})

test('the flour is gone: building closes, but a server that only restarts closes nothing', async () => {
  const fake = createFake()
  let flour = false
  const p = page(async (req) => {
    if (req.url.endsWith('/say')) return Response.json({ error: 'closed', line: flour ? SANTA.flour : SANTA.broke }, { status: 503 })
    const res = await fake(req)
    return Response.json({ ...(await res.json()), open: !flour })
  })
  await p.session.say('a cottage')
  assert.equal(p.open.at(-1), true)
  assert.deepEqual(p.said[0]?.added, [SANTA.broke])
  flour = true
  await p.session.say('a cottage')
  assert.equal(p.open.at(-1), false)
  assert.deepEqual(p.said[1]?.added, [SANTA.flour])
})

test('a show that counts as a change turns the board and loads nothing', async () => {
  let up = 0
  const p = page(broken((line) => (up || (line.t === 'part' && line.order.op === 'show') ? ((up = 1), { ...line, rev: line.rev + 1 }) : line)))
  await p.session.say('a cottage')
  const loads = p.t.log.filter((l) => l === 'load').length
  await p.session.say('show me the back')
  assert.equal(p.t.log.at(-1), 'show {"id":"back"}')
  assert.equal(p.t.log.filter((l) => l === 'load').length, loads)
})

test('a server that goes silent is a broken stream', async () => {
  const fake = createFake()
  const p = page(async (req) => {
    if (!req.url.endsWith('/say')) return fake(req)
    return new Response(new ReadableStream({ start(c) { req.signal.addEventListener('abort', () => c.error(new Error('gone'))) } }))
  })
  await p.session.say('a cottage')
  assert.deepEqual(p.said[0]?.added, [SANTA.broke])
  assert.deepEqual(p.back, ['a cottage'])
})

test('a house that the bakery has lost becomes a new board', async () => {
  const store = memory()
  store.setItem(KEYS.house, 'long-gone')
  const p = page(createFake(), store)
  await p.session.start()
  assert.notEqual(p.session.id, 'long-gone')
  assert.equal(store.getItem(KEYS.house), p.session.id)
})

test('after four quiet minutes a touch of the button sends one GET, and no other time', async () => {
  let clock = 0
  const p = page(createFake(), memory(), () => clock)
  await p.session.say('a cottage')
  const asked = p.asked.length
  clock += 3 * 60_000
  p.session.wake()
  assert.equal(p.asked.length, asked)
  clock += 2 * 60_000
  p.session.wake()
  p.session.wake()
  assert.deepEqual(p.asked.slice(asked), [`GET /api/houses/${p.session.id}`])
})

test('a house from the village comes to the table, and the old one can come back', async () => {
  const p = page(createFake())
  await p.session.say('a cottage')
  const mine = p.session.id
  const pieces = p.t.there
  const first = (await p.session.village()).houses[0]
  assert.ok(first)
  await p.session.swap(first.id)
  assert.equal(p.session.pieces.size, first.pieces)
  assert.equal(p.session.before, mine)
  await p.session.back()
  assert.equal(p.session.id, mine)
  assert.deepEqual(p.t.there, pieces)
})

test('undo and show reach the table', async () => {
  const p = page(createFake())
  await p.session.say('a cottage')
  const size = p.session.pieces.size
  await p.session.say('a snowman')
  assert.ok(p.session.pieces.size > size)
  await p.session.say('undo that')
  assert.equal(p.session.pieces.size, size)
  assert.equal(p.t.there.length, size)
  await p.session.say('spin it round, I want to see the back')
  assert.equal(p.t.log.at(-1), 'show {"id":"back"}')
})

test('a failed restore keeps the next wish on the board in sight', async () => {
  const fake = createFake()
  let unavailable: string | null = null
  const p = page(async (req) => req.url.endsWith('/' + unavailable) ? new Response(null, { status: 503 }) : fake(req))
  await p.session.say('a cottage')
  unavailable = p.session.id
  await p.session.swap()
  const fresh = p.session.id
  await assert.rejects(p.session.back(), { status: 503 })
  assert.deepEqual(p.t.there, [])
  await p.session.say('a snowman')
  assert.ok(p.asked.includes(`POST /api/houses/${fresh}/say`), p.asked.join(', '))
  assert.equal(p.session.before, unavailable)
})

test('a fresh board after a village copy still brings back my own house', async () => {
  const p = page(createFake())
  await p.session.say('a cottage')
  const mine = p.session.id
  const first = (await p.session.village()).houses[0]!
  await p.session.swap(first.id)
  assert.ok(p.session.pieces.size && p.session.before === mine)
  await p.session.swap()
  await p.session.back()
  assert.equal(p.session.id, mine)
})

test('the cupboard keeps five houses newest first and skips untouched village copies across reloads', async () => {
  const fake = createFake()
  const p = page(fake)
  const ids: string[] = []
  for (let i = 0; i < 6; i++) {
    await p.session.say('a cottage')
    ids.unshift(p.session.id!)
    await p.session.swap()
  }
  assert.equal(p.session.before, ids[0])
  assert.deepEqual(p.store.getItem(KEYS.before)?.split(' '), ids.slice(0, 5))
  await p.session.swap((await p.session.village()).houses[0]!.id)
  const again = page(fake, p.store)
  await again.session.start()
  await again.session.swap()
  assert.equal(again.session.before, ids[0])
  await again.session.back()
  assert.equal(again.session.id, ids[0])
  assert.equal(again.session.before, ids[1])
})

test('a late house or 404 cannot undo a wish or replace a different board', async () => {
  for (const missing of [false, true]) for (const swap of [false, true]) {
    const fake = createFake()
    const wait = Promise.withResolvers<void>()
    const p = page(async (req) => {
      const reply = await fake(req)
      if (req.method !== 'GET') return reply
      await wait.promise
      return missing ? new Response(null, { status: 404 }) : reply
    })
    await p.session.say('a cottage')
    const delayed = p.session.elsewhere(`${p.session.id} ${p.session.rev + 1}`)
    assert.ok(p.asked.at(-1)?.startsWith('GET '))
    if (swap) await p.session.swap()
    else await p.session.say('a snowman')
    const expected = [p.session.id, p.session.rev, p.t.there, p.asked.length]
    wait.resolve()
    await delayed
    assert.deepEqual([p.session.id, p.session.rev, p.t.there, p.asked.length], expected)
  }
})

test('Stop cancels an unsent wish even while the shared first board is on its way', async () => {
  const fake = createFake()
  const wait = Promise.withResolvers<void>()
  const p = page(async (req) => {
    await wait.promise
    return fake(req)
  })
  const turn = p.session.say('never send this')
  await Promise.resolve()
  assert.deepEqual(p.asked, ['POST /api/houses'])
  await p.session.stop()
  await turn
  assert.equal(p.session.busy, false)
  wait.resolve()
  await p.session.say('a cottage')
  assert.deepEqual(p.asked, ['POST /api/houses', `POST /api/houses/${p.session.id}/say`])
  assert.equal(p.said[0]?.heard, '')
  assert.equal(p.said[1]?.heard, 'a cottage')
})

test('creation and recovery GET abort at 15 seconds and release the next wish', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fake = createFake()
  let stall = true
  const p = page(async (req) => {
    if (!stall) return fake(req)
    stall = false
    return new Promise<Response>((_, reject) => req.signal.addEventListener('abort', () => reject(req.signal.reason)))
  })
  const first = p.session.say('first')
  const next = p.session.say('a cottage')
  await Promise.resolve()
  t.mock.timers.tick(14_999)
  assert.ok(p.session.busy)
  t.mock.timers.tick(1)
  await first
  assert.deepEqual(p.back, ['first'])
  await next
  assert.ok(p.session.pieces.size)
  stall = true
  const recovery = p.session.start()
  t.mock.timers.tick(15_000)
  await assert.rejects(recovery, { name: 'AbortError' })
  assert.equal(p.asked.length, 4)
})

test('retry a failed connection once, never a wish or a response from the bakery', async () => {
  const fake = createFake()
  let fail = true
  const p = page(async (req) => {
    if (fail || req.url.endsWith('/say')) {
      fail = false
      throw new TypeError('connection failed')
    }
    return fake(req)
  })
  await p.session.swap()
  assert.equal(p.asked.length, 2)
  fail = true
  await p.session.start()
  assert.equal(p.asked.length, 4)
  await p.session.say('only once')
  assert.equal(p.asked.filter((a) => a.endsWith('/say')).length, 1)
  const down = page(async () => { throw new TypeError('offline') })
  await down.session.say('a cottage')
  assert.equal(down.asked.length, 2)
  const refused = page(async () => new Response(null, { status: 503 }))
  await refused.session.say('a cottage')
  assert.equal(refused.asked.length, 1)
})

test('a house that could not be loaded goes into the cupboard, and a 404 of a proxy loses nothing', async () => {
  const fake = createFake()
  const store = memory()
  const first = page(fake, store)
  await first.session.say('a cottage')
  const mine = first.session.id
  for (const status of [503, 404]) {
    let down = true
    const p = page(async (req) => (down && req.url.endsWith('/' + mine) ? new Response('<h1>no</h1>', { status }) : fake(req)), store)
    await p.session.start().catch(() => {})
    assert.equal(p.session.id, mine, `${status} keeps the house`)
    down = false
    const other = (await p.session.village()).houses[0]!
    await p.session.swap(other.id)
    assert.equal(p.session.before, mine)
    await p.session.back()
    assert.equal(p.session.id, mine)
  }
})

test('the last wish shows the most changed side once, including pieces taken away', async () => {
  const p = page(broken(line => {
    if (line.t === 'part' && line.answer.status === 'placed') {
      for (const piece of line.answer.pieces) {
        if (piece.id === 'trees.3') piece.side = 'left'
        else if (piece.id.startsWith('trees.')) piece.side = 'right'
      }
    }
    return line
  }))
  await p.session.say('a cottage')
  await p.session.say('show the back')
  assert.equal(p.session.sees, 'back')
  p.t.log.length = 0
  await p.session.say('trees')
  assert.deepEqual(p.t.log, ['play add', 'play add', 'play add', 'show "right"'])
  assert.equal(p.session.sees, 'right')
  await p.session.say('mice')
  assert.equal(p.t.log.at(-1), 'show "front"')
  await p.session.say('undo')
  await p.session.say('undo')
  assert.equal(p.t.log.at(-1), 'show "right"')
})

test('the cupboard brings back the right name across reloads, including an older named house', async () => {
  const fake = createFake()
  const { session, store } = page(fake)
  await session.say('a cottage')
  store.setItem('ginger.name', 'Apple Cottage')
  const first = page(fake, store).session
  await first.start()
  assert.equal(first.name, 'Apple Cottage')
  await first.swap()
  assert.equal(first.name, '')
  await first.say('a snowman')
  first.name = 'Snow Lodge'
  const next = page(fake, store).session
  await next.start()
  await next.back()
  assert.equal(next.name, 'Apple Cottage')
  const again = page(fake, store).session
  await again.start()
  assert.equal(again.name, 'Apple Cottage')
  await again.back()
  assert.equal(again.name, 'Snow Lodge')
})

test('a hand turn while trees land wins until an explicit show', async () => {
  const { session, t } = page(createFake({ pace: 1 }))
  await session.say('a cottage')
  t.log.length = 0
  const play = t.kitchen.play
  t.kitchen.play = answer => {
    play(answer)
    if (answer.status === 'placed' && answer.pieces[0]?.id === 'trees.1') session.sees = 'left'
  }
  await session.say('trees')
  assert.equal(session.sees, 'left')
  assert.deepEqual(t.log, ['play add', 'play add', 'play add'])
  const showing = session.say('show the back')
  session.sees = 'right'
  await showing
  assert.equal(session.sees, 'back')
  assert.equal(t.log.at(-1), 'show {"id":"back"}')
})
