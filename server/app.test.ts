import { httpServer } from './index.ts'
import { Duplex } from 'node:stream'
import { once } from 'node:events'
import { flour, mixer, oven } from '../agent/santa.ts'
import { haiku, sol, type Gateway } from '../agent/connectors.ts'
import { openHouse } from '../rules/index.ts'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import test from 'node:test'
import assert from 'node:assert/strict'
import { addressOf, bakery, remix } from './app.ts'
import { fakeReply, fakes } from './fakes.ts'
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

test('a bad line is left out and the lines around it still land', async () => {
  const { call, create } = kitchen(fakes(fakeReply + 'and now the tree\n{"op":"add","id":"tree","part":"pine tr\n{"op":"add","id":"tree","part":"pine tree","on":"board","at":[-18,-10],"why":"pretty"}\n'))
  const end = await done(await call(await create() + '/say', { text: 'build' }))
  assert.equal(end.pieces, 2)
  assert.deepEqual(end.refused, [{ why: 'bad_order' }])
  assert.match(end.line!, /stick/)
})

test('an IPv4 visitor counts the same on a mapped socket', () => {
  assert.equal(addressOf('::ffff:192.0.2.1'), '192.0.2.1')
  assert.equal(addressOf('::ffff:0.1.0.1'), '0.1.0.1')
  assert.equal(addressOf('2001:db8::1'), addressOf('2001:0db8:0:0:fe::4'))
  assert.notEqual(addressOf('2001:db8::1'), addressOf('2001:db8:0:1::1'))
})

