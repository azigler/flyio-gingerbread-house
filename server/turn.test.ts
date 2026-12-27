import test from 'node:test'
import assert from 'node:assert/strict'
import { openHouse, PARTS } from '../rules/index.ts'
import type { Answer, OpenHouse, Order, Why } from '../rules/types.ts'
import { haiku, sol, type Gateway } from '../agent/connectors.ts'
import { mixer, oven } from '../agent/santa.ts'
import { readOrder, readOrders, unsafe } from '../agent/orders.ts'
import { fakes, fakeReply } from './fakes.ts'
import { apology, fitted, turn } from './turn.ts'
import { Store } from './store.ts'
import type { SayLine } from './wire.ts'

test('nearest lands locally, only three reasons get one repair round, and both charges count', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  const reasons: Record<string, Why> = { a: 'off_board', b: 'no_such_part', c: 'wrong_roof', d: 'id_taken', e: 'through' }
  const calls: string[] = []
  const wishes = new Set<number>()
  const kitchen: OpenHouse = state => {
    const house = openHouse(state)
    const apply = house.apply.bind(house)
    house.apply = (list, wish) => {
      wishes.add(wish)
      const order = list[0] as Extract<Order, { op: 'add' }>
      calls.push(order.id)
      if (order.id === 'a' && order.at?.[0] === 5) return apply(list, wish)
      const why = reasons[order.id]
      if (!why) return apply(list, wish)
      const answer: Answer = { status: 'refused', op: 'add', id: order.id, why,
        ...{ line: 'Try again?' }, ...(order.id === 'a' ? { nearest: { at: [5, 1] } } : {}) }
      return [answer]
    }
    return house
  }
  const order = (id: string, x: number) => JSON.stringify({ op: 'add', id, part: 'peppermint', on: 'board', at: [x, 1] })
  const replies = [
    'I have just the thing!\n---\n' + Object.keys(reasons).map(id => order(id, 0)).join('\n'),
    [order('fixed-b', -5), order('c', 0), order('fixed-d', -10)].join('\n'),
  ]
  const requests: { model: string; messages: { content: string }[] }[] = []
  const gateway: Gateway = (...args) => {
    requests.push(JSON.parse(String(args[1])))
    return fakes(replies.shift(), '', 1.5)(...args)
  }
  const events: SayLine[] = []
  await turn(store, gateway, saved, { text: 'Candies' }, new AbortController().signal, e => events.push(e), undefined, kitchen)
  assert.deepEqual(requests.map(r => r.model), [sol, haiku])
  const correction = requests[1]!.messages.at(-1)!.content
  assert.doesNotMatch(correction, /off_board|through/)
  for (const reason of ['no_such_part', 'wrong_roof', 'id_taken']) assert.ok(correction.includes(reason))
  assert.deepEqual(calls, ['a', 'a', 'b', 'c', 'd', 'e', 'fixed-b', 'c', 'fixed-d'])
  assert.deepEqual([...wishes], [1])
  assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get()?.n, 2)
  const last = events.at(-1)
  assert.ok(last?.t === 'done' && last.line)
  assert.equal(last.pieces, 3)
  assert.deepEqual(last.refused, [{ id: 'e', why: 'through' }, { id: 'c', why: 'wrong_roof' }])
  assert.equal(saved.state.wishes.length, 1)
})

test('clear and undo after reload recover a whole wish, not its final order', async () => {
  const store = new Store(':memory:')
  const { id } = store.create('guest', openHouse().state())
  const ask = async (raw: string) => {
    const house = store.house(id, 'guest')!
    await turn(store, fakes(raw), house, { text: 'more' }, new AbortController().signal, () => {})
    return store.house(id, 'guest')!.state
  }
  const two = await ask(fakeReply + '{"op":"add","id":"tree","part":"pine tree","on":"board","at":[-12,0]}\n')
  assert.equal(two.pieces.length, 2)
  assert.equal((await ask('Down it comes!\n---\n{"op":"clear"}')).pieces.length, 0)
  assert.deepEqual(await ask('Back it comes!\n---\n{"op":"undo"}'), two)
  assert.equal((await ask('All gone!\n---\n{"op":"undo"}')).pieces.length, 0)
})

