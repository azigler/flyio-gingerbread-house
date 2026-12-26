import test from 'node:test'
import assert from 'node:assert/strict'
import { bakery } from './app.ts'
import { fakes } from './fakes.ts'
import { Store } from './store.ts'
import type { SayLine } from './wire.ts'

function kitchen(gateway = fakes(), store = new Store(':memory:'), wake?: () => number | undefined) {
  const app = bakery(store, gateway, wake)
  async function call(path: string, body?: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) {
    const raw = body instanceof Uint8Array
    const request = new Request('http://test/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      body: raw ? new Uint8Array(body) : JSON.stringify(body),
      headers: { 'x-guest': 'baker', 'content-type': 'application/json', ...headers }, signal,
    })
    const response = await app.api(request, '127.0.0.1')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response
  }
  async function create() {
    return 'houses/' + (await (await call('houses', {})).json()).id
  }
  return { call, create, store, app }
}

async function lines(response: Response): Promise<SayLine[]> {
  assert.equal(response.status, 200)
  return (await response.text()).trim().split('\n').map(line => JSON.parse(line))
}

test('one whole turn through both fakes and a reload', async t => {
  const { call, create } = kitchen()
  const path = await create()
  const events = await lines(await call(path + '/say', new Uint8Array([1]), { 'content-type': 'audio/webm;codecs=opus' }))
  for (const event of events) t.diagnostic(JSON.stringify(event))
  assert.deepEqual(events.map(e => [e.t, e.rev]), [['heard', 0], ['say', 0], ['part', 1], ['done', 1]])
  const get = await (await call(path)).json()
  const part = events[2]
  assert.ok(part?.t === 'part' && part.answer.status === 'placed')
  assert.deepEqual(get.state.pieces, part.answer.pieces)
  assert.equal(get.rev, 1)
  assert.equal(get.state.pieces[0].id, 'snowman')
})

import { addressOf } from './app.ts'
import { fakeReply } from './fakes.ts'
import { flour, mixer, oven } from '../agent/santa.ts'
import { haiku, sol, type Gateway } from '../agent/connectors.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

async function done(response: Response) {
  const event = (await lines(response)).at(-1)
  assert.ok(event?.t === 'done')
  return event
}

test('empty audio skips both connectors', async () => {
  let calls = 0
  const { call, create } = kitchen(async (...args) => { calls++; return fakes()(...args) })
  const end = await done(await call(await create() + '/say', new Uint8Array(), { 'content-type': 'audio/mp4' }))
  assert.equal(calls, 0)
  assert.equal(end.line, mixer)
})

test('malformed coordinates cannot land an order', async () => {
  const { call, create } = kitchen(fakes(fakeReply.replace('[12,-18]', '["nonsense",0]')))
  const end = await done(await call(await create() + '/say', { text: 'build' }))
  assert.equal(end.rev, 0)
  assert.equal(end.line, oven)
})

test('an IPv4 visitor counts the same on a mapped socket', () => {
  assert.equal(addressOf('::ffff:192.0.2.1'), '192.0.2.1')
  assert.equal(addressOf('::ffff:0.1.0.1'), '0.1.0.1')
  assert.equal(addressOf('2001:db8::1'), addressOf('2001:0db8:0:0:fe::4'))
  assert.notEqual(addressOf('2001:db8::1'), addressOf('2001:db8:0:1::1'))
})

test('no speech leaks from a reply without the separator', async () => {
  const { call, create } = kitchen(fakes('meaningless noise'))
  const events = await lines(await call(await create() + '/say', { text: 'More icing' }))
  assert.deepEqual(events.map(e => e.t), ['heard', 'done'])
  assert.equal((events.at(-1) as { line: string }).line, oven)
})

test('silence, unsupported formats, unicode limits and all accepted media types', async () => {
  const calls: string[] = []
  const { call, create } = kitchen(async (...args) => {
    calls.push(args[0] + ':' + args[3])
    return fakes(undefined, '  ')(...args)
  })
  const say = await create() + '/say'
  for (const type of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg; codecs=opus']) {
    const end = await done(await call(say, new Uint8Array(1_000_000), { 'content-type': type }))
    assert.equal(end.line, mixer)
  }
  assert.equal((await call(say, new Uint8Array(1_000_001), { 'content-type': 'audio/ogg' })).status, 413)
  assert.equal((await call(say, new Uint8Array(1), { 'content-type': 'audio/wav' })).status, 400)
  assert.equal((await call(say, { text: '🍬'.repeat(501) })).status, 400)
  assert.equal((await done(await call(say, { text: '  ' }))).line, mixer)
  assert.deepEqual(calls, ['deepgram:audio/webm', 'deepgram:audio/mp4', 'deepgram:audio/ogg'])
  assert.equal((await done(await call(say, { text: '🍬'.repeat(500) }))).rev, 1)
})

