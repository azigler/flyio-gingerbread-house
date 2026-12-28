// Puts the committed code and the built page on the Sprite and starts it as a service that comes back on each wake.
// Usage: SPRITES_TOKEN=... node ops/deploy.ts          (the Sprite is "gingerbread"; SPRITE=other changes that)
//        SPRITES_TOKEN=... node ops/deploy.ts status
// It never opens the address to the world: that is a decision of a person.
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const token = process.env.SPRITES_TOKEN
const sprite = process.env.SPRITE ?? 'gingerbread'
const root = process.env.APP_DIR ?? join(import.meta.dirname, '..')
const api = `https://api.sprites.dev/v1/sprites/${sprite}`
const home = '/home/sprite/app'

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

export function hasPage(dir: string) {
  return statSync(join(dir, 'dist/index.html'), { throwIfNoEntry: false })?.isFile() === true
}

async function deploy() {
  if (!hasPage(root)) throw Error('Missing dist/index.html. Run npm run build first.')
  const sha = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  const tar = join(tmpdir(), `gingerbread-${process.pid}.tar`)
  try {
    execFileSync('git', ['-C', root, 'archive', '-o', tar, 'HEAD'])
    execFileSync('tar', ['-rf', tar, '-C', root, 'dist'])
    await call('PUT', `/fs/write?path=${encodeURIComponent('/home/sprite/app.tar')}`, readFileSync(tar), 'application/octet-stream')
  } finally {
    rmSync(tar, { force: true })
  }
  // The houses live in data/, beside the code and never inside a release.
  const next = `${home}/releases/${sha}-${Date.now()}`
  return activate(sha, next)
}

async function restart(sha: string) {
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
}

async function servesPage(url: string) {
  const page = new URL('/', url)
  if (page.protocol !== 'https:') throw Error('Expected an HTTPS service URL')
  const response = await fetch(page, {
    headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  await response.body?.cancel()
  return response.status === 200
}

async function snapshot(next: string, sha: string, first: boolean) {
  const dir = `${home}/data`
  const name = `bakery-${Date.now()}-${sha}.sqlite`
  const result = await run(`node ${next}/ops/backup.ts ${dir} ${name} ${first ? 'first' : 'upgrade'}`)
  if (first && result === 'first install') return
  if (result !== 'verified') throw Error('Unconfirmed database backup')
  console.log('To restore on the Sprite with http stopped, run this line before starting the old release:')
  console.log(`node --input-type=module -e 'import {DatabaseSync,backup} from "node:sqlite"; ` +
    `using db=new DatabaseSync("${dir}/${name}",{readOnly:true}); await backup(db,"${dir}/bakery.sqlite")'`)
}

export async function activate(sha: string, next: string, wait = () => new Promise(resolve => setTimeout(resolve, 1000))) {
  const release = /^\/home\/sprite\/app\/releases\/([a-f0-9]+)-\d+$/
  if (release.exec(next)?.[1] !== sha) throw Error('Unknown new release path')
  await run(`mkdir -p ${home}/releases ${home}/data && mkdir ${next} && tar -xf /home/sprite/app.tar -C ${next} && rm /home/sprite/app.tar`)
  await call('PUT', '?', JSON.stringify({ config: { idle_timeout_ms: 300_000 } }))
  const current = `${home}/current`
  const previous = await run(`if [ -L ${current} ]; then readlink -f ${current}; fi`)
  const priorSha = release.exec(previous)?.[1]
  if (previous && !priorSha) throw Error('Unknown current release path')
  if (previous === next) throw Error('Release already active')
  try {
    await snapshot(next, sha, !previous)
  } catch (error) {
    await run(`rm -rf -- ${next}`)
    throw error
  }
  let ready
  try {
    await run(`ln -sfn ${next} ${current}`)
    await restart(sha)
    for (let i = 0; i < 20; i++) {
      const now = await status()
      if (now.ready === true && now.runs === sha && await servesPage(now.url).catch(() => false)) {
        ready = now
        break
      }
      await wait()
    }
    if (!ready) throw Error('The service did not get ready. Check sprite-env service logs http')
  } catch (error) {
    if (priorSha) {
      await run(`ln -sfn ${previous} ${current}`)
      await restart(priorSha)
    } else {
      await run(`if [ "$(readlink ${current})" = "${next}" ]; then unlink ${current}; fi`)
    }
    throw error
  }
  // Only a proven release can retire older ones.
  await run(`cd ${home}/releases && ls -1t | tail -n +4 | xargs -r rm -r --`)
  return ready
}

if (import.meta.main) {
  if (!token) throw new Error('SPRITES_TOKEN is missing')
  console.log(JSON.stringify(process.argv[2] === 'status' ? await status() : await deploy(), null, 2))
}