test('the 41st order never reaches the rules, and what came before stays', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  const events: SayLine[] = []
  const reply = fakeReply + '{"op":"show","id":"snowman"}\n'.repeat(39) + '{"op":"clear"}\n'
  await turn(store, fakes(reply), saved, { text: 'snowman' }, new AbortController().signal, e => events.push(e))
  assert.equal(events.filter(e => e.t === 'part').length, 40)
  const end = events.at(-1)
  assert.ok(end?.t === 'done' && end.line === undefined)
  assert.equal(end.pieces, 1)
  assert.equal(store.db.prepare('SELECT cost FROM calls').get()?.cost, 10_000_000)
})

test('audio duration settles and the ten hour limit leaves typing open', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  store.db.exec('INSERT INTO audio VALUES(35970)')
  const events: SayLine[] = []
  const audio = { audio: new Uint8Array([1]), type: 'audio/mp4' }
  for (const wish of [audio, audio, { text: 'snow' }])
    await turn(store, fakes(undefined, ''), saved, wish, new AbortController().signal, e => events.push(e))
  assert.equal(store.db.prepare('SELECT sum(seconds) n FROM audio').get()?.n, 35972)
  const ends = events.filter(e => e.t === 'done')
  assert.equal(ends[0]?.line, mixer)
  assert.match(ends[1]!.line!, /type/)
  assert.equal(ends[2]?.pieces, 1)
})

test('a complete first sentence streams while Santa is still thinking about the next one', async () => {
  const speech: string[] = []
  const parts: Order[] = []
  async function* deltas() {
    yield 'More gumdrops it is! Mrs. '
    assert.deepEqual(speech, ['More gumdrops it is!'])
    yield 'Claus is away.\n--'
    yield '-\n{"op":"undo"}\n'
    assert.equal(parts.length, 1)
  }
  await readOrders(deltas(), s => speech.push(s), o => parts.push(o))
  assert.equal(speech.join(''), 'More gumdrops it is! Mrs. Claus is away.')
})

test('contact details and code stay out of speech, the good sentences do not, and three are enough', async () => {
  async function spoken(text: string) {
    const speech: string[] = []
    async function* deltas() { for (const piece of text.match(/[\s\S]{1,7}/g)!) yield piece }
    await readOrders(deltas(), s => speech.push(s), () => {})
    return speech.join('')
  }
  const order = '\n---\n{"op":"undo"}\n'
  for (const bad of ['Call (123) 456-7890.', 'Try 145 Candy Lane.', '[{"a":1}]']) assert.equal(await spoken(bad + order), '')
  assert.equal(await spoken('Ho ho! Call (123) 456-7890. Mrs. Claus will love it.' + order), 'Ho ho! Mrs. Claus will love it.')
  assert.equal(await spoken('One! Two! Three! Four!' + order), 'One! Two! Three!')
  assert.equal(await spoken('An oh-so-cozy cottage it is.\nWith **snow** on top.' + order), 'An oh-so-cozy cottage it is. With snow on top.')
})

test('a call that is stopped keeps a price, so stopping again and again meets the limit', async () => {
  const store = new Store(':memory:', () => Date.parse('2026-12-27T12:00:00Z'))
  store.db.exec("INSERT INTO calls VALUES('2026-12-25', 'prior', 15900000000)")
  const saved = store.create('guest', openHouse().state())
  let calls = 0
  const gateway: Gateway = async (...args) => { calls++; return fakes('Here we go!\n')(...args) }
  for (let i = 0; i < 40; i++) {
    const stop = new AbortController()
    await turn(store, gateway, saved, { text: 'snow' }, stop.signal, e => { if (e.t === 'say') stop.abort() })
  }
  assert.ok(calls >= 5 && calls <= 13, `${calls} calls for the last ten cents`)
  assert.equal(store.model(), null)
})

test('a refused recording costs nothing and the ears stay open', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  const deaf: Gateway = async () => new Response('no', { status: 400 })
  for (let i = 0; i < 20; i++)
    await turn(store, deaf, saved, { audio: new Uint8Array(1_000_000), type: 'audio/ogg' }, new AbortController().signal, () => {})
  assert.equal(store.db.prepare('SELECT total(seconds) s FROM audio').get()?.s, 0)
})

test('an answer without a cost is a good answer, and a repair that fails leaves the first one', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  let end = undefined as SayLine | undefined
  await turn(store, fakes(fakeReply, '', 0), saved, { text: 'snow' }, new AbortController().signal, e => { end = e })
  assert.equal(end?.t === 'done' ? end.line : 'no end', undefined)
  assert.equal(saved.history.length, 1)
  let calls = 0
  const lame: Gateway = async (...args) => {
    if (++calls > 1) return new Response('no', { status: 500 })
    return fakes('A dragon!\n---\n{"op":"add","id":"d","part":"dragon","on":"board"}\n')(...args)
  }
  await turn(store, lame, saved, { text: 'a dragon' }, new AbortController().signal, e => { end = e })
  assert.doesNotMatch((end as { line?: string }).line ?? '', /oven/)
  assert.equal(saved.history.length, 2)
})

