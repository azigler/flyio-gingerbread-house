// Walks through the page in a real browser, checks what only a browser can show, and takes pictures.
// By hand: PLAYWRIGHT=<folder of playwright> node tests/pictures.ts <folder for the pictures> [phone|tall|desk] [tour|talk|walk]
// `tour` is the first visit, `talk` a whole turn with the 3D table; `walk` is the book, the village and the keys, in a browser without 3D, which is
// quick and shows the painted table. Each part of each size can run beside the others.
// `tall talk` runs into the time limit of the browser on a machine without a graphics chip; `phone talk` does the same steps.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'

const from = process.env.PLAYWRIGHT
const to = process.argv[2]
if (!from || !to) throw new Error('PLAYWRIGHT=<folder> node tests/pictures.ts <folder for the pictures>')
const { chromium } = (await import(pathToFileURL(join(from, 'index.mjs')).href)) as { chromium: any }
mkdirSync(to, { recursive: true })

process.env.PACE = '12'
const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const home = server.resolvedUrls?.local[0]
const part = process.argv[4]
const painted = part === 'walk'
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(painted ? ['--disable-3d-apis'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])],
})
const sizes = { phone: [390, 664, true], tall: [390, 844, true], desk: [1440, 900, false] } as const

for (const [name, [width, height, touch]] of Object.entries(sizes)) {
  if (process.argv[3] && process.argv[3] !== name) continue
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch && painted ? 2 : 1, hasTouch: touch, isMobile: touch, permissions: ['microphone'] })
  const page = await context.newPage()
  const wrong: string[] = []
  page.on('console', (m: any) => m.type() === 'error' && wrong.push(m.text()))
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
    await page.screenshot({ path: join(to, `${name}-${what}.png`) })
    console.log(`${name}-${what}.png`)
  }
  const inView = async (selector: string) => {
    const box = await page.locator(selector).boundingBox()
    assert.ok(box && box.y >= 0 && box.y + box.height <= height + 1, `${name}: ${selector} shows without a scroll: ${JSON.stringify(box)}`)
  }
  const rest = () => page.waitForFunction(() => document.querySelector('#aside button')?.textContent?.startsWith('Set it out'), null, { timeout: 60_000 })

  // Walk the whole page with storage denied, including the tour, names and cupboard.
  if (painted) await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Denied', 'SecurityError') } })
  })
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
    await page.waitForFunction(() => (window as unknown as { read: string[] }).read.join(' ').includes('Shall I build you a tower for it?'))
    const spoken = await page.evaluate(() => (window as unknown as { read: string[] }).read.join(' '))
    const mine = await page.textContent('#notes .mine p')
    const santa = (await page.locator('#notes .santa:last-child p').allTextContents()).join(' ')
    assert.equal(spoken.replace(/\s+/g, ' '), `You said: ${mine} ${santa}`.replace(/\s+/g, ' '))
  }
  if (!painted) {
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
  await page.click('.part >> text=long drips')
  await shot('9-book')
  await inView('#talk')
  await page.locator('.ideas button').first().click()
  assert.match(await page.inputValue('#words'), /haunted/)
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
  // Both village actions fail once. Only a confirmed report gets a thank you.
  await page.evaluate(() => {
    const send = window.fetch
    const fail = new Set(['report', 'houses'])
    window.fetch = (path, init) => {
      if (init?.method === 'POST' && fail.delete(String(path).split('/').at(-1)!)) {
        return Promise.resolve(new Response(null, { status: 503 }))
      }
      return send(path, init)
    }
  })
  const plot = page.locator('.plot').nth(1)
  const report = plot.locator('button.link')
  await report.click()
  await plot.locator('[role=alert]').waitFor()
  assert.equal(await plot.locator('[role=status]').count(), 0)
  assert.ok(await report.isEnabled())
  await report.click()
  await plot.locator('[role=status]').waitFor()
  const bring = plot.locator('.bring')
  await bring.click()
  await plot.locator('[role=alert]').waitFor()
  assert.ok(await bring.isEnabled())
  await bring.click()
  await page.waitForFunction(() => document.querySelector('#village')?.hasAttribute('hidden'))
  await page.waitForTimeout(900)
  await shot('12-brought')
  const back = page.getByRole('button', { name: 'Bring back the house I had before' })
  assert.ok(await back.isVisible())
  await page.getByRole('button', { name: 'Start on a fresh board' }).click()
  await page.getByText('I’ve put your other house', { exact: false }).waitFor()
  assert.ok(await back.isVisible())
  await back.click()
  await page.getByText('There we are, I had it in the cupboard', { exact: false }).waitFor()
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
  console.log(`${name}: errors in the console:`, wrong)
  await context.close()
}
await browser.close()
await server.close()
