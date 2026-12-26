// Run against a local production build under Studio's browser lock and heavy slot.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [siteArg, benchArg, evidenceArg, mode = 'join'] = process.argv.slice(2)
assert(siteArg && benchArg && evidenceArg && ['join', 'benchmark', 'runtime'].includes(mode),
  'usage: node tests/scene-proof.mjs BUILT_SITE BENCH_JSONL EVIDENCE_DIR [join|benchmark|runtime]')
const toolHome = process.env.STUDIO_TOOLS ?? resolve(homedir(), 'studio-monogon', 'tools')
const { launch, serve, watchConsole } = await import(pathToFileURL(resolve(toolHome, 'motion-proof/lib.mjs')).href)

const houses = [
  [0, 'Simple cottage', 'simple-cottage'],
  [1, 'Crooked cottage', 'crooked-cottage'],
  [2, 'Castle', 'castle'],
  [4, 'Chapel', 'chapel'],
  [6, 'Amsterdam house', 'amsterdam'],
  [8, 'Station', 'station'],
  [9, 'Long house', 'long-house'],
  [11, 'Striped bakery', 'striped-bakery'],
  [16, 'Thatch cottage', 'thatch-cottage'],
  [18, 'Surprise cottage', 'surprise-cottage'],
]
const rows = (await readFile(benchArg, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
const evidence = resolve(evidenceArg)
const phone = { width: 390, height: 664 }
const sizes = [
  ['phone', phone],
  ['upright-full', { width: 390, height: 844 }],
  ['sideways', { width: 740, height: 360 }],
  ['laptop', { width: 1440, height: 900 }],
]
const scenarios = mode === 'benchmark'
  ? houses.map(([row, name, file]) => ({ row, name, file, viewport: phone }))
  : (mode === 'join' ? sizes : sizes.slice(0, 1))
      .map(([file, viewport]) => ({ row: mode === 'runtime' ? 11 : 4, name: file, file, viewport }))
await mkdir(evidence, { recursive: true })

async function checkRuntime(page, count) {
  const readDraws = () => page.evaluate(() => window.proofDraws)
  const active = await readDraws()
  await page.waitForFunction((draws) => window.proofDraws > draws, active)
  const hidden = await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    return window.proofDraws
  })
  await page.waitForTimeout(350)
  assert.equal(await readDraws(), hidden, 'hidden page submits no draws')
  await page.evaluate(() => {
    delete document.hidden
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForFunction((draws) => window.proofDraws > draws, hidden)

  await page.evaluate(() => {
    const gl = document.querySelector('#table').getContext('webgl2')
    window.proofContext = gl.getExtension('WEBGL_lose_context')
    if (!window.proofContext) throw new Error('WEBGL_lose_context is unavailable')
    window.proofContext.loseContext()
  })
  await page.waitForFunction(() => document.querySelector('#table').dataset.sceneState === 'lost')
  await page.waitForTimeout(200)
  await page.evaluate(() => {
    window.scene.load({ v: 1, sees: 'front', pieces: [], wishes: [] })
    window.proofContext.restoreContext()
  })
  await page.waitForFunction((expected) =>
    document.querySelector('#table').dataset.sceneState === 'ready' && window.scene.partsDrawn === expected, count)
  const restored = await readDraws()
  await page.waitForFunction((draws) => window.proofDraws > draws, restored)
  return { hiddenDraws: 0, restoredPieces: count }
}

async function capture(browser, origin, { row, name, file, viewport }) {
  const state = rows[row]?.state
  assert(state?.pieces?.length > 0, `bench row ${row} (${name}) must contain a house`)
  const mobile = viewport.width < 900
  const context = await browser.newContext({
    viewport, deviceScaleFactor: mobile ? 3 : 1, isMobile: mobile, hasTouch: mobile,
  })
  const requests = []
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin) {
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (url.pathname === '/api/houses/bench' && route.request().method() === 'GET') {
        return route.fulfill({ json: { id: 'bench', rev: 1, open: true, state } })
      }
    }
    requests.push(`${route.request().method()} ${url.href}`)
    await route.abort()
  })
  await context.addInitScript((instrumentDraws) => {
    localStorage.setItem('ginger.house', 'bench')
    localStorage.setItem('ginger.tour', '1')
    if (!instrumentDraws) return
    window.proofDraws = 0
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = WebGL2RenderingContext.prototype[name]
      WebGL2RenderingContext.prototype[name] = function (...args) {
        window.proofDraws++
        return draw.apply(this, args)
      }
    }
  }, mode === 'runtime')
  const page = await context.newPage()
  const consoleLines = watchConsole(page)
  try {
    await page.goto(origin)
    await page.waitForFunction((expected) =>
      document.querySelector('#table')?.dataset.sceneState === 'ready' &&
      window.scene?.partsDrawn === expected && window.scene.calls > 10 &&
      window.scene.frameTime5s.samples >= 3, state.pieces.length, { timeout: 60_000 })
    // Let the initial camera movement settle even under a slow software rasterizer.
    await page.waitForTimeout(1450)
    const canvas = page.locator('#table')
    await canvas.screenshot({ path: resolve(evidence, file + '.png'), scale: 'css', timeout: 30_000 })
    const readout = await page.evaluate(() => {
      const { partsDrawn, calls, triangles, pixelRatio } = window.scene
      const canvases = Array.from(document.querySelectorAll('canvas'), (c) => {
        const { width, height } = c.getBoundingClientRect()
        return { id: c.id, width, height }
      })
      return { partsDrawn, calls, triangles, pixelRatio, canvases }
    })
    assert(readout.triangles > 1000, 'the readout measures a rendered kitchen')
    assert(readout.pixelRatio > 0 && readout.pixelRatio <= 2, 'pixel ratio stays in range')
    if (mode === 'benchmark') {
      assert(readout.calls <= 90, `${name} exceeds the draw-call budget`)
      assert(readout.triangles <= 150000, `${name} exceeds the triangle budget`)
    }
    const runtime = mode === 'runtime' ? await checkRuntime(page, state.pieces.length) : undefined
    if (runtime) {
      await canvas.screenshot({ path: resolve(evidence, 'restored.png'), scale: 'css', timeout: 30_000 })
    }
    assert.deepEqual(requests, [], `unexpected requests in ${name}`)
    assert.deepEqual(consoleLines, [], `console in ${name}`)
    return { name, file, ...readout, consoleLines: consoleLines.length, runtime }
  } catch (error) {
    if (consoleLines.length) console.error(name, consoleLines)
    throw error
  } finally {
    await context.close()
  }
}

