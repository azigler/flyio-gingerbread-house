import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { empty } from '../sculpt/index.ts'
import { opus, sol, type Gateway } from '../agent/connectors.ts'
import { mixer, oven } from '../agent/santa.ts'
import { readOrders, unsafe } from '../agent/orders.ts'
import { fakes, fakeReply } from './fakes.ts'
import { turn } from './turn.ts'
import { Store } from './store.ts'
import type { SayLine } from './wire.ts'

test('clear and undo after reload recover a whole wish, not its final order', async () => {
  const store = new Store(':memory:')
  const { id } = store.create('guest', empty())
  const ask = async (raw: string) => {
    const house = store.house(id, 'guest')!
    await turn(store, fakes(raw), house, { text: 'more' }, new AbortController().signal, () => {})
    return store.house(id, 'guest')!.state
  }
  const two = await ask(fakeReply + '{"id":"tree","shape":"pine tree","at":[-12,0,0]}\n')
  assert.equal(two.board.lines.length, 2)
  assert.equal((await ask('Down it comes!\n---\n{"clear":true}')).board.lines.length, 0)
  assert.deepEqual(await ask('Back it comes!\n---\n{"undo":true}'), two)
  assert.equal((await ask('All gone!\n---\n{"undo":true}')).board.lines.length, 0)
})

test('audio duration settles and the ten hour limit leaves typing open', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', empty())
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
  const parts: string[] = []
  async function* deltas() {
    yield 'More gumdrops it is! Mrs. '
    assert.deepEqual(speech, ['More gumdrops it is!'])
    yield 'Claus is away.\n--'
    yield '-\n{"undo":true}\n'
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
  const order = '\n---\n{"undo":true}\n'
  for (const bad of ['Call (123) 456-7890.', 'Try 145 Candy Lane.', '[{"a":1}]']) assert.equal(await spoken(bad + order), '')
  assert.equal(await spoken('Ho ho! Call (123) 456-7890. Mrs. Claus will love it.' + order), 'Ho ho! Mrs. Claus will love it.')
  assert.equal(await spoken('One! Two! Three! Four!' + order), 'One! Two! Three!')
  assert.equal(await spoken('An oh-so-cozy cottage it is.\nWith **snow** on top.' + order), 'An oh-so-cozy cottage it is. With snow on top.')
})

test('a refused recording costs nothing and the ears stay open', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', empty())
  const deaf: Gateway = async () => new Response('no', { status: 400 })
  for (let i = 0; i < 20; i++)
    await turn(store, deaf, saved, { audio: new Uint8Array(1_000_000), type: 'audio/ogg' }, new AbortController().signal, () => {})
  assert.equal(store.db.prepare('SELECT total(seconds) s FROM audio').get()?.s, 0)
})

test('a very loud Santa does not hold up the kitchen', async () => {
  const began = performance.now()
  async function* deltas() { for (let i = 0; i < 4000; i++) yield '!'; yield ' Hello there.\n---\n{"undo":true}\n' }
  let orders = 0
  await readOrders(deltas(), () => {}, () => { orders++ })
  assert.equal(orders, 1)
  assert.ok(performance.now() - began < 1500, `${performance.now() - began} ms`)
})

test('a retry reserves again before sending and zero cost keeps the reserve', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', empty())
  const totals: unknown[] = []
  await turn(store, async (...args) => {
    totals.push(store.db.prepare('SELECT sum(cost) n FROM calls').get()?.n)
    if (totals.length === 1) throw Error('lost')
    return fakes(fakeReply, '', 0)(...args)
  }, saved, { text: 'snow' }, new AbortController().signal, () => {})
  assert.deepEqual(totals, [500_000_000, 650_000_000])
  assert.equal(store.db.prepare('SELECT sum(cost) n FROM calls').get()?.n, 650_000_000)
})

test('a lost low-rate recording reserves its bytes and counts toward the dollar limit', async () => {
  const store = new Store(':memory:', () => Date.parse('2026-12-27T12:00:00Z'))
  const saved = store.create('guest', empty())
  const stop = new AbortController()
  await turn(store, async () => { stop.abort(); throw Error('lost') }, saved,
    { audio: new Uint8Array(900_000), type: 'audio/ogg' }, stop.signal, () => {})
  assert.equal(store.db.prepare('SELECT sum(seconds) n FROM audio').get()?.n, 1200)
  store.db.exec("INSERT INTO calls(day,model,cost) VALUES('2026-12-25', 'prior', 23764000000)")
  assert.equal(store.model(), sol)
  store.db.exec('UPDATE calls SET cost=cost+1')
  assert.equal(store.model(), null)
})

test('a code fence without a separator stays out of speech', async () => {
  async function* deltas() { yield 'Lovely!\n\x60\x60\x60json\n{"clear":true}\n\x60\x60\x60' }
  assert.equal(await readOrders(deltas(), () => {}, () => {}), 'Lovely!')
})

