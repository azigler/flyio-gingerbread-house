import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [siteArg, evidenceArg] = process.argv.slice(2)
assert(siteArg && evidenceArg, 'usage: node scene/demo/check.mjs BUILT_SITE EVIDENCE_DIR')
const toolHome = process.env.STUDIO_TOOLS ?? resolve(homedir(), 'studio-monogon', 'tools')
const { launch, serve, watchConsole } = await import(pathToFileURL(resolve(toolHome, 'motion-proof/lib.mjs')).href)
const evidence = resolve(evidenceArg)
await mkdir(evidence, { recursive: true })
const server = await serve(resolve(siteArg))
try {
  const browser = await launch()
  try {
    for (const [name, width, height] of [
      ['phone-portrait', 390, 664],
      ['phone-landscape', 664, 390],
      ['laptop-landscape', 1440, 900],
      ['laptop-portrait', 900, 1440],
    ]) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
      const consoleLines = watchConsole(page)
      try {
        await page.goto(server.origin + '/?perf=1')
        await page.waitForFunction(() => {
          const c = document.querySelector('canvas')
          return c?.dataset.sceneState === 'ready' && window.scene.calls > 10
        }, undefined, { timeout: 90000 })
        await page.getByRole('button', { name: 'Stop' }).click()
        await page.waitForFunction(() => {
          const view = window.scene
          return view.partsDrawn === 40 && !view.partsInAir && !view.partsQueued && view.frameTime5s.samples > 0
        }, undefined, { timeout: 90000 })
        const readout = await page.evaluate(() => {
          const { partsDrawn, partsInAir, calls, triangles, textureBytes, frameTime5s, pixelRatio } = window.scene
          const canvas = document.querySelector('canvas')
          const r = canvas.getBoundingClientRect()
          return { partsDrawn, partsInAir, calls, triangles, textureBytes, frameTime5s, pixelRatio, width: r.width, height: r.height }
        })
        assert.equal(readout.width, width)
        assert.equal(readout.height, height)
        assert(readout.calls > 10 && readout.triangles > 1000, 'readout should measure the built kitchen')
        await page.waitForFunction(() => document.querySelector('output').value.startsWith('40/40 drawn'))
        await page.screenshot({ path: resolve(evidence, name + '.png') })
        if (name === 'phone-portrait') {
          const result = await page.evaluate(() => {
            const view = window.scene
            const empty = { v: 1, sees: 'front', pieces: [], wishes: [] }
            const piece = { id: 'check', part: 'gable wall', on: 'board', face: 'top', pos: [2, 0, 2], quat: [0, 0, 0, 1], size: [24, 28, 1], side: 'front' }
            view.load(empty)
            view.play({ status: 'placed', op: 'add', pieces: [piece], gone: [], moved: [] })
            view.play({ status: 'placed', op: 'change', pieces: [{ ...piece, pos: [4, 0, 2] }], gone: [], moved: [] })
            view.play({ status: 'placed', op: 'remove', pieces: [], gone: [piece.id], moved: [] })
            view.stop()
            const afterStop = view.partsDrawn
            view.load({ ...empty, pieces: [piece] })
            const afterLoad = view.partsDrawn
            view.play({ status: 'placed', op: 'clear', pieces: [], gone: [piece.id], moved: [] })
            view.stop()
            window.scene.onSide((side) => { window.testSide = side })
            return [afterStop, afterLoad, view.partsDrawn]
          })
          assert.deepEqual(result, [0, 1, 0], 'stop and load should reconcile accepted IDs')
          await page.mouse.move(116, 340)
          await page.mouse.down()
          await page.mouse.move(234, 340, { steps: 4 })
          await page.mouse.up()
          assert.equal(await page.evaluate(() => window.testSide), 'left')
        }
        assert.deepEqual(consoleLines, [], `console in ${name}`)
        console.log(JSON.stringify({ name, ...readout }))
      } catch (error) {
        if (consoleLines.length) console.error(name, consoleLines)
        throw error
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
} finally {
  server.close()
}
