// The tags move with the native scroller. The camera follows their centres.
import type { VillageHouse } from '../server/wire.ts'
import { store } from './store.ts'
import { make } from './dom.ts'
import { SANTA } from './lines.ts'
import type { Session } from './session.ts'
import type { lightVillage } from './village-scene.ts'

export interface VillageTools {
  session: Session
  leave(): void
  brought(house: VillageHouse): void
}

// One column ahead in either direction. The street shows at most three whole columns.
export function inReach(count: number, first: number, pitch: number, width: number) {
  const plots = []
  const start = Math.max(0, Math.floor(-first / pitch - .5))
  for (let index = start; index < count && index < start + 7; index++) {
    const x = first + pitch * index
    if (x >= width + pitch * 1.5) break
    plots.push({ index, x, visible: x > -pitch / 2 && x < width + pitch / 2 })
  }
  return plots
}

export async function openVillage(root: HTMLElement, { session, leave, brought }: VillageTools): Promise<void> {
  const street = make('ul', { class: 'street', tabindex: '0', 'aria-label': SANTA.village })
  const head = make('h2', { tabindex: '-1' }, SANTA.village)
  const invitation = SANTA.villageUnder.lastIndexOf('. ') + 2
  const welcome = make('span', { class: 'welcome' }, SANTA.villageUnder.slice(0, invitation))
  const home = make('button', { type: 'button', class: 'red-pill home', click: leave }, SANTA.villageLeave)
  const header = make('header', {}, head, home, make('p', {}, welcome, SANTA.villageUnder.slice(invitation)))
  const canvas = make('canvas', { 'aria-hidden': 'true' })
  const step = (direction: number) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    street.scrollBy({ left: direction * pitch, behavior: still ? 'instant' : 'smooth' })
  }
  const back = make('button', { class: 'step back', 'aria-label': 'Previous house', click: () => step(-1), hidden: true })
  const ahead = make('button', { class: 'step ahead', 'aria-label': 'Next house', click: () => step(1), hidden: true })
  const night = make('div', { class: 'night' }, canvas, header, back, ahead, street)
  root.replaceChildren(night)
  root.scrollTop = 0
  head.focus()

  const houses: VillageHouse[] = []
  let firstHouse: HTMLElement | undefined
  let scene: ReturnType<typeof lightVillage> | undefined
  let pitch = 0

  function align() {
    if (!firstHouse || !night.isConnected || root.hidden) return
    const first = firstHouse.getBoundingClientRect()
    pitch = first.width
    if (!pitch) return
    const atStart = street.scrollLeft < 1
    const atEnd = street.scrollWidth - street.clientWidth - street.scrollLeft < 1
    if ((atStart && document.activeElement === back) || (atEnd && document.activeElement === ahead)) street.focus({ preventScroll: true })
    back.hidden = atStart
    ahead.hidden = atEnd
    const frame = night.getBoundingClientRect()
    const plots = inReach(houses.length, first.left - frame.left + pitch / 2, pitch, frame.width)
    scene?.move(plots, pitch, first.top - frame.top, first.height)
  }

  // Escape and a successful copy both remove the street from outside this module.
  const size = new ResizeObserver(align)
  const closed = new MutationObserver(() => {
    if (!root.hidden && night.parentNode === root) return
    closed.disconnect()
    size.disconnect()
    scene?.dispose()
  })
  closed.observe(root, { childList: true, attributes: true, attributeFilter: ['hidden'] })
  street.addEventListener('scroll', align)
  street.addEventListener('wheel', event => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY || root.scrollHeight > root.clientHeight) return
    if (event.deltaY > 0 ? ahead.hidden : back.hidden) return
    event.preventDefault()
    street.scrollLeft += event.deltaY * (event.deltaMode ? 32 : 1)
  }, { passive: false })

  function noPicture() {
    scene?.dispose()
    scene = undefined
    canvas.remove()
    night.classList.add('unlit')
    header.append(make('p', { role: 'status' }, 'I can’t light the windows here, but you can still pick a house by its tag.'))
  }

  function plot(house: VillageHouse) {
    const index = houses.push(house) - 1
    const space = make('div', { class: 'house', role: 'img', 'aria-label': `${house.name}, a gingerbread house` })
    firstHouse ??= space
    space.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || !scene) return
      space.setPointerCapture(event.pointerId)
      let x = event.clientX
      space.onpointermove = move => {
        scene?.turn(index, (move.clientX - x) * Math.PI * 2 / pitch)
        x = move.clientX
      }
      space.onlostpointercapture = () => { space.onpointermove = null }
    })
    const trouble = make('p', { role: 'alert', hidden: true })
    const bring = make('button', { type: 'button', class: 'bring' }, SANTA.bring)
    bring.addEventListener('click', async () => {
      trouble.hidden = true
      bring.textContent = SANTA.bringing
      bring.disabled = true
      try {
        await session.swap(house.id)
        brought(house)
      } catch (error) {
        bring.disabled = false
        bring.textContent = SANTA.bring
        trouble.hidden = false
        trouble.textContent = error instanceof Error && 'body' in error ? error.message : SANTA.villageBroke
      }
    })
    const tag = make('div', { class: 'tag paper' }, make('h3', {}, house.name), make('p', { class: 'by' }, SANTA.by(house.by)), bring, trouble)
    return make('li', { class: 'plot' }, space, tag)
  }

  async function walk(after?: string) {
    try {
      const page = await session.village(after)
      if (!night.isConnected) return
      const items = page.houses.map(plot)
      street.append(...items)
      if (!street.children.length) street.append(make('li', { class: 'nobody paper' }, SANTA.villageEmpty))
      if (page.next) {
        const more = make('li', { class: 'more' }, make('button', { type: 'button', class: 'red-pill' }, SANTA.villageMore))
        more.addEventListener('click', () => {
          more.remove()
          void walk(page.next)
        })
        street.append(more)
      }
      if (after) items[0]?.querySelector('button')?.focus()
      align()
    } catch (error) {
      street.append(make('li', { class: 'nobody paper' }, error instanceof Error && 'body' in error ? error.message : SANTA.villageBroke))
    }
  }
  await walk()
  if (!firstHouse || !night.isConnected) return
  size.observe(firstHouse)
  size.observe(night)
  try {
    const { lightVillage } = await import('./village-scene.ts')
    if (!night.isConnected || root.hidden) return
    scene = lightVillage(canvas, session, houses, noPicture)
    align()
  } catch {
    noPicture()
  }
}