test('an answer with nothing to use is the cold oven, and words alone are a fine answer', async () => {
  const cold = kitchen(fakes('---\n[]\n'))
  const events = await lines(await cold.call(await cold.create() + '/say', { text: 'More icing' }))
  assert.deepEqual(events.map(e => e.t), ['heard', 'done'])
  assert.equal((events.at(-1) as { line: string }).line, oven)
  const asks = kitchen(fakes('Which window do you mean, the left one?'))
  const said = await lines(await asks.call(await asks.create() + '/say', { text: 'The other window' }))
  assert.deepEqual(said.map(e => e.t), ['heard', 'say', 'done'])
  assert.equal((said.at(-1) as { line?: string }).line, undefined)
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

test('hourly turn 61, daily turn 301, 20 houses and 10 village posts an hour', async () => {
  let now = Date.parse('2026-12-27T08:00:00Z')
  const { call, create, store } = kitchen(fakes(), new Store(':memory:', () => now))
  const say = await create() + '/say'
  const ip = { 'fly-client-ip': '2001:db8::1' }
  for (let n = 0; n < 60; n++) await done(await call(say, { text: '' }, ip))
  const blocked = await call(say, { text: '' }, { 'fly-client-ip': '2001:db8::2', 'x-forwarded-for': '192.0.2.9' })
  assert.equal(blocked.status, 429)
  assert.equal((await blocked.json()).error, 'too_many')
  const other = { 'fly-client-ip': '2001:db8:0:1::1' }
  assert.equal((await done(await call(say, { text: '' }, other))).line, mixer)
  for (const [kind, most] of [['house', 20], ['post', 10]] as const) {
    for (let n = 0; n < most; n++) assert.equal(store.admit('visitor', kind), true)
    assert.equal(store.admit('visitor', kind), false)
  }
  for (let i = 60; i < 300; i++) {
    if (i % 60 === 0) now += 3600_000
    assert.ok(store.admit(addressOf(ip['fly-client-ip']), 'turn'))
  }
  assert.equal(store.admit(addressOf(ip['fly-client-ip']), 'turn'), false)
  now += 24 * 3600_000
  assert.ok(store.admit(addressOf(ip['fly-client-ip']), 'turn'))
})

test('village snapshot, remix, guest isolation, duplicate reports and third address', async () => {
  const { call, store } = kitchen()
  const path = 'houses/' + villageHouse(store, 4).id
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
  assert.equal(snapshot.pieces, 5)
  assert.ok(!JSON.stringify(snapshot).includes('never publish'))
  const copy = await (await call('houses', { from: published.id }, stranger)).json()
  assert.deepEqual(copy.state.pieces, snapshot.state.pieces)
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

// Keep a connector between two frames until stop, close, or a test releases it.
function suspended(first = '') {
  const started = Promise.withResolvers<AbortSignal>()
  const release = Promise.withResolvers<void>()
  const gateway: Gateway = async (_service, _body, signal) => {
    started.resolve(signal)
    const bytes = new TextEncoder()
    return new Response(new ReadableStream({
      start(stream) {
        signal.addEventListener('abort', () => stream.error(signal.reason), { once: true })
        if (first) stream.enqueue(bytes.encode('data: ' + JSON.stringify({ choices: [{ delta: { content: first } }] }) + '\n\n'))
        void release.promise.then(() => {
          if (signal.aborted) return
          stream.enqueue(bytes.encode('data: {"usage":{"cost":0.01}}\n\ndata: [DONE]\n\n'))
          stream.close()
        })
      },
    }))
  }
  return { gateway, started: started.promise, release: release.resolve }
}

test('stop after one order saves it before the stream finishes and releases a waiting say', async () => {
  const hold = suspended(fakeReply)
  let calls = 0
  const { call, create } = kitchen((...args) => (++calls === 1 ? hold.gateway : fakes('All gone!\n---\n{"op":"undo"}\n'))(...args))
  const path = await create()
  const first = await call(path + '/say', { text: 'a snowman' })
  const signal = await hold.started
  const reader = first.body!.getReader()
  for (const t of ['heard', 'say', 'part']) {
    const next = await reader.read()
    assert.equal(JSON.parse(new TextDecoder().decode(next.value)).t, t)
  }
  assert.equal((await (await call(path)).json()).state.pieces.length, 1)
  const second = await call(path + '/say', { text: 'undo' }, { 'fly-client-ip': '192.0.2.1' })
  assert.equal(calls, 1)
  await call(path + '/stop', {})
  assert.ok(signal.aborted)
  const end = JSON.parse(new TextDecoder().decode((await reader.read()).value))
  assert.deepEqual(end, { t: 'done', rev: 1, pieces: 1, refused: [], open: true })
  assert.equal((await reader.read()).done, true)
  const events = await lines(second)
  assert.equal(calls, 2)
  assert.equal(events[0]?.rev, 1)
  assert.equal(events.at(-1)?.rev, 2)
  assert.equal((await (await call(path)).json()).state.pieces.length, 0)
})

test('page abort, reader cancel and shutdown abort the connector before the first order', async () => {
  for (const mode of ['abort', 'cancel', 'shutdown']) {
    const hold = suspended()
    const { call, create, app, store } = kitchen(hold.gateway)
    const path = await create()
    const before = store.house(path.slice(7), 'baker')
    const controller = new AbortController()
    const response = await call(path + '/say', { text: 'a snowman', sees: 'back' }, {}, controller.signal)
    const signal = await hold.started
    if (mode === 'abort') controller.abort()
    else if (mode === 'cancel') await response.body!.cancel()
    else app.close()
    assert.equal(signal.aborted, true)
    if (mode !== 'cancel') assert.equal((await done(response)).rev, 0)
    assert.deepEqual(store.house(path.slice(7), 'baker'), before)
  }
})

test('only three turns run, and another house from the same address also waits', async () => {
  const hold = suspended(fakeReply)
  let calls = 0
  const { call, create } = kitchen((...args) => { calls++; return hold.gateway(...args) })
  const replies = []
  for (const address of ['1', '1', '2', '3', '4']) {
    replies.push(await call(await create() + '/say', { text: 'snow' }, { 'fly-client-ip': '192.0.2.' + address }))
  }
  assert.equal(calls, 3)
  hold.release()
  for (const reply of replies) {
    const events = await lines(reply)
    assert.equal(events.at(-1)?.rev, 1)
    if (reply === replies.at(-1)) assert.equal(events[0]?.t, 'say')
  }
  assert.equal(calls, 5)
})

test('first byte timeout includes a stall after headers, for both connectors', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const audio of [true, false]) {
    const hold = suspended()
    const { call, create } = kitchen(hold.gateway)
    const response = await call(await create() + '/say', audio ? new Uint8Array([1]) : { text: 'a wish' },
      audio ? { 'content-type': 'audio/ogg' } : {})
    const signal = await hold.started
    t.mock.timers.tick(9_999)
    assert.equal(signal.aborted, false)
    t.mock.timers.tick(1)
    assert.equal(signal.aborted, true)
    const end = await done(response)
    assert.equal(end.line, audio ? mixer : oven)
    assert.equal(end.rev, 0)
  }
})

test('one retry before data, a bad line costs only itself, and the bill is paid once', async () => {
  let calls = 0
  const { call, create, store } = kitchen(async (...args) => {
    if (++calls === 1) throw Error('connection lost')
    return fakes(fakeReply + 'not JSON\n', '', 1.50)(...args)
  })
  const path = await create()
  const end = await done(await call(path + '/say', { text: 'snow' }))
  assert.equal(calls, 2)
  assert.equal(end.line, undefined)
  assert.equal(end.pieces, 1)
  assert.equal(store.model(), haiku)
  assert.equal((await (await call(path)).json()).rev, 1)
})

test('two failed connection attempts leave the previous house alone', async () => {
  for (const sound of [true, false]) {
    let attempts = 0
    const { call, create } = kitchen(async (...args) => {
      if (++attempts === 1) return fakes()(...args)
      throw Error('offline')
    })
    const path = await create()
    await done(await call(path + '/say', { text: 'snow' }))
    const before = await (await call(path)).json()
    const end = await done(await call(path + '/say', sound ? new Uint8Array([1]) : { text: 'a tree', sees: 'left' },
      sound ? { 'content-type': 'audio/mp4', 'x-sees': 'right' } : {}))
    assert.equal(attempts, 3)
    assert.equal(end.line, sound ? mixer : oven)
    assert.deepEqual(await (await call(path)).json(), before)
  }
})

test('wake, view, current pieces and only the last six exchanges reach Santa', async () => {
  const prompts: string[] = []
  let slept: number | undefined = 321
  const { call, create } = kitchen(async (...args) => {
    if (args[0] === 'openrouter') prompts.push(JSON.stringify(JSON.parse(String(args[1])).messages))
    return fakes(prompts.length < 2 ? fakeReply : 'Shall we add a mouse?\n---\n')(...args)
  }, undefined, () => { const seconds = slept; slept = undefined; return seconds })
  const path = await create()
  const events = await lines(await call(path + '/say', new Uint8Array([1]), { 'content-type': 'audio/mp4', 'x-sees': 'left' }))
  assert.deepEqual(events[0], { t: 'heard', text: 'A snowman out front', rev: 0, slept: 321 })
  assert.match(prompts[0]!, /nodded off by the oven/)
  assert.match(prompts[0]!, /look at the left side/)
  for (let i = 1; i <= 8; i++) await done(await call(path + '/say', { text: 'wish-' + i, sees: 'back' }))
  const last = prompts.at(-1)!
  assert.match(last, /snowman.*board/)
  assert.match(last, /look at the back side/)
  assert.doesNotMatch(last, /wish-1|nodded off by the oven/)
  assert.equal(last.match(/Shall we add a mouse/g)?.length, 6)
  assert.deepEqual(last.match(/wish-\d/g), ['wish-2', 'wish-3', 'wish-4', 'wish-5', 'wish-6', 'wish-7', 'wish-8'])
})

test('real Node HTTP parser, static page and streamed API over an in-memory socket', async t => {
  const dist = mkdtempSync(join(process.cwd(), '.page-'))
  t.after(() => rmSync(dist, { recursive: true }))
  writeFileSync(join(dist, 'index.html'), '<title>Gingerbread</title>')
  const { app } = kitchen()
  const server = httpServer(app, dist)
  async function exchange(path: string, body?: string) {
    let output = ''
    const socket = new Duplex({
      read() {},
      write(chunk, _, next) { output += chunk.toString(); next() },
    })
    server.emit('connection', socket)
    const finished = once(socket, 'finish')
    socket.push(Buffer.from([
      (body ? 'POST ' : 'GET ') + path + ' HTTP/1.1', 'Host: test', 'Connection: close', 'X-Guest: tab',
      'Content-Type: application/json', 'Content-Length: ' + Buffer.byteLength(body ?? ''), '', body ?? '',
    ].join('\r\n')))
    await finished
    socket.destroy()
    return output
  }
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'assets', 'page.js'), 'void 0')
  await t.test('bad escapes and NUL return 404', async () => {
    for (const path of ['/%00', '/bad%']) assert.match(await exchange(path), /404 Not Found/)
  })
  await t.test('cache built assets and revalidate the page', async () => {
    assert.match(await exchange('/assets/page.js'), /cache-control: public, max-age=31536000, immutable/i)
    for (const path of ['/', '/index.html']) assert.match(await exchange(path), /cache-control: no-cache/i)
  })
  const page = await exchange('/')
  assert.match(page, /200 OK/)
  assert.match(page, /script-src 'self';/)
  assert.match(page, /<title>Gingerbread<\/title>/)
  const created = await exchange('/api/houses', '{}')
  assert.match(created, /cache-control: no-store/i)
  const id = /"id":"([a-z0-9-]+)"/.exec(created)?.[1]
  assert.ok(id, created)
  const turn = await exchange('/api/houses/' + id + '/say', '{"text":"Snow"}')
  assert.match(turn, /application\/x-ndjson/)
  assert.deepEqual(turn.match(/"t":"[a-z]+"/g), ['"t":"heard"', '"t":"say"', '"t":"part"', '"t":"done"'])
  const missing = await exchange('/api/houses/absent')
  assert.match(missing, /404 Not Found/)
  assert.match(missing, /cache-control: no-store/i)
})

