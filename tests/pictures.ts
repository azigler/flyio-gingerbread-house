// Run in the browser slot: node tests/pictures.ts .scratch [all|phone|tall|desk] [arrows|tour|talk|walk|build]
// Walk uses the painted fallback. Build sends a typed wish to the fixture bakery with WebGL on.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { SANTA } from '../web/lines.ts'

function noWebGL() {
  Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined })
  const get = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
    return type === 'webgl2' ? null : Reflect.apply(get, this, [type, ...args])
  } as typeof get
}

async function checkSound(page: any) {
  if (existsSync('web/kitchen-sound.mjs')) return
  assert.equal(await page.locator('#sound').count(), 0)
  const log = await page.evaluate(async () => {
    const { sound } = await import(new URL('/web/sound.ts', location.href).href)
    const events: string[] = []
    const studio = {
      createKitchenSound: () => ({
        unlock: async () => events.push('unlock'),
        listening: (quiet: boolean) => events.push(quiet ? 'quiet' : 'ready'),
        fire: ({ pan }: { pan: number }) => events.push(pan < 0 ? 'left' : 'right'),
        music: () => events.push('music'),
        land: ({ of }: { of: string }) => events.push(of),
        stop: () => events.push('stop'),
      }),
    }
    const holder = document.createElement('div')
    const room = sound(holder, studio)
    room.land({ of: 'early' })
    events.push('touch')
    window.dispatchEvent(new PointerEvent('pointerdown'))
    await Promise.resolve()
    room.land({ of: 'icing' })
    room.listening(true)
    room.land({ of: 'while recording' })
    room.listening(false)
    room.land({ of: 'gumdrop' })
    holder.querySelector('button')!.click()
    room.land({ of: 'muted' })
    holder.replaceChildren()
    sound(holder, studio)
    events.push(holder.innerText)
    return events
  })
  assert.deepEqual(log, ['touch', 'unlock', 'ready', 'left', 'music', 'icing', 'quiet', 'ready', 'gumdrop', 'stop', 'Sound off'])
}

const from = process.env.PLAYWRIGHT ?? '/home/ubuntu/digestd/bin/node_modules/playwright'
const { chromium } = createRequire(join(from, 'package.json'))(from)
const to = process.argv[2] ?? '.scratch'
mkdirSync(to, { recursive: true })

