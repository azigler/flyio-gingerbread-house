// Run against a local production build under Studio's browser lock and heavy slot.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openHouse } from '../rules/index.ts'

const [siteArg, benchArg, evidenceArg, mode = 'join'] = process.argv.slice(2)
assert(siteArg && benchArg && evidenceArg && ['join', 'benchmark', 'stress', 'runtime', 'release'].includes(mode),
  'usage: node tests/scene-proof.mjs BUILT_SITE BENCH_JSONL EVIDENCE_DIR [join|benchmark|stress|runtime|release]')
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
const normalViews = sizes.map(([file, viewport]) => ({ row: 4, name: file, file, viewport, check: 'join' }))
const phoneRuntime = { row: 11, name: 'Phone runtime', file: 'phone-runtime', viewport: phone, check: 'runtime' }
const fullBakery = { row: 11, name: '250-piece bakery', file: 'bakery-250', viewport: phone, check: 'stress' }
const scenarios = {
  join: normalViews,
  benchmark: houses.map(([row, name, file]) => ({ row, name, file, viewport: phone })),
  stress: [fullBakery],
  runtime: [phoneRuntime],
  release: [...normalViews, phoneRuntime, fullBakery],
}[mode]
await mkdir(evidence, { recursive: true })

function fillBakery(state) {
  const house = openHouse(state)
  assert.equal(house.state().pieces.length, state.pieces.length, 'the rules reopen the bakery')
  const sweets = [
    'orange gumdrop', 'lime gumdrop', 'lemon gumdrop', 'peppermint',
    'candy buttons', 'licorice twist', 'sugar pearls', 'birthday candle',
  ]
  const orders = []
  for (let z = -27; z <= 27; z += 2.25) {
    for (let x = -27; x <= 27; x += 2.25) {
      if (Math.hypot(x, z) > 28 || (Math.abs(x) < 13 && Math.abs(z) < 11)) continue
      const i = orders.length
      orders.push({ op: 'add', id: 'bench-candy-' + i, part: sweets[i % sweets.length], on: 'board', at: [x, z] })
    }
  }
  house.apply(orders, (state.wishes.at(-1)?.wish ?? 0) + 1)
  const full = house.state()
  assert.equal(full.pieces.length, 250, 'the rules accept a full 250-piece house')
  return full
}