test('a very loud Santa does not hold up the kitchen', async () => {
  const began = performance.now()
  async function* deltas() { for (let i = 0; i < 4000; i++) yield '!'; yield ' Hello there.\n---\n{"op":"undo"}\n' }
  let orders = 0
  await readOrders(deltas(), () => {}, () => { orders++ })
  assert.equal(orders, 1)
  assert.ok(performance.now() - began < 1500, `${performance.now() - began} ms`)
})

test('a retry reserves again before sending and zero cost keeps the reserve', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  const totals: unknown[] = []
  await turn(store, async (...args) => {
    totals.push(store.db.prepare('SELECT sum(cost) n FROM calls').get()?.n)
    if (totals.length === 1) throw Error('lost')
    return fakes(fakeReply, '', 0)(...args)
  }, saved, { text: 'snow' }, new AbortController().signal, () => {})
  assert.deepEqual(totals, [30_000_000, 60_000_000])
  assert.equal(store.db.prepare('SELECT sum(cost) n FROM calls').get()?.n, 60_000_000)
})

test('a lost low-rate recording reserves its bytes and counts toward the dollar limit', async () => {
  const store = new Store(':memory:', () => Date.parse('2026-12-27T12:00:00Z'))
  const saved = store.create('guest', openHouse().state())
  const stop = new AbortController()
  await turn(store, async () => { stop.abort(); throw Error('lost') }, saved,
    { audio: new Uint8Array(900_000), type: 'audio/ogg' }, stop.signal, () => {})
  assert.equal(store.db.prepare('SELECT sum(seconds) n FROM audio').get()?.n, 1200)
  store.db.exec("INSERT INTO calls VALUES('2026-12-25', 'prior', 15913999999)")
  assert.equal(store.model(), sol)
  store.db.exec('UPDATE calls SET cost=cost+1')
  assert.equal(store.model(), null)
})

test('a failed replay cannot replace yesterday’s pieces', async () => {
  const store = new Store(':memory:')
  const house = openHouse()
  house.apply([{ op: 'add', id: 'tree', part: 'pine tree', on: 'board' }], 1)
  const state = house.state()
  assert.equal(state.pieces.length, 1)
  state.wishes[0]!.orders[0] = { op: 'add', id: 'tree', part: 'retired', on: 'board' }
  const saved = store.create('guest', state)
  const before = structuredClone(saved)
  const events: SayLine[] = []
  await turn(store, fakes(), saved, { text: 'again' }, new AbortController().signal, e => events.push(e))
  assert.deepEqual(store.house(saved.id, 'guest'), before)
  assert.deepEqual(events, [{ t: 'done', rev: 0, pieces: 1, refused: [], line: oven, open: true }])
})

test('a speech-only repair leaves the first round and its refusal intact', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  const events: SayLine[] = []
  const answers = [fakeReply + '{"op":"add","id":"oops","part":"missing","on":"board"}', 'Oh dear!']
  await turn(store, (...args) => fakes(answers.shift())(...args), saved, { text: 'snow' },
    new AbortController().signal, e => events.push(e))
  assert.equal(answers.length, 0)
  assert.equal(store.house(saved.id, 'guest')?.history.length, 1)
  const end = events.at(-1)
  assert.ok(end?.t === 'done' && end.pieces === 1 && end.refused.length === 1)
  assert.match(end.line!, /stick/)
})

test('arrays, envelopes, adjacent objects and pretty JSON work across deltas', async () => {
  const a = { op: 'undo', ignored: '}"\\[{' }, b = { op: 'clear' }
  for (const raw of [JSON.stringify([a,b]), JSON.stringify({ orders: [a,b] }),
    JSON.stringify(a) + JSON.stringify(b), JSON.stringify(a, null, 2) + '\n' + JSON.stringify(b)]) {
    const orders: Order[] = []
    async function* deltas() { yield* 'Lovely!\n' + raw }
    await readOrders(deltas(), () => {}, o => orders.push(o))
    assert.deepEqual(orders, [{ op: 'undo' }, b], raw)
  }
})