delete process.env.API
process.env.PACE = '12'
const server = await createServer({ cacheDir: '.scratch/vite', server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
let browser: any
try {
await server.listen()
const home = server.resolvedUrls?.local[0]
const part = process.argv[4]
const painted = part === 'walk'
browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const sizes = { phone: [390, 664, true], tall: [390, 844, true], desk: [1440, 900, false] } as const

if (part === 'arrows') {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const errors: string[] = []
  page.on('pageerror', (e: Error) => errors.push(e.message))
  await page.addInitScript(noWebGL)
  await page.goto(home)
  await page.waitForSelector('[data-kitchen]')
  await page.evaluate(() => document.fonts.ready)
  for (const selector of ['#talk', '#table', '#cover']) {
    for (const [width, height] of [[360, 640], [390, 844], [899, 640], [900, 640], [1440, 900], [1600, 1000]]) {
      await page.setViewportSize({ width, height })
      const points = await page.evaluate(async (target: string) => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const rect = document.querySelector(target)!.getBoundingClientRect()
        const line = document.querySelector<SVGLineElement>('.arrow line')!
        const matrix = line.getScreenCTM()!
        const start = line.getPointAtLength(0).matrixTransform(matrix)
        const tip = line.getPointAtLength(line.getTotalLength()).matrixTransform(matrix)
        const dx = tip.x - start.x, dy = tip.y - start.y
        // Intersect the ray with the two slabs of the target, in screen pixels.
        const times = (lo: number, hi: number, origin: number, d: number) =>
          d ? [(lo - origin) / d, (hi - origin) / d].sort((a,b) => a-b)
            : origin >= lo && origin <= hi ? [-Infinity, Infinity] : [-Infinity, -Infinity]
        const x = times(rect.left, rect.right, start.x, dx)
        const y = times(rect.top, rect.bottom, start.y, dy)
        return {
          card: document.querySelector('#tour')!.getBoundingClientRect().toJSON(),
          target: rect.toJSON(),
          start: [start.x, start.y], tip: [tip.x, tip.y],
          hits: Math.hypot(dx, dy) > 20 && Math.max(1, x[0]!, y[0]!) <= Math.min(x[1]!, y[1]!),
          visible: tip.x > 0 && tip.x < innerWidth && tip.y > 0 && tip.y < innerHeight,
        }
      }, selector)
      await page.screenshot({ timeout: 120_000, path: join(to, `${width}-${selector.slice(1)}.png`) })
      assert.ok(points.hits && points.visible, JSON.stringify({ selector, width, height, points }))
    }
    await page.click('#tour .green')
  }
  await checkSound(page)
  assert.deepEqual(errors, [])
  await page.close()
  console.log('All three arrows point into their targets after each of six resizes.')
} else for (const [name, [width, height, touch]] of Object.entries(sizes)) {
  if (part === 'build' && name === 'phone' && process.argv[3] === 'all') continue
  if (process.argv[3] && process.argv[3] !== 'all' && process.argv[3] !== name) continue
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch && painted ? 2 : 1, hasTouch: touch, isMobile: touch, permissions: ['microphone'] })
  const page = await context.newPage()
  const wrong: string[] = []
  const looks: { rev: number; picture: string }[] = []
  page.on('request', (req: any) => {
    if (req.url().endsWith('/look')) looks.push(req.postDataJSON())
  })
  page.on('console', (m: any) => {
    if (painted && m.text().endsWith('THREE.WebGLRenderer: Error creating WebGL context.')) return
    if (m.type() === 'error') wrong.push(m.text())
  })
  page.on('pageerror', (e: any) => wrong.push(String(e)))
  // The browser does not show the bytes of a sound to a test, so the page counts them on their way out.
  await page.addInitScript(() => {
    const send = window.fetch
    window.fetch = (path, init) => {
      if (init?.body instanceof Blob) Object.assign(window, { sent: { size: init.body.size, type: init.body.type } })
      return send(path, init)
    }
  })
  const shot = async (what: string) => {
    await page.screenshot({ timeout: 120_000, path: join(to, `${name}-${what}.png`) })
    console.log(`${name}-${what}.png`)
  }
  const inView = async (selector: string) => {
    const box = await page.locator(selector).boundingBox()
    assert.ok(box && box.y >= 0 && box.y + box.height <= height + 1, `${name}: ${selector} shows without a scroll: ${JSON.stringify(box)}`)
  }
  const rest = () => page.waitForFunction(() => document.querySelector('#aside button')?.textContent?.startsWith('Set it out'), null, { timeout: 180_000 })

  // Walk the whole page with storage denied, including the tour, names and cupboard.
  if (painted) {
    await page.addInitScript(noWebGL)
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Denied', 'SecurityError') } })
    })
  }
  await page.goto(home)
  await page.waitForSelector('[data-kitchen]')
  await page.evaluate(() => {
    const read: string[] = []
    Object.assign(window, { read })
    new MutationObserver(() => {
      const text = document.querySelector('#announce')?.textContent
      if (text) read.push(text)
    }).observe(document.querySelector('#announce')!, { childList: true })
  })
  const checkSpeech = async () => {
    await page.waitForFunction(() => {
      const last = document.querySelector('#notes .santa:last-child p:last-child')?.textContent
      return last && (window as unknown as { read: string[] }).read.join(' ').includes(last)
    })
    const spoken = await page.evaluate(() => (window as unknown as { read: string[] }).read.join(' '))
    const mine = await page.textContent('#notes .mine p')
    const santa = (await page.locator('#notes .santa:last-child p').allTextContents()).join(' ')
    assert.equal(spoken.replace(/\s+/g, ' '), `You said: ${mine} ${santa}`.replace(/\s+/g, ' '))
  }
  if (part === 'build') {
    await page.waitForSelector('#table[data-scene-state=ready]')
    await page.click('#cover')
    await page.waitForSelector('#book')
    await page.locator('#book').evaluate((el: HTMLElement) => Promise.all(el.getAnimations().map(animation => animation.finished)).then(() => {}))
    await shot('book')
    await page.locator('.ideas button').first().click()
    assert.equal(await page.inputValue('#words'), SANTA.ideas[0])
    if (await page.isVisible('#book')) await page.click('.shut')
    await page.press('#words', 'Enter')
    await page.waitForSelector('#aside .red')
    await rest()
    await page.evaluate(() => window.scene!.settled())
    await checkSpeech()
    assert.equal(looks.length, 1)
    const jpeg = Buffer.from(looks[0]!.picture, 'base64')
    assert.ok(jpeg.length <= 300000 && jpeg.readUInt16BE(0) === 0xffd8)
    const pieces = await page.evaluate(() => window.scene!.partsDrawn)
    assert.equal(await page.innerText('#title p'), SANTA.yoursUnder(pieces))
    assert.ok(pieces > looks[0]!.rev)
    assert.equal(await page.locator('#notes .mine').count(), 1)
    assert.match(await page.innerText('#notes .santa:last-child'), /shine/, `${pieces} pieces after the repair`)
    console.log(name, pieces, 'pieces, one JPEG of', jpeg.length, 'bytes')
    await shot('whale')
  } else if (!painted) {
  await page.waitForTimeout(900)
  await inView('#talk')
  await inView('#words')
  if (part !== 'talk') {
  await shot('1-tour')
  await page.click('#tour .green')
  await page.waitForTimeout(500)
  await shot('2-tour')
  await page.click('#tour .green')
  await page.waitForTimeout(500)
  await shot('3-tour')
  }
  await page.click('#tour .link')
  await page.waitForTimeout(300)
  await inView('#notes li:last-child')
  await shot('4-start')
  if (part === 'tour') {
    // A browser inside another app has no microphone: the typing line takes over when the finger goes up.
    await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined }))
    await page.locator('#talk').dispatchEvent('pointerdown', { button: 0, pointerId: 1 })
    await page.waitForTimeout(100)
    await page.locator('#talk').dispatchEvent('pointerup', { button: 0, pointerId: 1 })
    await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'words')
    assert.match(await page.textContent('#notes li:last-child'), /You can write to me instead/)
    await inView('#words')
    await shot('4-no-microphone')
    if (name === 'phone') {
      await page.setViewportSize({ width: 740, height: 360 })
      await page.waitForTimeout(400)
      await inView('#talk')
      await shot('4-on-its-side')
    }
  }

  if (part !== 'tour') {
  // A hold with a real recorder and a machine that beeps into it.
  const button = await page.locator('#talk').boundingBox()
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(1200)
  if ((await page.getAttribute('#talk', 'data-state')) !== 'hearing') {
    // A slow machine: the microphone took so long that the page thinks there was a question. Then the next hold talks.
    assert.match(await page.textContent('#talk-says'), /Now hold this/)
    await page.mouse.up()
    await page.mouse.down()
    await page.waitForTimeout(1200)
  }
  assert.equal(await page.getAttribute('#talk', 'data-state'), 'hearing')
  const tallest = await page.evaluate(async () => {
    const wave = document.querySelector('#wave') as HTMLCanvasElement
    let best = 0
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 50))
      const { data, width, height } = wave.getContext('2d')!.getImageData(0, 0, wave.width, wave.height)
      let rows = 0
      for (let y = 0; y < height; y++) if (data.subarray(y * width * 4, (y + 1) * width * 4).some((v, k) => k % 4 === 3 && v > 100)) rows++
      best = Math.max(best, rows / height)
    }
    return best
  })
  assert.ok(tallest > 0.3, `the wave shows that it hears: ${tallest}`)
  await shot('5-hearing')
  await page.mouse.up()
  const sent = await (await page.waitForFunction(() => (window as unknown as { sent?: object }).sent)).jsonValue()
  assert.match(sent.type, /^audio\/webm/)
  assert.ok(sent.size > 1000, `there is sound in it: ${sent.size}`)
  await page.waitForTimeout(1800)
  await shot('6-building')
  await rest()
  await page.waitForTimeout(1500)
  await inView('#notes li:last-child')
  await inView('#talk')
  await shot('7-house')
  await checkSpeech()

  if (name === 'phone') {
  // The graphics card loses its memory.
  await page.evaluate(() => {
    const gl = (document.querySelector('#table') as HTMLCanvasElement).getContext('webgl2')?.getExtension('WEBGL_lose_context')
    gl?.loseContext()
    setTimeout(() => gl?.restoreContext(), 200)
  })
  await page.waitForTimeout(1500)
  await shot('8-after-loss')
  }

  }
  } else {
  await page.click('#tour .link')
  await page.fill('#words', 'I want a crooked cottage for two mice')
  await page.press('#words', 'Enter')
  await rest()
  await page.waitForTimeout(100)
  await checkSpeech()
  await page.click('#cover')
  await page.waitForTimeout(700)
  assert.equal(await page.locator('.shelf .plate').count(), 15)
  await shot('9-book')
  await inView('#talk')
  await page.locator('.ideas button').first().click()
  assert.equal(await page.inputValue('#words'), SANTA.ideas[0])
  if (!(await page.locator('#book').isHidden())) await page.click('.shut')

  await page.fill('#words', 'Put a snowman out front, and more gumdrops.')
  await page.press('#words', 'Enter')
  await page.waitForTimeout(300)
  await rest()

  await page.click('text=Set it out in the village')
  await page.fill('[name=house]', 'The Bus Stop Cottage')
  await page.fill('[name=by]', 'Nana Jo')
  await shot('10-names')
  await page.click('dialog [type=submit]')
  await page.waitForSelector('.plot')
  await page.waitForTimeout(900)
  await shot('11-village')
  // A failed copy can be tried again.
  await page.evaluate(() => {
    const send = window.fetch
    const fail = new Set(['houses'])
    window.fetch = (path, init) => {
      if (init?.method === 'POST' && fail.delete(String(path).split('/').at(-1)!)) {
        return Promise.resolve(new Response(null, { status: 503 }))
      }
      return send(path, init)
    }
  })
  const plot = page.locator('.plot').nth(1)
  const bring = plot.locator('.bring')
  await bring.click()
  await plot.locator('[role=alert]').waitFor()
  assert.ok(await bring.isEnabled())
  await bring.click()
  await page.waitForFunction(() => document.querySelector('#village')?.hasAttribute('hidden'))
  await page.waitForTimeout(900)
  await shot('12-brought')
  const back = page.getByRole('button', { name: SANTA.putBack })
  assert.ok(await back.isVisible())
  await page.getByRole('button', { name: 'Start on a fresh board' }).click()
  await page.locator('#notes').getByText(SANTA.fresh).waitFor()
  assert.ok(await back.isVisible())
  await back.click()
  await page.locator('#notes').getByText(SANTA.isBack).waitFor()
  await rest()

  // The second finger cannot release the first one.
  const talk = page.locator('#talk')
  await talk.dispatchEvent('pointerdown', { button: 0, pointerId: 7 })
  await page.waitForSelector('#talk[data-state=hearing]')
  await talk.dispatchEvent('pointerdown', { button: 0, pointerId: 8 })
  await talk.dispatchEvent('pointerup', { pointerId: 8 })
  assert.equal(await talk.getAttribute('data-state'), 'hearing')
  await talk.dispatchEvent('pointercancel', { pointerId: 7 })
  await page.waitForSelector('#talk[data-state=rest]')

  // The space bar, from the body of the page.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.down('Space')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForSelector('#talk[data-state=rest]')
  // The browser lost keyup while blurred.
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })))
  assert.equal(await talk.getAttribute('data-state'), 'hearing')
  await page.keyboard.press('Escape')
  await page.keyboard.up('Space')
  await page.waitForSelector('#talk[data-state=rest]')
  await page.keyboard.down('Space')
  await page.waitForTimeout(700)
  assert.equal(await page.getAttribute('#talk', 'data-state'), 'hearing')
  await page.keyboard.press('Escape')
  await page.keyboard.up('Space')

  }
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('body *')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && Number.parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.className || e.tagName),
  )
  assert.deepEqual(small, [], 'the smallest text is 16 px')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing sticks out to the side')
  assert.deepEqual(wrong, [])
  console.log(`${name} passed.`)
  await context.close()
}
} finally {
  await browser?.close()
  await server.close()
}
