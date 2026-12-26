import test from 'node:test'
import assert from 'node:assert/strict'
import { openHouse } from '../rules/index.ts'
import type { Answer, OpenHouse, Order, Why } from '../rules/types.ts'
import { haiku, sol, type Gateway } from '../agent/connectors.ts'
import { mixer, oven } from '../agent/santa.ts'
import { readOrders } from '../agent/orders.ts'
import { fakes, fakeReply } from './fakes.ts'
import { turn } from './turn.ts'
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