test('usage survives restart, changes model at $1.50 PT, saves $8 until Jan 2 and closes at $24', async t => {
  const dir = mkdtempSync(join(process.cwd(), '.bakery-'))
  const file = join(dir, 'houses.sqlite')
  let time = Date.parse('2026-12-31T07:59:00Z')
  const costs = [1.50, 0.50, 14, 8]
  const models: string[] = []
  const gateway: Gateway = async (...args) => {
    const { model, max_tokens, reasoning } = JSON.parse(String(args[1]))
    models.push(model)
    assert.equal(max_tokens, 3500)
    assert.deepEqual(reasoning, model === sol ? { effort: 'low' } : { enabled: false })
    return fakes("I'd love to!\n---\n", '', costs.shift())(...args)
  }
  const start = () => kitchen(gateway, new Store(file, () => time))
  let k = start()
  t.after(() => { k.store.db.close(); rmSync(dir, { recursive: true }) })
  const path = await k.create()
  const say = () => k.call(path + '/say', { text: 'A dragon?' })
  assert.equal((await done(await say())).open, true)
  k.store.db.close()
  k = start()
  assert.equal((await done(await say())).open, true)
  time += 60_000
  assert.equal((await done(await say())).open, false)
  time = Date.parse('2027-01-02T07:59:59Z')
  assert.equal((await (await say()).json()).line, flour)
  time += 1000
  assert.equal((await done(await say())).line, flour)
  assert.deepEqual(models, [sol, haiku, sol, sol])
  assert.equal((await say()).status, 403)
  assert.equal((await (await k.call(path)).json()).open, false)
  assert.equal((await k.call('village')).status, 200)
})

test('hourly turn 41, daily turn 151 and separate five-per-hour limits', async () => {
  let now = Date.parse('2026-12-27T08:00:00Z')
  const { call, create, store } = kitchen(fakes(), new Store(':memory:', () => now))
  const say = await create() + '/say'
  const ip = { 'fly-client-ip': '2001:db8::1' }
  for (let n = 0; n < 40; n++) await done(await call(say, { text: '' }, ip))
  const blocked = await call(say, { text: '' }, { 'fly-client-ip': '2001:db8::2', 'x-forwarded-for': '192.0.2.9' })
  assert.equal(blocked.status, 429)
  assert.equal((await blocked.json()).error, 'too_many')
  const other = { 'fly-client-ip': '2001:db8:0:1::1' }
  assert.equal((await done(await call(say, { text: '' }, other))).line, mixer)
  for (const kind of ['house', 'post'] as const) {
    for (let n = 0; n < 5; n++) assert.equal(store.admit('visitor', kind), true)
    assert.equal(store.admit('visitor', kind), false)
  }
  for (let i = 40; i < 150; i++) {
    if (i % 40 === 0) now += 3600_000
    assert.ok(store.admit(addressOf(ip['fly-client-ip']), 'turn'))
  }
  assert.equal(store.admit(addressOf(ip['fly-client-ip']), 'turn'), false)
  now += 24 * 3600_000
  assert.ok(store.admit(addressOf(ip['fly-client-ip']), 'turn'))
})

test('village snapshot, remix, guest isolation, duplicate reports and third address', async () => {
  const { call, create, store } = kitchen()
  const path = await create()
  await done(await call(path + '/say', { text: 'never publish this conversation' }))
  const entry = { house: path.slice(7), name: 'Sugar Cottage', by: 'Tilly' }
  const stranger = { 'x-guest': 'other' }
  assert.equal((await call(path, undefined, stranger)).status, 404)
  assert.equal((await call('village', entry, stranger)).status, 404)
  const published = await (await call('village', entry)).json()
  const url = 'village/' + published.id
  assert.equal(published.name, entry.name)
  assert.equal(store.db.prepare('SELECT model FROM calls ORDER BY rowid DESC').get()?.model, haiku)
  await done(await call(path + '/say', { text: 'some more' }))
  const snapshot = await (await call(url, undefined, stranger)).json()
  assert.equal(snapshot.pieces, 1)
  assert.ok(!JSON.stringify(snapshot).includes('never publish'))
  const copy = await (await call('houses', { from: published.id }, stranger)).json()
  assert.deepEqual(copy.state, snapshot.state)
  assert.notEqual(copy.id, entry.house)
  const report = async (ip: string) => {
    const reply = await call(url + '/report', {}, { 'fly-client-ip': ip })
    assert.deepEqual(await reply.json(), { ok: true })
  }
  await report('2001:db8::1')
  await report('2001:db8::2')
  await report('192.0.2.1')
  assert.equal((await call(url)).status, 200)
  assert.equal((await (await call('village')).json()).houses.length, 1)
  await report('192.0.2.2')
  assert.equal((await call(url)).status, 404)
  assert.equal((await (await call('village')).json()).houses.length, 0)
  assert.equal((await call('houses', { from: published.id })).status, 404)
})
