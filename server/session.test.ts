import { opus } from '../agent/connectors.ts'
import { bakery } from './app.ts'
import { Store } from './store.ts'
import { fakes } from './fakes.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { empty } from '../sculpt/index.ts'
import { Session, type Tools } from '../web/session.ts'

function page(fetch: Tools['fetch']) {
  const back: string[] = []
  const session = new Session({
    fetch,
    store: { getItem: () => null, setItem() {}, removeItem() {} },
    kitchen: { load() {}, play() {}, async settled() {}, async picture() { return 'photo' }, stop() {} },
    leaf: {
      note: () => ({ heard() {}, says() {}, adds() {}, slept() {}, end() {} }),
      working() {}, landing() {}, count() {}, open() {}, giveBack(words) { back.push(words) },
    },
  })
  return { session, back }
}

test('a broken queue stream gives typed words back until heard', async () => {
  const { session, back } = page(async path => path.endsWith('/say')
    ? new Response('{"t":"say","rev":0,"text":"One moment"}\n{"t":"say","rev":0,"text":""}\n')
    : Response.json({ id: 'one', rev: 0, state: empty(), open: true }))
  await session.say('a bear')
  assert.deepEqual(back, ['a bear'])
})

test('undo then add leaves the prior wish on both boards after another undo', async t => {
  const store = new Store(':memory:')
  const replies = ['{"id":"tree","shape":"pine tree"}', '{"id":"bell","shape":"ball"}',
    '{"undo":true}\n{"id":"star","shape":"star"}', '{"undo":true}']
  const app = bakery(store, (...args) => fakes('Snow!\n---\n' + replies.shift())(...args))
  t.after(() => { app.close(); store.db.close() })
  const { session } = page((path, init) => app.api(new Request('http://test' + path, init), '127.0.0.1'))
  for (const words of ['tree', 'bell', 'undo and add a star']) await session.say(words)
  const server = () => JSON.parse(String(store.db.prepare('SELECT data FROM houses').get()!.data)).state
  assert.deepEqual(session.state().board.lines.map(l => l.id), ['tree', 'star'])
  assert.deepEqual([session.state().before.length, server().before.length], [2, 2])
  await session.say('undo')
  assert.deepEqual(session.state().board.lines.map(l => l.id), ['tree'])
  assert.deepEqual(server(), session.state())
})

for (const silent of [false, true]) test(silent ? 'a silent look reloads repairs' : 'a long active look stays open', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ready = Promise.withResolvers<AbortSignal>()
  let stream: ReadableStreamDefaultController<Uint8Array>
  const send = (line: object) => stream.enqueue(new TextEncoder().encode(JSON.stringify(line) + '\n'))
  const done = { t: 'done', rev: 0, pieces: 0, refused: 0, open: true, look: true }
  const { session } = page(async (path, init) => {
    if (path.endsWith('/say')) return Response.json(done)
    if (path.endsWith('/look')) return new Response(new ReadableStream({
      start(out) {
        stream = out
        const signal = init!.signal!
        signal.addEventListener('abort', () => out.error(signal.reason))
        ready.resolve(signal)
      },
    }))
    return Response.json({ id: 'one', rev: path.endsWith('/one') ? 1 : 0, state: empty(), open: true })
  })
  const wish = session.say('a castle')
  const signal = await ready.promise
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(30_000)
  send({ t: 'say', rev: 0, text: 'A moment' })
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(silent ? 45_000 : 30_000)
  assert.equal(signal.aborted, silent)
  if (!silent) send({ ...done, look: false })
  await wish
  assert.equal(session.rev, silent ? 1 : 0)
})

test('the handover gives Sol time to answer after 25 silent seconds from Opus', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = new Store(':memory:')
  const app = bakery(store, async (...args) => {
    const signal = args[2]
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      setTimeout(resolve, JSON.parse(String(args[1])).model === opus ? 30_000 : 24_000)
    })
    return fakes()(...args)
  })
  t.after(() => { app.close(); store.db.close() })
  const { session } = page((path, init) => app.api(new Request('http://test' + path, init), '127.0.0.1'))
  const wish = session.say('a snowman')
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(25_000)
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(24_000)
  await wish
  assert.equal(session.rev, 1)
})
