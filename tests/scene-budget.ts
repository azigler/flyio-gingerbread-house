// Start npx vite scene/demo --port 4802 --strictPort, then run
// PLAYWRIGHT=<folder of playwright> node tests/scene-budget.ts under the browser slot.
// Pass --shots to save both levels under .shots/.
// SwiftShader counts real submissions, including shadows, without a graphics card.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import example from '../rules/example-house.json' with { type: 'json' }
import { openHouse } from '../rules/index.ts'
import { open } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'

const house = openHouse()
const answers = house.apply([
  ...example.orders.slice(0, 11),
  { op: 'add', id: 'tower', part: 'round tower', on: 'board', at: [19, -6], size: [10, 28, 10] },
  { op: 'add', id: 'cone', part: 'waffle cone', on: 'tower', size: [12, 10, 12] },
  ...[4, 12, 22].map(y => ({
    op: 'row', id: 'band' + y, part: 'red icing', on: 'tower', face: 'front', along: [[-5, y], [5, y]], count: 7,
  })),
  { op: 'add', id: 'flat', part: 'red icing', on: 'front', at: [0, 13], size: [21, 1, 1] },
  { op: 'add', id: 'slope', part: 'red icing', on: 'right-roof', face: 'top', at: [0, 8], size: [9, 1, 1] },
  ...[1, 3.5, 6, 8.5, 11, 13.5].map(y => ({
    op: 'row', id: 'back' + y, part: ['cherry gumdrop', 'lime gumdrop', 'plum gumdrop'],
    on: 'back', face: 'front', along: [[-10, y], [10, y]], count: 11,
  })),
  ...['left-roof', 'right-roof'].flatMap(on => [2, 5, 11, 14, 17].map(y => ({
    op: 'row', id: on + y, part: ['sugar pearls', 'candy buttons'], on, face: 'top',
    along: [[-9, y], [9, y]], count: 14,
  }))),
], 1)
assert.deepEqual(answers.filter(a => a.status === 'refused' || a.refused?.length), [])
const state = house.state()
assert.equal(state.pieces.length, 250)
const [painted] = house.apply([{ op: 'change', id: 'front-door', part: 'red door' }], 2)
assert.equal(painted?.status, 'placed')
const redState = house.state()
assert.equal(redState.pieces.length, state.pieces.length)
assert.equal(redState.pieces.find(piece => piece.id === 'front-door')?.part, 'red door')

const from = process.env.PLAYWRIGHT
if (!from) throw new Error('Set PLAYWRIGHT to the folder of playwright')
const { chromium } = await import(pathToFileURL(join(from, 'index.mjs')).href)
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
try {
  const cases = [
    ['arched', 'normal', state], ['arched', 'weak', state],
    ['red', 'normal', redState], ['red', 'weak', redState],
  ] as const
  for (const [door, level, saved] of cases) {
    const page = await browser.newPage({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })
    const errors: string[] = []
    page.on('pageerror', (e: Error) => errors.push(e.message))
    page.on('console', (m: { type(): string; text(): string }) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.goto('http://localhost:4802/?capture=1&perf=1&weak=' + Number(level === 'weak'))
    await page.waitForSelector('canvas[data-scene-state="ready"]', { timeout: 90_000 })
    const frames = await page.evaluate((saved: State2) => {
      const scene = window.scene!
      const { step } = (window as Window & typeof globalThis & {
        __motionProof: { step(dt: number, t: number): void }
      }).__motionProof
      function draw(t: number) {
        step(1 / 30, t)
        return { level: scene.level, parts: scene.partsDrawn, calls: scene.calls, triangles: scene.triangles }
      }
      scene.load(saved)
      const landed = draw(0)
      const still = draw(1 / 30)
      scene.show('right')
      return { landed, still, turning: draw(.5) }
    }, open(saved))
    console.log(door, level, frames)
    assert.deepEqual(errors, [])
    for (const frame of Object.values(frames) as { level: string; parts: number; calls: number; triangles: number }[]) {
      assert.equal(frame.level, level)
      assert.equal(frame.parts, 250)
      assert(frame.calls > 0 && frame.calls <= 90)
      assert(frame.triangles > 0 && frame.triangles <= 150_000)
    }
    assert(frames.landed.calls > frames.still.calls, 'landing includes a shadow pass')
    if (process.argv.includes('--shots')) {
      await page.evaluate(() => {
        document.querySelector('footer')!.style.display = 'none'
        document.querySelector('output')!.style.display = 'none'
      })
      const prefix = door === 'red' ? 'red-' : ''
      await page.screenshot({ path: `.shots/${prefix}${level}-390x664.png` })
    }
    await page.close()
  }
} finally {
  await browser.close()
}