test('each village name passes a local filter then its own cheap review', async () => {
  let reviews = 0
  const { call, store } = kitchen(async (...args) => {
    reviews++
    const response = await fakes()(...args)
    return new Response((await response.text()).replace('"YES"', '"NO"'))
  })
  const publish = async (by: string) => call('village', { house: villageHouse(store).id, name: 'Sugar', by })
  assert.equal((await publish('x'.repeat(25))).status, 400)
  assert.equal((await (await publish('123 456 7890')).json()).by, 'A North Pole Baker')
  assert.equal(reviews, 0)
  assert.equal((await (await publish('Merry')).json()).name, 'The Peppermint Cottage')
  assert.equal(reviews, 2)
  assert.deepEqual({ ...store.db.prepare('SELECT model,cost FROM calls').get() }, { model: haiku, cost: 10_000_000 })
  for (let i = 0; i < 8; i++) assert.equal((await publish('Merry')).status, 200)
  assert.equal((await publish('Merry')).status, 429)
})

test('village pagination has a stable cursor and our own houses stay visible', async () => {
  const { call, store } = kitchen()
  const state = villageHouse(store).state
  const entries = Array.from({ length: 21 }, (_, i) => store.publish(state, String(i), 'Santa', 'house:' + i))
  store.db.prepare('UPDATE village SET ours=1 WHERE id=?').run(entries[0]!.id)
  const page = await (await call('village')).json()
  assert.equal(page.houses.length, 20)
  assert.equal(page.next, entries[1]!.id)
  assert.ok(!('state' in page.houses[0]))
  for (const address of ['a', 'b', 'c']) store.report(entries[0]!.id, address)
  store.publish(state, 'another', 'Santa', 'house:21')
  const last = await (await call('village?after=' + page.next)).json()
  assert.equal(last.houses.length, 1)
  assert.equal(last.houses[0].id, entries[0]!.id)
  assert.equal(last.next, undefined)
})

