// Puts the committed code and the built page on the Sprite and starts it as a service that comes back on each wake.
// Usage: SPRITES_TOKEN=... node ops/deploy.ts          (the Sprite is "gingerbread"; SPRITE=other changes that)
//        SPRITES_TOKEN=... node ops/deploy.ts status
// It never opens the address to the world: that is a decision of a person.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const token = process.env.SPRITES_TOKEN
const sprite = process.env.SPRITE ?? 'gingerbread'
const root = process.env.APP_DIR ?? join(import.meta.dirname, '..')
const api = `https://api.sprites.dev/v1/sprites/${sprite}`
const home = '/home/sprite/app'
if (!token) throw new Error('SPRITES_TOKEN is missing')

async function call(method: string, path: string, body?: BodyInit, type = 'application/json'): Promise<string> {
  const answer = await fetch(api + path, {
    method,
    ...(body === undefined ? {} : { body }),
    headers: { authorization: `Bearer ${token}`, 'sprites-api-version': '2026-12-01', 'content-type': type },
    signal: AbortSignal.timeout(90_000),
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${text.slice(0, 400)}`)
  return text
}

/** Runs one shell line on the Sprite and gives back what it printed. */
async function run(command: string): Promise<string> {
  const text = await call('POST', '/exec', JSON.stringify({ command, timeout_ms: 60_000 }))
  let printed = ''
  let status: number | undefined
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const event = JSON.parse(line)
    if (typeof event.data === 'string') printed += event.data
    if (typeof event.exit_status === 'number') status = event.exit_status
    if (event.type === 'error') throw new Error(line.slice(0, 400))
  }
  if (status !== 0) throw new Error(`"${command.slice(0, 80)}" ended with ${status}: ${printed.slice(-400)}`)
  return printed.trim()
}

async function status() {
  const all = JSON.parse(await call('GET', ''))
  const service = JSON.parse(await call('GET', '/services/http')).data
  return { url: all.url, open: all.url_settings, state: all.status, ready: service.runtime.ready, runs: service.process.env.RELEASE }
}

async function deploy() {
  const sha = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  const tar = join(tmpdir(), `gingerbread-${process.pid}.tar`)
  try {
    execFileSync('git', ['-C', root, 'archive', '-o', tar, 'HEAD'])
    if (existsSync(join(root, 'dist'))) execFileSync('tar', ['-rf', tar, '-C', root, 'dist'])
    await call('PUT', `/fs/write?path=${encodeURIComponent('/home/sprite/app.tar')}`, readFileSync(tar), 'application/octet-stream')
  } finally {
    rmSync(tar, { force: true })
  }
  // The houses live in data/, beside the code and never inside a release.
  const next = `${home}/releases/${sha}-${Date.now()}`
  await run(`mkdir -p ${next} ${home}/data && tar -xf /home/sprite/app.tar -C ${next} && ln -sfn ${next} ${home}/current && rm /home/sprite/app.tar`)
  await call('PUT', '?', JSON.stringify({ config: { idle_timeout_ms: 300_000 } }))
  await call(
    'PUT',
    '/services/http',
    JSON.stringify({
      endpoint: { port: 8080, protocol: 'http' },
      restart: 'always',
      process: {
        argv: ['node', `${home}/current/server/index.ts`],
        cwd: `${home}/current`,
        env: { PORT: '8080', DATA_DIR: `${home}/data`, RELEASE: sha },
      },
    }),
  )
  await call('POST', '/services/http/restart')
  // Keep the newest three, so that the way back is one link.
  await run(`cd ${home}/releases && ls -1t | tail -n +4 | xargs -r rm -r --`)
  for (let i = 0; i < 20; i++) {
    const now = await status()
    if (now.ready === true && now.runs === sha) return now
    await new Promise((next) => setTimeout(next, 1000))
  }
  throw new Error('the service did not get ready in 20 seconds; look at: sprite-env service logs http')
}

console.log(JSON.stringify(process.argv[2] === 'status' ? await status() : await deploy(), null, 2))
