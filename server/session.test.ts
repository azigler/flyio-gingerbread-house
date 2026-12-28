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