async function checkRuntime(page, state) {
  const count = state.pieces.length
  await page.waitForFunction(() => window.proofRatio?.lowest < window.proofRatio?.start ||
    window.proofRatio?.injected === 24)
  const governedRatio = await page.evaluate(() => window.proofRatio)
  assert(governedRatio.injected >= 12 && governedRatio.lowest < governedRatio.start,
    'the governor lowers resolution after the injected slow frames')
  const target = state.pieces.find(piece => piece.side !== state.sees)
  assert(target, 'the bakery has a part on a different side')
  const before = await page.evaluate((id) => {
    const view = window.scene.view
    window.scene.show({ id })
    return view
  }, target.id)
  await page.waitForFunction((distance) => window.scene.view.distance < distance * .985, before.distance)
  const closer = await page.evaluate(() => window.scene.view.distance)
  await page.waitForFunction(({ distance, angle }) => {
    const view = window.scene.view
    return Math.abs(view.angle - angle) > .5 && Math.abs(view.distance - distance) < distance * .002
  }, before)
  const focus = { before: before.distance, closer, turned: true }


  const readDraws = () => page.evaluate(() => window.proofDraws)
  const active = await readDraws()
  await page.waitForFunction((draws) => window.proofDraws > draws, active)
  const hidden = await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    return window.proofDraws
  })
  // The simulated visibility event leaves Chromium's RAF loop active. Give
  // the kitchen two opportunities to draw before checking the WebGL counter.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await readDraws(), hidden, 'hidden page submits no draws during two animation ticks')
  await page.evaluate(() => {
    delete document.hidden
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForFunction((draws) => window.proofDraws > draws, hidden)

  return { focus, governedRatio, hiddenDraws: 0, restoredPieces: await checkRestore(page, count) }
}

async function checkRestore(page, count) {
  const readDraws = () => page.evaluate(() => window.proofDraws)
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
  return count
}

async function capture(browser, origin, { row, name, file, viewport, check = mode }) {
  const saved = rows[row]?.state
  assert(saved?.pieces?.length > 0, `bench row ${row} (${name}) must contain a house`)
  const state = check === 'stress' ? fillBakery(saved) : saved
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
  await context.addInitScript(({ instrumentDraws, slow }) => {
    localStorage.setItem('ginger.house', 'bench')
    localStorage.setItem('ginger.tour', '1')
    if (!instrumentDraws) return
    window.proofDraws = 0
    if (slow) {
      let lastSlowTick
      const schedule = requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (callback) => schedule((now) => {
        const ratio = window.scene?.pixelRatio
        if (ratio) {
          const sample = window.proofRatio ??= { start: ratio, lowest: ratio, injected: 0 }
          sample.lowest = Math.min(sample.lowest, ratio)
          if (ratio === sample.start && sample.injected < 24 && now !== lastSlowTick) {
            lastSlowTick = now
            sample.injected++
            const until = performance.now() + 55
            while (performance.now() < until) { /* simulate a busy phone */ }
          }
        }
        callback(now)
      })
    }
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = WebGL2RenderingContext.prototype[name]
      WebGL2RenderingContext.prototype[name] = function (...args) {
        window.proofDraws++
        return draw.apply(this, args)
      }
    }
  }, { instrumentDraws: check === 'runtime' || check === 'stress', slow: check === 'runtime' })
  const page = await context.newPage()
  const consoleLines = watchConsole(page)
  try {
    await page.goto(origin)
    await page.waitForFunction((expected) =>
      document.querySelector('#table')?.dataset.sceneState === 'ready' &&
      window.scene?.partsDrawn === expected && window.scene.calls > 10 &&
      window.scene.frameTime5s.samples >= 1, state.pieces.length, { timeout: 90_000 })
    // Let the initial camera movement settle even under a slow software rasterizer.
    await page.waitForTimeout(1450)
    const canvas = page.locator('#table')
    await canvas.screenshot({ path: resolve(evidence, file + '.png'), scale: 'css', timeout: 30_000 })
    if (check === 'join') {
      await page.screenshot({ path: resolve(evidence, file + '-page.png'), scale: 'css', timeout: 30_000 })
    }
    const readout = await page.evaluate(async (rotate) => {
      const scene = window.scene
      const initialAngle = rotate ? scene.view.angle : 0
      if (rotate) scene.show('right')
      let turnRadians = 0
      let frames = 0
      let maxCalls = 0
      let maxTriangles = 0
      let minPixelRatio = Infinity
      let maxPixelRatio = 0
      const limit = rotate ? 120 : 6
      while (frames < limit) {
        await new Promise(requestAnimationFrame)
        frames++
        maxCalls = Math.max(maxCalls, scene.calls)
        maxTriangles = Math.max(maxTriangles, scene.triangles)
        minPixelRatio = Math.min(minPixelRatio, scene.pixelRatio)
        maxPixelRatio = Math.max(maxPixelRatio, scene.pixelRatio)
        if (rotate) {
          turnRadians = Math.max(turnRadians, Math.abs(scene.view.angle - initialAngle))
          if (frames >= 6 && turnRadians >= Math.PI / 2 - .002) break
        }
      }
      const { partsDrawn, calls, triangles, pixelRatio } = scene
      const canvases = Array.from(document.querySelectorAll('canvas'), (c) => {
        const { width, height } = c.getBoundingClientRect()
        return { id: c.id, width, height }
      })
      return { partsDrawn, calls, triangles, pixelRatio, frames, turnRadians, maxCalls, maxTriangles, minPixelRatio, maxPixelRatio, canvases }
    }, check === 'stress')
    const findings = []
    if (!(readout.maxTriangles > 1000)) findings.push('The readout did not measure a rendered kitchen.')
    if (!(readout.minPixelRatio > 0 && readout.maxPixelRatio <= 2)) findings.push('Pixel ratio outside (0, 2].')
    if (check === 'stress' && readout.turnRadians < Math.PI / 2 - .002) findings.push('The full house did not finish its turn.')
    if (check === 'benchmark' || check === 'stress') {
      if (readout.maxCalls > 90) findings.push(`Draw-call budget exceeded (${readout.maxCalls}).`)
      if (readout.maxTriangles > 150000) findings.push(`Triangle budget exceeded (${readout.maxTriangles}).`)
    }
    let runtime
    if (check === 'runtime') runtime = await checkRuntime(page, state)
    if (check === 'stress') runtime = { restoredPieces: await checkRestore(page, state.pieces.length) }
    if (runtime) {
      await canvas.screenshot({ path: resolve(evidence, file + '-restored.png'), scale: 'css', timeout: 30_000 })
    }
    for (const request of requests) findings.push(`Unexpected request ${request}`)
    const contextMessages = runtime ? [
      'log: THREE.WebGLRenderer: Context Lost.',
      'log: THREE.WebGLRenderer: Context Restored.',
    ] : []
    const contextLines = consoleLines.filter(line => contextMessages.includes(line))
    assert.deepEqual(contextLines, contextMessages, 'the renderer observed the intentional context loss and restoration')
    findings.push(...consoleLines.filter(line => !contextMessages.includes(line)))
    return { name, file, ...readout, consoleLines: consoleLines.length, contextLines, runtime, findings }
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
      try {
        const score = await capture(browser, server.origin, scenario)
        scores.push(score)
        console.log(JSON.stringify(score))
      } catch (error) {
        if (mode !== 'benchmark' && mode !== 'release') throw error
        scores.push({ name: scenario.name, findings: [error.message] })
      }
    }
    await writeFile(resolve(evidence, mode + '.json'), JSON.stringify(scores, null, 2) + '\n')
    if (mode === 'benchmark') {
      const captured = scores.filter(({ file }) => file)
      if (captured.length) await sheet(browser, captured)
    }
    const findings = scores.flatMap(({ name, findings }) => findings.map((finding) => `${name}: ${finding}`))
    assert.deepEqual(findings, [], `${mode} proof findings`)
  } finally {
    await browser.close()
  }
} finally {
  server.close()
}
