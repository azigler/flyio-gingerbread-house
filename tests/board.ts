// After a build: PLAYWRIGHT=<folder> node tests/board.ts
// All requests stay in memory, including the one for the page.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { STUFFS } from '../sculpt/types.ts'
import { bakery } from '../server/app.ts'
import { fakes } from '../server/fakes.ts'
import { Store } from '../server/store.ts'
import { frontAngle } from '../scene/framing.ts'

const from = process.env.PLAYWRIGHT ?? '/home/ubuntu/digestd/bin/node_modules/playwright'
const { chromium } = createRequire(join(from, 'package.json'))(from)
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const speech = 'The elves are busy setting out the sweets and rolling the dough, while the reindeer watch from the snowy garden and the little mice hide under the table, waiting for a crumb of gingerbread. '.repeat(2) + 'Here comes the last one!'
const orders = [
  { id: 'drops', shape: 'gumdrop', color: 'lime', many: { along: [[-6, 0, -12], [6, 0, -12]], count: 4 } },
  { id: 'baker', shape: 'ginger person', at: [15, 0, 0] },
]
try {
  for (const [width, height, touch] of [[390, 664, true], [1280, 760, false]] as const) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
    const page = await context.newPage()
    const app = bakery(new Store(':memory:'), fakes(speech + '\n---\n' + orders.map(order => JSON.stringify(order)).join('\n')))
    const review = Promise.withResolvers<void>()
    await page.route('**/*', async (route: any) => {
      const req = route.request()
      const url = new URL(req.url())
      if (!url.pathname.startsWith('/api/')) {
        return route.fulfill({ path: join('dist', url.pathname === '/' ? 'index.html' : url.pathname) })
      }
      if (url.pathname === '/api/village' && req.method() === 'POST') await review.promise
      const response = await app.api(new Request(url, {
        method: req.method(), headers: req.headers(), body: req.postDataBuffer(),
      }), 'test')
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
    })
    await page.addInitScript(() => localStorage.setItem('ginger.tour', '1'))
    await page.goto('https://gingerbread.invalid/')
    await page.waitForSelector('#table[data-scene-state="ready"]', { timeout: 90000 })
    assert.equal(await page.textContent('#turn-hint'), 'You can turn the board yourself, too.')
    const board = await page.locator('#table').boundingBox()
    const x = Math.round(board.x + board.width / 2), y = Math.round(board.y + board.height / 2)
    if (touch) {
      const input = await context.newCDPSession(page)
      for (const [type, dx] of [['touchStart', 0], ['touchMove', -112], ['touchEnd', 0]] as const) {
        await input.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }] })
      }
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x - 112, y)
      await page.mouse.up()
    }
    const side = frontAngle - Math.PI / 2
    await page.waitForFunction((a: number) => Math.abs(window.scene!.view.angle - a) < .0001, side)
    assert.equal(await page.locator('#turn-hint').count(), 0)
    await page.evaluate(() => {
      const angles: number[] = []
      Object.assign(window, { angles })
      function sample() {
        const scene = window.scene!
        if (scene.partsInAir) angles.push(scene.view.angle)
        if (!angles.length || scene.partsInAir || scene.partsQueued) requestAnimationFrame(sample)
      }
      sample()
    })
    await page.fill('#words', 'A few sweets and a baker')
    await page.click('#write button')
    await page.waitForFunction((a: number) => window.scene!.partsDrawn === 5 && !window.scene!.partsInAir
      && Math.abs(window.scene!.view.angle - a) < .0001, side)
    const angles: number[] = await page.evaluate(() => (window as any).angles)
    assert.ok(angles.length && angles.every(a => Math.abs(a - side) < .0001), JSON.stringify(angles))
    assert.equal(await page.textContent('#notes li:last-child'), speech)
    const notes = page.locator('#notes')
    const edges = () => notes.evaluate((el: HTMLElement) => {
      const mask = getComputedStyle(el).maskImage
      const clear = mask.match(/rgba\(0, 0, 0, 0\)|transparent/g)
      return [el.classList.contains('above'), el.classList.contains('below'), clear?.length ?? 0]
    })
    assert.deepEqual(await edges(), [true, false, 1])
    assert.ok(await notes.evaluate((el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight <= 1))
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight
      && document.documentElement.scrollWidth <= innerWidth && document.querySelector('#write')!.getBoundingClientRect().bottom <= innerHeight))
    await notes.evaluate((el: HTMLElement) => { el.scrollTop = (el.scrollHeight - el.clientHeight) / 2 })
    await page.waitForSelector('#notes.above.below')
    assert.deepEqual(await edges(), [true, true, 2])
    await notes.evaluate((el: HTMLElement) => { el.scrollTop = 0 })
    await page.waitForSelector('#notes.below:not(.above)')
    assert.deepEqual(await edges(), [false, true, 1])
    await page.click('#aside .red')
    await page.fill('dialog input[name=house]', 'Lakeside Sauna')
    await page.fill('dialog input[name=by]', '<bad>')
    await page.click('dialog button[type=submit]')
    await page.keyboard.press('Escape')
    assert.ok(await page.isVisible('dialog[open]'))
    assert.ok(await page.isDisabled('dialog .link'))
    review.resolve()
    assert.equal(await page.textContent('dialog [role=status]'),
      "I wasn't sure about one of those names, so I put A North Pole Baker on the tag for you.")
    assert.equal(await page.locator('dialog input').count(), 0)
    assert.equal(await page.evaluate(() => localStorage.getItem('ginger.by')), 'A North Pole Baker')
    await page.click('dialog button')
    assert.equal(await page.textContent('#village .tag h3'), 'Lakeside Sauna')
    await page.click('#village .home')
    await page.click('#aside button:has-text("Start on a fresh board")')
    await page.click('#aside button:has-text("Bring back")')
    const named = () => page.waitForFunction(() => document.querySelector('#title h2')?.textContent === 'Lakeside Sauna')
    await named()
    await page.reload()
    await named()
    await page.click('#cover')
    await page.waitForSelector('.shelf li')
    const book = await page.evaluate(async () => {
      await document.fonts.ready
      const pages = document.querySelector('.pages')!
      const parts = [...pages.querySelectorAll('.shelf li')]
      const outside = parts.filter(button => {
        const box = button.getBoundingClientRect()
        const label = document.createRange()
        label.selectNodeContents(button.lastChild!)
        const plate = button.querySelector('.plate')!.getBoundingClientRect()
        return [plate, ...label.getClientRects()].some(rect => rect.left < box.left - .5 || rect.right > box.right + .5
          || rect.top < box.top - .5 || rect.bottom > box.bottom + .5)
      })
      return { count: parts.length, outside: outside.map(button => button.textContent),
        overflow: pages.scrollWidth - pages.clientWidth }
    })
    console.log(width, height, book)
    assert.deepEqual(book, { count: STUFFS.length, outside: [], overflow: 0 })
    console.log(width, height, touch ? 'touch' : 'mouse', angles.length, 'frames in flight, view and slip passed')
    await context.close()
  }
} finally {
  await browser.close()
}