test('a code fence without a separator stays out of speech', async () => {
  async function* deltas() { yield 'Lovely!\n\x60\x60\x60json\n{"op":"clear"}\n\x60\x60\x60' }
  assert.equal(await readOrders(deltas(), () => {}, () => {}), 'Lovely!')
})

test('Santa can count candy and mention St. Nick without repeating contact details', () => {
  for (const text of ["I'll line 6 candy canes along the lane for you!", "…2 doors, or my name isn't St. Nick!", "24 - 18 - 16"])
    assert.equal(unsafe(text), false, text)
  for (const text of ['Call (123) 456-7890.', '145 Candy Lane', '123-4567']) assert.equal(unsafe(text), true, text)
})

test('order ids must be strings and can include a year and month', () => {
  for (const id of [{}, ['a', 'b']]) assert.equal(readOrder(JSON.stringify({ op: 'show', id })), undefined)
  assert.deepEqual(readOrder('{"op":"show","id":"window-2026-12"}'), { op: 'show', id: 'window-2026-12' })
})

test('the pantry has no material names to publish', () => {
  const order = { op: 'add', part: 'snowman', id: 's', on: 'board' }
  assert.deepEqual(readOrder(JSON.stringify({ ...order, material: 'private words' })), order)
})

test('Santa says sorry when a real part of the wish failed, not for one sweet on a whole house', async () => {
  const sweets = (many: number) => Array.from({ length: many }, (_, i) =>
    JSON.stringify({ op: 'add', id: 's' + i, part: 'peppermint', on: 'board', at: [i * 4 - 18, 10] })).join('\n')
  const lost = '{"op":"add","id":"far","part":"peppermint","on":"nowhere"}'
  for (const [many, sorry] of [[9, false], [2, true]] as const) {
    const store = new Store(':memory:')
    let end = undefined as SayLine | undefined
    await turn(store, fakes(`Here it comes!\n---\n${sweets(many)}\n${lost}\n`), store.create('guest', openHouse().state()), { text: 'sweets' },
      new AbortController().signal, e => { end = e })
    assert.ok(end?.t === 'done')
    assert.equal(end.pieces, many)
    assert.equal(end.refused.length, 1)
    assert.equal(end.line, sorry
      ? "I couldn't quite get the peppermint to stay where you wanted it. Shall we try a little more icing?"
      : undefined)
  }
})

test('the closing line names one or two distinct pantry parts and never quotes an unknown part', async () => {
  async function missing(...parts: string[]) {
    const store = new Store(':memory:')
    const saved = store.create('guest', openHouse().state())
    const orders = parts.map((part, i) => JSON.stringify({ op: 'add', part, id: 'lost-' + i, on: 'absent' }))
    const events: SayLine[] = []
    await turn(store, fakes('Here we go!\n---\n' + orders.join('\n')), saved, { text: 'sweets' },
      new AbortController().signal, event => events.push(event))
    const end = events.at(-1)
    assert.ok(end?.t === 'done')
    return end.line
  }
  assert.equal(await missing('cinnamon stick', 'cinnamon stick'),
    "I couldn't quite get the cinnamon stick to stay where you wanted it. Shall we try a little more icing?")
  assert.equal(await missing('cinnamon stick', 'gumdrop lime'),
    "I couldn't quite get the cinnamon stick and the lime gumdrop to stay where you wanted them. Shall we try a little more icing?")
  const usual = "I couldn't quite get everything to stick. Shall we try a little more icing?"
  assert.equal(await missing('peppermint', 'pretzel', 'cinnamon stick'), usual)
  assert.equal(await missing('untrusted words'), usual)
})

test('a refused move with just an id names the part already on the board', async () => {
  const store = new Store(':memory:')
  const h = openHouse()
  h.apply([{ op: 'add', id: 'friend', part: 'snowman', on: 'board' }], 1)
  const events: SayLine[] = []
  const reply = 'Here we go!\n---\n{"op":"change","id":"friend","on":"absent"}'
  await turn(store, fakes(reply), store.create('guest', h.state()), { text: 'Move him up' },
    new AbortController().signal, event => events.push(event))
  const end = events.at(-1)
  assert.ok(end?.t === 'done')
  assert.equal(end.line, "I couldn't quite get the snowman to stay where you wanted it. Shall we try a little more icing?")
})