async function sheet(browser, scores) {
  const pictures = await Promise.all(scores.map(async ({ name, file }) => {
    const png = await readFile(resolve(evidence, file + '.png'))
    return `<figure><figcaption>${name}</figcaption><img src="data:image/png;base64,${png.toString('base64')}"></figure>`
  }))
  const page = await browser.newPage({ viewport: { width: 824, height: 480 }, deviceScaleFactor: 1 })
  try {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      body { margin: 12px; background: #21171a; color: #ffeed7; font: 17px system-ui; }
      main { display: grid; grid-template-columns: repeat(2, 390px); gap: 12px 16px; }
      figure { margin: 0; }
      figcaption { padding: 2px 0 5px; }
      img { width: 390px; display: block; }
    </style><main>${pictures.join('')}</main>`)
    await page.screenshot({ path: resolve(evidence, 'contact-sheet.png'), fullPage: true })
  } finally {
    await page.close()
  }
}

const server = await serve(resolve(siteArg))
try {
  const browser = await launch()
  try {
    const scores = []
    for (const scenario of scenarios) {
      const score = await capture(browser, server.origin, scenario)
      scores.push(score)
      console.log(JSON.stringify(score))
    }
    if (mode === 'benchmark') await sheet(browser, scores)
    await writeFile(resolve(evidence, mode + '.json'), JSON.stringify(scores, null, 2) + '\n')
  } finally {
    await browser.close()
  }
} finally {
  server.close()
}
