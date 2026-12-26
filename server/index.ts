import { createServer } from 'node:http'
import { createReadStream, mkdirSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { connectors } from '../agent/connectors.ts'
import { bakery } from './app.ts'
import { fakes } from './fakes.ts'
import { Store } from './store.ts'

function startup() {
  try { return connectors() }
  catch (error) {
    if (process.env.RELEASE || (error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw Error('Cannot discover Sprite connectors')
    console.log('Local bakery with fake connectors')
    return fakes()
  }
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon',
}
export function httpServer(app: ReturnType<typeof bakery>, root = resolve('dist')) {
  return createServer(async (req, res) => {
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader('x-content-type-options', 'nosniff')
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      const url = new URL('http://localhost' + req.url)
      if (url.pathname.startsWith('/api/')) {
        res.setHeader('cache-control', 'no-store')
        const request = new Request(url, {
          method: req.method, headers: req.headers as Record<string, string>, signal: controller.signal,
          ...(req.method === 'POST' ? { body: req.iterator({ destroyOnReturn: false }) as unknown as BodyInit, duplex: 'half' as const } : {}),
        })
        const reply = await app.api(request, req.socket.remoteAddress ?? 'localhost')
        req.resume()
        res.writeHead(reply.status, Object.fromEntries(reply.headers))
        if (reply.body) await pipeline(reply.body, res)
        else res.end()
        return
      }
      const path = resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname))
      if (path.includes('\0') || !path.startsWith(root + sep) || !(await stat(path)).isFile()) {
        res.writeHead(404).end()
        return
      }
      if (path.startsWith(join(root, 'assets') + sep))
        res.setHeader('cache-control', 'public, max-age=31536000, immutable')
      else if (path === join(root, 'index.html')) res.setHeader('cache-control', 'no-cache')
      res.setHeader('content-type', mime[extname(path)] ?? 'application/octet-stream')
      if (req.method === 'HEAD') res.end()
      else await pipeline(createReadStream(path), res)
    } catch (error) {
      if (res.headersSent || res.destroyed) res.destroy()
      else if (error instanceof URIError || (error as NodeJS.ErrnoException).code === 'ENOENT') res.writeHead(404).end()
      else res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'bad_request', line: "I dropped my spoon! Please try again." }))
    }
  })
}

if (import.meta.main) {
  const data = process.env.DATA_DIR ?? './data'
  mkdirSync(data, { recursive: true })
  const store = new Store(join(data, 'bakery.sqlite'))
  let last = Date.now(), slept: number | undefined
  function tick() {
    const now = Date.now()
    if (now - last > 10_000) slept = Math.round((now - last) / 1000)
    last = now
  }
  setInterval(tick, 5000).unref()
  const app = bakery(store, startup(), () => {
    tick()
    const seconds = slept
    slept = undefined
    return seconds
  })

  const server = httpServer(app)
  server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0')
  process.once('SIGTERM', () => {
    app.close()
    server.close(() => store.db.close())
    setTimeout(() => server.closeAllConnections(), 8000).unref()
  })
}
