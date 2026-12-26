import { Readable } from 'node:stream'
import { defineConfig, type Plugin } from 'vite'
import { createFake } from './web/fake.ts'

/** At home the page talks to a bakery that plays along. API=http://localhost:8080 sends it to the real server. */
const real = process.env.API

const bakery = (): Plugin => ({
  name: 'fake-bakery',
  apply: 'serve',
  configureServer(server) {
    if (real) return
    const answer = createFake({ pace: Number(process.env.PACE ?? 60) })
    server.middlewares.use('/api', async (req, res) => {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk as Buffer)
      const reply = await answer(
        new Request(`http://kitchen/api${req.url}`, {
          method: req.method ?? 'GET',
          headers: Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])),
          ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
        }),
      )
      res.writeHead(reply.status, Object.fromEntries(reply.headers))
      if (!reply.body) return void res.end()
      const body = Readable.fromWeb(reply.body as Parameters<typeof Readable.fromWeb>[0])
      res.on('close', () => body.destroy())
      body.pipe(res)
    })
  },
})

export default defineConfig({
  publicDir: 'web/public',
  plugins: [bakery()],
  // No data: addresses in the build, so that the content policy can stay strict.
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: real ? { proxy: { '/api': real } } : {},
})