test('Santa can count candy and mention St. Nick without repeating contact details', () => {
  for (const text of ["I'll line 6 candy canes along the lane for you!", "…2 doors, or my name isn't St. Nick!", "24 - 18 - 16"])
    assert.equal(unsafe(text), false, text)
  for (const text of ['Call (123) 456-7890.', '145 Candy Lane', '123-4567']) assert.equal(unsafe(text), true, text)
})

test('only accepted lines stream, and only more than a quarter refused gets a sorry', async () => {
  for (const good of [0, 2, 3, 8]) {
    const store = new Store(':memory:')
    const saved = store.create('guest', empty())
    const events: SayLine[] = []
    const answer = 'A sweet little flock!\n---\n{"use":"missing"}\n' + '{"shape":"ball"}\n'.repeat(good)
    await turn(store, fakes(answer), saved, { text: 'birds' }, new AbortController().signal, e => events.push(e))
    const end = events.at(-1)
    assert.ok(end?.t === 'done')
    assert.equal(end.refused, 1)
    assert.equal(end.pieces, good)
    assert.equal(events.filter(e => e.t === 'part').length, good)
    assert.equal(!!end.line, good < 3)
    assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get()?.n, 1)
    store.db.close()
  }
})

test('show and a refused line leave the undo step for the first edit', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', empty())
  async function ask(reply: string) {
    const events: SayLine[] = []
    await turn(store, fakes(reply), saved, { text: 'snow' }, new AbortController().signal, e => events.push(e))
    return events.filter(e => e.t === 'part')
  }
  await ask(fakeReply + '{"id":"tree","shape":"pine tree"}')
  const before = saved.state
  const parts = await ask('A rosy coat!\n---\n{"show":"snowman"}\n{"remove":"absent"}\n' +
    '{"change":"snowman","color":"#abc"}\n{"remove":"tree"}')
  assert.deepEqual(parts.map(e => [e.rev, e.op.op]), [[2, 'show'], [3, 'change'], [4, 'remove']])
  assert.deepEqual(saved.state.board.lines, [{ id: 'snowman', body: { ...before.board.lines[0]!.body, color: '#aabbcc' } }])
  await ask('Back again!\n---\n{"undo":true}')
  assert.deepEqual(saved.state, before)
  store.db.close()
})

test('Stop charges for written output on either model and never calls a second model', async () => {
  for (const model of [opus, sol]) {
    const store = new Store(':memory:')
    if (model === sol) store.db.exec("INSERT INTO calls(day,model,cost) VALUES('today','prior',17000000000)")
    const prices: number[] = []
    for (const amount of [1, 5]) {
      const saved = store.create('guest', empty())
      const stop = new AbortController()
      const reply = 'Snow!\n---\n' + '{"shape":"ball"}\n'.repeat(10)
      await turn(store, fakes(reply), saved, { text: 'snow' }, stop.signal, e => {
        if (e.t === 'part' && e.rev === amount) stop.abort()
      })
      assert.equal(saved.rev, amount)
      const row = store.db.prepare('SELECT model,cost FROM calls ORDER BY rowid DESC').get()!
      assert.equal(row.model, model)
      prices.push(Number(row.cost))
    }
    assert.ok(prices[0]! > 0 && prices[1]! > prices[0]! && prices[1]! < 50_000_000)
    assert.equal(store.db.prepare("SELECT count(*) n FROM calls WHERE model!='prior'").get()?.n, 2)
    store.db.close()
  }
})

test('a broken stream after a byte keeps the work and never falls back', async () => {
  const store = new Store(':memory:')
  const saved = store.create('guest', empty())
  const events: SayLine[] = []
  const gateway: Gateway = async () => new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: fakeReply } }] }) + '\n\n')
  await turn(store, gateway, saved, { text: 'snow' }, new AbortController().signal, e => events.push(e))
  const last = events.at(-1)
  assert.ok(last?.t === 'done' && last.line === oven && last.pieces === 1)
  assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get()?.n, 1)
  store.db.close()
})

test('every fixture streams to the last line, including both halves of the split octopus line', async t => {
  const store = new Store(':memory:')
  t.after(() => store.db.close())
  const builds = new URL('../fixtures/builds/', import.meta.url)
  const files = readdirSync(builds).filter(file => file.endsWith('.txt'))
  assert.equal(files.length, 40)
  let parts = 0, refused = 0
  for (const file of files) {
    const saved = store.create('guest', empty())
    const answer = readFileSync(new URL(file, builds), 'utf8')
    const events: SayLine[] = []
    await turn(store, fakes(answer), saved, { text: file }, new AbortController().signal, e => events.push(e))
    const end = events.at(-1)
    assert.ok(end?.t === 'done' && end.look && !end.line, file)
    const accepted = events.filter(e => e.t === 'part').length
    assert.equal(accepted + end.refused, answer.trim().split('---\n')[1]!.split('\n').length, file)
    assert.equal(end.refused, file === 'octopus--r3-opus.txt' ? 2 : 0, file)
    assert.deepEqual(store.house(saved.id, 'guest')!.state, saved.state, file)
    parts += accepted
    refused += end.refused
  }
  t.diagnostic(`${files.length} builds, ${parts} accepted lines, ${refused} refused`)
})
