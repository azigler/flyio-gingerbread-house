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
