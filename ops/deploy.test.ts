import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { activate, hasPage } from './deploy.ts'

function scratch(t: TestContext) {
  mkdirSync('.scratch', { recursive: true })
  const dir = mkdtempSync(join('.scratch', 'deploy-'))
  t.after(() => rmSync(dir, { recursive: true }))
  return dir
}

test('dist without index.html cannot be sent', t => {
  const dir = scratch(t)
  mkdirSync(join(dir, 'dist'))
  assert.equal(hasPage(dir), false)
  writeFileSync(join(dir, 'dist/index.html'), 'Hello')
  assert.equal(hasPage(dir), true)
})

const old = '/home/sprite/app/releases/abc1234-1'
const next = '/home/sprite/app/releases/def5678-2'
const start = () => activate('def5678', next, async () => {})

function sprite(t: TestContext, page: number, copy?: (command: string) => string) {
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
      if (command.includes('ops/backup.ts')) {
        try {
          return Response.json({ data: copy ? copy(command) : 'verified', exit_status: 0 })
        } catch {
          return Response.json({ exit_status: 1 })
        }
      }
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

for (const result of ['failed', 'unconfirmed']) test('no switch when backup is ' + result, async t => {
  const events = sprite(t, 200, () => {
    if (result === 'failed') throw Error('disk full')
    return ''
  })
  await assert.rejects(start(), /backup/i)
  assert.ok(events.some(e => e.includes('ops/backup.ts')))
  assert.equal(events.at(-1), 'rm -rf -- ' + next)
  assert.ok(!events.some(e => e.startsWith('ln -sfn') || e.startsWith('restart')))
})

test('a failed backup cannot remove the active release', async t => {
  const events = sprite(t, 200, () => { throw Error('disk full') })
  await assert.rejects(activate('abc1234', old), /already active/)
  assert.ok(events.some(e => e.includes('readlink')))
  assert.ok(!events.some(e => e.startsWith('rm -rf')))
})

test('copy the live WAL before switching, retain five backups and restore the printed one', async t => {
  const dir = scratch(t)
  const file = join(dir, 'bakery.sqlite')
  const live = new DatabaseSync(file)
  live.exec("PRAGMA journal_mode=WAL; CREATE TABLE houses(data TEXT); INSERT INTO houses VALUES('old')")
  const home = '/home/sprite/app/data'
  const events = sprite(t, 200, command => execSync(command.replace(next, '.').replaceAll(home, dir), { encoding: 'utf8' }))
  const log = t.mock.method(console, 'log', () => {})
  for (let i = 0; i < 6; i++) {
    live.prepare('UPDATE houses SET data=?').run('old' + i)
    await start()
  }
  live.exec("UPDATE houses SET data='new'")
  live.close()
  const copy = events.findIndex(e => e.includes('ops/backup.ts'))
  assert.ok(copy >= 0 && copy < events.indexOf('ln -sfn ' + next + ' /home/sprite/app/current'))
  const backups = readdirSync(dir).filter(f => /^bakery-\d+-def5678\.sqlite$/.test(f)).sort()
  assert.equal(backups.length, 5)
  const restore = log.mock.calls.flatMap(c => c.arguments).map(String).join('\n').split('\n').at(-1)!
  assert.ok(restore.includes(backups.at(-1)!))
  execSync(restore.replaceAll(home, dir))
  using restored = new DatabaseSync(file, { readOnly: true })
  assert.equal(restored.prepare('SELECT data FROM houses').get()?.data, 'old5')
})

test('an upgrade cannot use a missing database or a copy without houses', async t => {
  const dir = scratch(t)
  const events = sprite(t, 200, command => execSync(command.replace(next, '.').replaceAll('/home/sprite/app/data', dir),
    { encoding: 'utf8', stdio: 'pipe' }))
  await assert.rejects(start(), /backup/i)
  assert.deepEqual(readdirSync(dir), [])
  using wrong = new DatabaseSync(join(dir, 'bakery.sqlite'))
  wrong.exec('CREATE TABLE other(data TEXT)')
  await assert.rejects(start(), /backup/i)
  assert.deepEqual(readdirSync(dir), ['bakery.sqlite'])
  assert.ok(!events.some(e => e.startsWith('ln -sfn') || e.startsWith('restart')))
})

test('a failed copy clears its partial database and journal but keeps the last backup', t => {
  const dir = scratch(t)
  const name = 'bakery-1798420000000-def5678.sqlite'
  const previous = 'bakery-1798410000000-abc1234.sqlite'
  for (const file of [previous, name + '.partial', name + '.partial-journal'])
    writeFileSync(join(dir, file), 'incomplete')
  assert.throws(() => execSync(`node ops/backup.ts ${dir} ${name} upgrade`, { stdio: 'pipe' }), /unable to open database/)
  assert.deepEqual(readdirSync(dir), [previous])
})