function wishes() {
  const store = new Store(':memory:')
  const saved = store.create('guest', openHouse().state())
  async function wish(...orders: Order[]) {
    const events: SayLine[] = []
    await turn(store, fakes(`Here we go!\n---\n${orders.map(order => JSON.stringify(order)).join('\n')}`),
      saved, { text: 'private words' }, new AbortController().signal, event => events.push(event))
    const end = events.at(-1)
    assert.ok(end?.t === 'done')
    assert.equal(events.filter(event => event.t === 'done').length, 1)
    const parts = events.filter(event => event.t === 'part')
    assert.deepEqual(parts.map(event => event.order), orders)
    return { line: end.line, answers: parts.map(event => event.answer) }
  }
  return { saved, wish }
}

test('a placed order reports a short fit or a still piece once, after the parts', async () => {
  const { saved, wish } = wishes()
  const mouse = { op: 'add', id: 'private-words', part: 'mouse', on: 'board', at: [15, 0], size: 3 } satisfies Order
  const limit = `The mouse in the red scarf is as big as it goes, I'm afraid.`
  assert.equal((await wish(mouse)).line, undefined)
  const before = saved.rev
  const bigger = { op: 'change', id: mouse.id, size: [3.6, 8, 3.6] } satisfies Order
  const still = await wish(bigger)
  assert.equal(still.line, limit)
  assert.equal(saved.rev, before)
  assert.deepEqual(still.answers[0], { status: 'placed', op: 'change', id: mouse.id, pieces: [], moved: [], gone: [],
    note: { part: 'mouse, red scarf', why: 'limit' } })
  assert.equal((await wish({ op: 'change', id: mouse.id, at: mouse.at })).line,
    `The mouse in the red scarf wouldn't budge. Would you tell me another way?`)
  await wish({ op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [11, 7, 1] },
    { op: 'add', id: 'win', part: 'round window', on: 'wall', at: [2, 1.5] })
  const move = await wish({ op: 'change', id: 'win', at: [0, 1.5], size: [6, 6, 1] })
  const answer = move.answers[0]
  assert.ok(answer?.status === 'placed')
  assert.equal(answer.pieces[0]?.pos[0], 0)
  assert.ok(answer.pieces[0]!.size[1] <= 4)
  assert.equal(move.line, "There wasn't room to make the round window any bigger.")
  assert.equal((await wish(bigger, { op: 'add', id: 'lost', part: 'peppermint', on: 'missing' })).line,
    "I couldn't quite get the peppermint to stay where you wanted it. Shall we try a little more icing?")
})

test('the shortfall is strict and a whole house can absorb a couple of fitted pieces', async () => {
  const house = openHouse()
  const mouse = { op: 'add', id: 'm', part: 'mouse', on: 'board', size: [2, 5.4 / .85, 2] }
  const [exact, short] = house.apply([mouse, { ...mouse, id: 'n', at: [10, 0], size: [2, 6.36, 2] }], 1)
  assert.ok(exact?.status === 'placed' && !exact.note)
  assert.ok(short?.status === 'placed' && short.note?.why === 'limit')
  const store = new Store(':memory:')
  const orders = Array.from({ length: 18 }, (_, i) => ({
    ...mouse, id: `m${i}`, at: [i % 6 * 6 - 15, Math.floor(i / 6) * 6 - 6], size: i < 2 ? [2, 8, 2] : 1,
  }))
  const events: SayLine[] = []
  await turn(store, fakes(`Here we go!\n---\n${JSON.stringify(orders)}`), store.create('guest', openHouse().state()),
    { text: 'a village' }, new AbortController().signal, event => events.push(event))
  const end = events.at(-1)
  assert.ok(end?.t === 'done' && end.pieces === 18 && end.line === undefined)
})

test('a roomy wall leaves the window at its own limit and a long strip keeps its full width', () => {
  const house = openHouse()
  const [, window, strip] = house.apply([
    { op: 'add', id: 'wall', part: 'plain wall', on: 'board', size: [18, 16, 1] },
    { op: 'add', id: 'win', part: 'round window', on: 'wall', at: [0, 2], size: [8, 8, 1] },
    { op: 'add', id: 'trim', part: 'red icing', on: 'board', at: [0, -12], size: [16, 1, 1] },
  ], 1)
  assert.ok(window?.status === 'placed')
  assert.deepEqual(window.pieces[0]?.size, [6, 6, 1])
  assert.deepEqual(window.note, { part: 'round window', why: 'limit' })
  assert.ok(strip?.status === 'placed' && strip.pieces.length === 2 && !strip.note)
})

