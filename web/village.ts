// The village: the houses of others in the snow, each with its tag.
import type { VillageHouse } from '../server/wire.ts'
import { store } from './store.ts'
import { make } from './dom.ts'
import { SANTA } from './lines.ts'
import { paintHouse } from './paint.ts'
import type { Session } from './session.ts'

export interface VillageTools {
  session: Session
  leave(): void
  brought(house: VillageHouse): void
}

export async function openVillage(root: HTMLElement, { session, leave, brought }: VillageTools): Promise<void> {
  const street = make('ul', { class: 'street', 'aria-label': SANTA.village })
  const head = make('h2', { tabindex: '-1' }, SANTA.village)
  // On the shortest screens keep the invitation in the last sentence.
  const invitation = SANTA.villageUnder.lastIndexOf('. ') + 2
  const welcome = make('span', { class: 'welcome' }, SANTA.villageUnder.slice(0, invitation))
  const sign = make('div', { class: 'sign paper' }, head, make('p', {}, welcome, SANTA.villageUnder.slice(invitation)))
  root.replaceChildren(make('header', {}, sign, make('button', { type: 'button', class: 'red-pill home', click: leave }, SANTA.villageLeave)), street)
  root.scrollTop = 0
  head.focus()
  street.scrollLeft = 0

  // A house is fetched and painted when somebody walks up to it.
  const near = new IntersectionObserver(
    (seen) => {
      for (const { isIntersecting, target } of seen) {
        if (!isIntersecting) continue
        near.unobserve(target)
        const canvas = target as HTMLCanvasElement
        session
          .neighbour(canvas.dataset.id ?? '')
          .then((one) => {
            // Turning the phone or loading a taller tag changes the shared sky.
            // Repaint at the new aspect ratio, and keep the snow under the houses.
            new ResizeObserver(([box]) => {
              if (!box?.contentRect.height) return
              street.style.setProperty('--sky', `${box.contentRect.height}px`)
              paintHouse(canvas, one.state.pieces)
            }).observe(canvas)
          })
          .catch(() => {})
      }
    },
    { root: street, rootMargin: '0px 400px' },
  )

  const plot = (house: VillageHouse) => {
    const canvas = make('canvas', { role: 'img', 'aria-label': `${house.name}, a gingerbread house` })
    canvas.dataset.id = house.id
    const trouble = make('p', { role: 'alert', hidden: true })
    const explain = (error: unknown) => {
      trouble.hidden = false
      trouble.textContent = error instanceof Error && 'body' in error ? error.message : SANTA.villageBroke
    }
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
        explain(error)
      }
    })
    const report = make('button', { type: 'button', class: 'link' }, SANTA.report)
    report.addEventListener('click', async () => {
      trouble.hidden = true
      report.disabled = true
      try {
        await session.report(house.id)
        report.replaceWith(make('p', { role: 'status' }, SANTA.reported))
      } catch (error) {
        report.disabled = false
        explain(error)
      }
    })
    const item = make('li', { class: 'plot' }, canvas, make('div', { class: 'tag paper' }, make('h3', {}, house.name), make('p', { class: 'by' }, SANTA.by(house.by)), bring, report, trouble))
    near.observe(canvas)
    return item
  }

  const walk = async (after?: string): Promise<void> => {
    try {
      const { houses, next } = await session.village(after)
      street.append(...houses.map(plot))
      if (!street.children.length) street.append(make('li', { class: 'nobody sign paper' }, SANTA.villageEmpty))
      if (next) {
        const more = make('li', { class: 'more' }, make('button', { type: 'button', class: 'red-pill' }, SANTA.villageMore))
        more.addEventListener('click', () => {
          more.remove()
          void walk(next)
        })
        street.append(more)
      }
    } catch (error) {
      street.append(make('li', { class: 'nobody sign paper' }, error instanceof Error && 'body' in error ? error.message : SANTA.villageBroke))
    }
  }
  await walk()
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