/** The slip for the two names. */
export function askNames(session: Session, name: string, done: (house: VillageHouse) => void): void {
  const wrong = make('p', { class: 'wrong', role: 'alert', hidden: true })
  const house = make('input', { name: 'house', maxlength: '40', required: true, value: name, autocomplete: 'off' })
  const by = make('input', { name: 'by', maxlength: '24', required: true, value: store.getItem('ginger.by') ?? '', autocomplete: 'nickname', enterkeyhint: 'done' })
  const send = make('button', { type: 'submit', class: 'red-pill' }, SANTA.setOut)
  const cancel = make('button', { type: 'button', class: 'link', click: () => slip.close() }, SANTA.setOutNo)
  const form = make(
    'form',
    {},
    make('h2', {}, SANTA.setOut),
    make('p', {}, SANTA.setOutUnder),
    make('label', {}, SANTA.houseName, house),
    make('label', {}, SANTA.builderName, by),
    wrong,
    make('div', { class: 'steps' }, cancel, send),
  )
  const slip = make('dialog', { 'aria-label': SANTA.setOut }, form)
  slip.addEventListener('close', () => slip.remove())
  // Once sent, the tag can be published even if the slip closes.
  // Keep it here until we can show the names that actually went on it.
  slip.addEventListener('cancel', event => {
    if (send.disabled && form.isConnected) event.preventDefault()
  })
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (send.disabled || !house.value.trim() || !by.value.trim()) return
    cancel.disabled = send.disabled = true
    send.textContent = SANTA.setOutBusy
    try {
      const one = await session.setOut(house.value.trim(), by.value.trim())
      store.setItem('ginger.by', one.by)
      if (one.changed?.length) {
        const names = one.changed.map(field => one[field]).join(' and ')
        const which = one.changed.length === 1 ? 'one of those names' : 'those names'
        const note = make('p', { role: 'status' }, `I wasn't sure about ${which}, so I put ${names} on the tag for you.`)
        const okay = make('button', { type: 'button', class: 'red-pill', click: () => slip.close() }, 'All right')
        slip.replaceChildren(note, make('div', { class: 'steps' }, okay))
        slip.addEventListener('close', () => done(one), { once: true })
        okay.focus()
      } else {
        slip.close()
        done(one)
      }
    } catch (error) {
      wrong.hidden = false
      wrong.textContent = error instanceof Error && 'body' in error ? error.message : SANTA.broke
      cancel.disabled = send.disabled = false
      send.textContent = SANTA.setOut
    }
  })
  document.body.append(slip)
  slip.showModal()
}