test('all 49 pantry parts read naturally in all four closing lines', () => {
  assert.equal(Object.keys(PARTS).length, 49)
  for (const part of Object.keys(PARTS)) {
    const name = part === 'mouse, red scarf' ? 'mouse in the red scarf' : part
    const plural = name.endsWith('s')
    assert.equal(fitted({ part, why: 'limit' }),
      `The ${name} ${plural ? 'are as big as they go' : 'is as big as it goes'}, I'm afraid.`)
    assert.equal(fitted({ part, why: 'room' }), `There wasn't room to make the ${name} any bigger.`)
    assert.equal(fitted({ part, why: 'unchanged' }), `The ${name} wouldn't budge. Would you tell me another way?`)
    const order = { op: 'add', id: 'lost', on: 'missing', part } satisfies Order
    const answer = { status: 'refused', op: 'add', why: 'no_parent', line: '' } satisfies Answer
    assert.equal(apology([{ order, answer }]),
      `I couldn't quite get the ${name} to stay where you wanted ${plural ? 'them' : 'it'}. Shall we try a little more icing?`)
  }
})

test('a new house and a replacement tail get no size notes, even on a second order', async () => {
  const { wish } = wishes()
  const house = await wish(
    { op: 'add', id: 'wall', part: 'plain wall', on: 'board' },
    { op: 'add', id: 'win', part: 'round window', on: 'wall', at: [0, 2], size: 3 },
    { op: 'add', id: 'friend', part: 'snowman', on: 'board', at: [10, -12] })
  const dog = await wish(
    { op: 'remove', id: 'friend' },
    { op: 'add', id: 'body', part: 'marshmallow', on: 'board', at: [10, -12] },
    { op: 'add', id: 'friend', part: 'cinnamon stick', on: 'board', at: [13, -12], size: 3 },
    { op: 'change', id: 'friend', size: 4 })
  for (const result of [house, dog]) {
    assert.ok(result.answers.every(a => a.status === 'placed' && !a.note))
    assert.equal(result.line, undefined)
  }
})

test('lifting joined walls leaves no still wall apology in either order', async () => {
  for (const first of ['left', 'right']) {
    const { saved, wish } = wishes()
    await wish(
      { op: 'add', id: 'front', part: 'gable wall', on: 'board', at: [0, -10], size: [20, 21, 1] },
      { op: 'add', id: 'back', part: 'gable wall', on: 'board', at: [0, 10], turn: 180, size: [20, 21, 1] },
      { op: 'add', id: 'left', part: 'plain wall', on: 'board', at: [-10, 0], turn: 90, size: [20, 12, 1] },
      { op: 'add', id: 'right', part: 'plain wall', on: 'board', at: [10, 0], turn: 270, size: [20, 12, 1] })
    const grow = (id: string): Order => ({ op: 'change', id, size: [20, 16, 1] })
    const result = await wish(grow(first), grow(first === 'left' ? 'right' : 'left'))
    assert.deepEqual(saved.state.pieces.map(p => p.size[1]), [28, 28, 16, 16])
    assert.equal(result.line, undefined)
    assert.match((await wish(grow(first))).line ?? '', /wouldn't budge/)
  }
})

test('removal, undo and clear retire a size note even if the id returns', async () => {
  const mouse = { op: 'add', id: 'mouse', part: 'mouse', on: 'board' } satisfies Order
  const grow = { op: 'change', id: 'mouse', size: 3 } satisfies Order
  for (const last of [{ op: 'remove', id: 'mouse' }, { op: 'undo' }, { op: 'clear' }] satisfies Order[]) {
    const { wish, saved } = wishes()
    await wish(mouse)
    const result = await wish(grow, last)
    const answer = result.answers[0]
    assert.ok(answer?.status === 'placed' && answer.note?.why === 'limit')
    assert.deepEqual(saved.state.pieces.map(p => p.size[1]), last.op === 'undo' ? [3] : [])
    assert.equal(result.line, undefined)
  }
})

test('a window that grows to the requested width and height can stay thin', async () => {
  const { wish, saved } = wishes()
  await wish({ op: 'add', id: 'wall', part: 'plain wall', on: 'board' },
    { op: 'add', id: 'win', part: 'sugar window', on: 'wall', at: [0, 2] })
  assert.deepEqual(saved.state.pieces[1]?.size, [4, 5, 1])
  const result = await wish({ op: 'change', id: 'win', size: [5, 6, 2] })
  assert.deepEqual(saved.state.pieces[1]?.size.slice(0, 2), [5, 6])
  assert.equal(result.line, undefined)
})