test('a wish from another address cannot pass an earlier wish waiting for this house', async () => {
  const hold = suspended(fakeReply)
  const seen: string[] = []
  const { call, create } = kitchen((...args) => {
    const messages = JSON.parse(String(args[1])).messages
    seen.push(JSON.parse(messages.at(-1).content).visitor)
    return hold.gateway(...args)
  })
  const one = await create(), two = await create()
  const a = await call(one + '/say', { text: 'first' })
  const b = await call(two + '/say', { text: 'second' })
  const c = await call(two + '/say', { text: 'third' }, { 'fly-client-ip': '192.0.2.1' })
  assert.deepEqual(seen, ['first'])
  hold.release()
  for (const response of [a, b, c]) await done(response)
  assert.deepEqual(seen.slice(0, 3), ['first', 'second', 'third'])
})

test('unbuilt writing icing stays out of the published house', async () => {
  const { call, store } = kitchen(fakes('How about a peppermint instead?\n---\n' +
    '{"op":"add","id":"sign","on":"board","part":"peppermint","text":"Private words"}'))
  const path = 'houses/' + villageHouse(store).id
  const end = await done(await call(path + '/say', { text: 'Private words' }))
  assert.equal(end.refused[0]?.why, 'not_yet')
  const post = await call('village', { house: path.slice(7), name: 'Snow', by: 'Baker' })
  assert.equal(post.status, 200)
  assert.doesNotMatch(await post.text(), /Private words/)
})

