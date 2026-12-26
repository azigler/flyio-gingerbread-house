import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { activate, hasPage } from './deploy.ts'

test('dist without index.html cannot be sent', t => {
  const dir = mkdtempSync(join(process.cwd(), '.deploy-'))
  t.after(() => rmSync(dir, { recursive: true }))
  mkdirSync(join(dir, 'dist'))
  assert.equal(hasPage(dir), false)
  writeFileSync(join(dir, 'dist/index.html'), 'Hello')
  assert.equal(hasPage(dir), true)
})

const old = '/home/sprite/app/releases/abc1234-1'
const next = '/home/sprite/app/releases/def5678-2'
const start = () => activate('def5678', next, async () => {})

function sprite(t: TestContext, page: number) {
  const events: string[] = []
  let release = 'abc1234'
  let auth: string | null = null
  t.mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit) => {
    const url = new URL(input)
    const header = new Headers(init.headers).get('authorization')
    if (url.hostname === 'bakery.test') {
      events.push([init.method ?? 'GET', url.pathname, !!auth && header === auth, page].join(' '))
      return new Response('page', { status: page })
    }
    assert.equal(url.hostname, 'api.sprites.dev')
    assert.ok(header?.startsWith('Bearer '))
    auth = header
    if (url.pathname.endsWith('/exec')) {
      const { command } = JSON.parse(String(init.body))
      events.push(command)
      return Response.json({ data: command.includes('readlink') ? old : '', exit_status: 0 })
    }
    if (url.pathname.endsWith('/restart')) events.push('restart ' + release)
    if (url.pathname.endsWith('/services/http')) {
      if (init.method === 'PUT') release = JSON.parse(String(init.body)).process.env.RELEASE
      return Response.json({ data: { runtime: { ready: true }, process: { env: { RELEASE: release } } } })
    }
    return Response.json({ url: 'https://bakery.test' })
  })
  return events
}

test('prune only after the service serves the page with Bearer auth', async t => {
  const events = sprite(t, 200)
  await start()
  const page = events.indexOf('GET / true 200')
  assert.ok(page > events.indexOf('restart def5678') && page >= 0)
  assert.ok(events.findIndex(e => e.includes('tail -n')) > page)
})

test('a ready service with a missing page rolls back and restarts without pruning', async t => {
  const events = sprite(t, 404)
  await assert.rejects(start(), /ready/)
  assert.ok(events.includes('GET / true 404'))
  assert.equal(events.some(e => e.includes('tail -n')), false)
  const restored = events.findIndex(e => e.includes('ln -sfn ' + old))
  assert.ok(restored > events.indexOf('restart def5678'))
  assert.equal(events.at(-1), 'restart abc1234')
})