test('invalid Fly addresses share the socket limit', async () => {
  const { call } = kitchen()
  for (let n = 0; n <= 20; n++)
    assert.equal((await call('houses', {}, { 'fly-client-ip': 'visitor' + n })).status, n < 20 ? 200 : 429)
  assert.equal((await call('houses', {}, { 'fly-client-ip': '192.0.2.9' })).status, 200)
})

for (const limit of [2, 30]) test('waiting wishes stop at ' + limit, async t => {
  const hold = suspended()
  const { call, create, app } = kitchen(hold.gateway)
  t.after(() => { app.close(); hold.release() })
  const path = await create() + '/say'
  const say = (n: number) => call(path, { text: 'snow' }, { 'fly-client-ip': '192.0.2.' + (limit === 2 ? 1 : n) })
  for (let i = 0; i <= limit; i++) assert.equal((await say(i)).status, 200)
  const denied = await say(limit + 1)
  assert.equal(denied.status, 429)
  assert.equal((await denied.json()).error, 'too_many')
})

test('wish 200 lands, a queued wish sees the full board, then say returns too_long', async () => {
  const hold = suspended('Down it comes!\n---\n{"op":"clear"}\n')
  const { call, store } = kitchen(hold.gateway)
  const house = openHouse()
  for (let i = 1; i <= 199; i++) house.apply([i % 2 ? { op: 'add', part: 'snowman', id: 's', on: 'board' } : { op: 'clear' }], i)
  assert.equal(house.state().wishes.length, 199)
  const saved = store.create('baker', house.state())
  const say = () => call('houses/' + saved.id + '/say', { text: 'clear' })
  const first = await say(), next = await say()
  hold.release()
  const end = await done(first)
  assert.equal(end.rev, 1)
  assert.match((await done(next)).line!, /memories/)
  const blocked = await say()
  assert.equal(blocked.status, 400)
  const body = await blocked.json()
  assert.equal(body.error, 'too_long')
  assert.match(body.line, /fresh board.*village/)
  assert.equal(store.house(saved.id, 'baker')?.state.wishes.length, 200)
  assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get()?.n, 1)
})

function villageHouse(store: Store, count = 5) {
  const house = openHouse()
  for (let i = 0; i < count; i++)
    house.apply([{ op: 'add', id: 'sweet-' + i, part: 'peppermint', on: 'board', at: [i * 6 - 12, 0] }], 1)
  assert.equal(house.state().pieces.length, count)
  return store.create('baker', house.state())
}

test('the village needs five pieces and accepts each revision once, even on concurrent posts', async () => {
  const { call, store } = kitchen()
  const post = (house: string) => call('village', { house, name: 'Snow', by: 'Tilly' })
  assert.equal((await post(villageHouse(store, 4).id)).status, 400)
  const saved = villageHouse(store)
  const results = await Promise.all([post(saved.id), post(saved.id)])
  assert.equal(results.filter(r => r.ok).length, 1)
  assert.equal((await post(saved.id)).ok, false)
  saved.rev++
  store.save(saved)
  assert.equal((await post(saved.id)).status, 200)
  assert.equal(store.page(null).houses.length, 2)
})

test('the same revision cannot be published twice', async () => {
  const { call, store } = kitchen()
  const post = { house: villageHouse(store).id, name: 'Snow', by: 'Tilly' }
  assert.equal((await call('village', post)).status, 200)
  assert.equal((await call('village', post)).ok, false)
  assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get()?.n, 2)
})

test('reports are limited to twenty per address per hour', async () => {
  let now = Date.now()
  const { call, store } = kitchen(fakes(), new Store(':memory:', () => now))
  const id = store.publish(villageHouse(store).state, 'Snow', 'Tilly', 'house:0').id
  const report = () => call('village/' + id + '/report', {})
  for (let i = 0; i < 20; i++) assert.equal((await report()).status, 200)
  assert.equal((await report()).status, 429)
  now += 3600_000
  assert.equal((await report()).status, 200)
})

test('a house from the village starts with one wish and looks the same', () => {
  const kitchen = openHouse()
  for (let i = 0; i < 30; i++) kitchen.apply([{ op: 'add', id: 'drop-' + i, part: 'lemon gumdrop', on: 'board', at: [-20 + (i % 10) * 4, -8 + Math.floor(i / 10) * 8] }], i + 1)
  const state = kitchen.state()
  const copy = remix(state)
  assert.equal(state.wishes.length, 30)
  assert.equal(copy.wishes.length, 1)
  assert.deepEqual(copy.pieces, state.pieces)
})

test('the slip learns exactly which names changed and the village gets only the tag', async () => {
  const seen: string[] = []
  const { call, store } = kitchen(async (...args) => {
    const { messages } = JSON.parse(String(args[1]))
    assert.deepEqual(messages.map((m: { role: string }) => m.role), ['system', 'user'])
    const data = JSON.parse(messages[1].content)
    const value = data.by ?? data.name
    assert.deepEqual(Object.keys(data), data.by === undefined ? ['name'] : ['name', 'by'])
    seen.push(value)
    if (value === 'No check') throw Error('unavailable')
    const response = await fakes()(...args)
    if (value === 'Refused') return new Response((await response.text()).replace('"YES"', '"NO"'))
    return response
  })
  async function tag(name: string, by: string) {
    const result = await (await call('village', { house: villageHouse(store).id, name, by })).json()
    assert.doesNotMatch(JSON.stringify(result), /Refused|No check|<bad>/)
    const published = await (await call('village/' + result.id)).json()
    assert.equal(published.changed, undefined)
    assert.deepEqual([published.name, published.by], [result.name, result.by])
    return [result.name, result.by, result.changed]
  }
  const cottage = 'The Peppermint Cottage', baker = 'A North Pole Baker'
  assert.deepEqual(await tag('Lakeside Sauna', 'Phone Stranger'), ['Lakeside Sauna', 'Phone Stranger', []])
  assert.deepEqual(seen, ['Lakeside Sauna', 'Phone Stranger'])
  assert.deepEqual(await tag('Refused', 'Phone Stranger'), [cottage, 'Phone Stranger', ['name']])
  assert.deepEqual(await tag('Sugar', 'Refused'), ['Sugar', baker, ['by']])
  assert.deepEqual(await tag('<bad>', 'Snow'), [cottage, baker, ['name', 'by']])
  assert.ok(!seen.includes('<bad>'))
  assert.deepEqual(await tag('No check', 'Snow'), [cottage, 'Snow', ['name']])
  assert.deepEqual(await tag('No check', 'No check'), [cottage, baker, ['name', 'by']])
})

test('village names are checked together locally and in the second review', async () => {
  const reviews: [unknown, string][] = []
  const { call, store } = kitchen(async (...args) => {
    const { messages } = JSON.parse(String(args[1]))
    const data = JSON.parse(messages[1].content)
    reviews.push([data, messages[0].content])
    const response = await fakes()(...args)
    if (data.name === 'John' && data.by === 'Smith') return new Response((await response.text()).replace('"YES"', '"NO"'))
    return response
  })
  async function publish(name: string, by: string) {
    const response = await call('village', { house: villageHouse(store).id, name, by })
    assert.equal(response.status, 200)
    const result = await response.json()
    return [result.name, result.by, result.changed]
  }
  const baker = 'A North Pole Baker'
  const both = ['The Peppermint Cottage', baker, ['name', 'by']]
  assert.deepEqual(await publish('Fu', 'ck you'), both)
  assert.deepEqual(await publish('1234', '5678'), both)
  assert.equal(reviews.length, 0)
  assert.deepEqual(await publish('John', 'Smith'), ['John', baker, ['by']])
  assert.deepEqual(reviews.map(([data]) => data), [{ name: 'John' }, { name: 'John', by: 'Smith' }])
  assert.match(reviews[0]![1], /Check the house name/)
  assert.match(reviews[1]![1], /Judge only the baker name.*together with the house name/)
})
