// Three cards on the first visit. They are never in the way: the button works while they are there.
import { store } from './store.ts'
import { gumdrop, make } from './dom.ts'
import { SANTA } from './lines.ts'

const SEEN = 'ginger.tour'

export function tour(): { end: () => void } {
  if (store.getItem(SEEN)) return { end() {} }
  let at = 0
  const card = make('section', { id: 'tour', 'aria-label': SANTA.tourName })
  const end = () => {
    store.setItem(SEEN, '1')
    const inside = card.contains(document.activeElement)
    card.remove()
    if (inside) document.querySelector<HTMLElement>('#talk')?.focus()
  }
  const show = (focus: boolean) => {
    const text = SANTA.tour[at]
    if (!text) return end()
    card.dataset.card = String(at)
    const title = make('h2', { tabindex: '-1' }, text.title)
    const ns = 'http://www.w3.org/2000/svg'
    const arrow = document.createElementNS(ns, 'svg')
    arrow.setAttribute('class', 'arrow')
    arrow.setAttribute('viewBox', '0 0 96 74')
    arrow.setAttribute('aria-hidden', 'true')
    const line = document.createElementNS(ns, 'path')
    line.setAttribute('d', 'M92 8C58 4 26 22 8 62M4 38l4 25 23-8')
    arrow.append(line)
    card.replaceChildren(
      arrow,
      make('div', { class: 'dots' }, ...SANTA.tour.map((_, i) => gumdrop(i === at ? 'now' : '')), make('span', {}, `Card ${at + 1} of ${SANTA.tour.length}`)),
      title,
      make('p', {}, text.text),
      make(
        'div',
        { class: 'steps' },
        make('button', { type: 'button', class: 'link red', click: end }, SANTA.tourSkip),
        make('button', { type: 'button', class: 'green', click: () => (at++, show(true)) }, text.next),
      ),
    )
    if (focus) title.focus()
  }
  show(false)
  document.querySelector('#leaf')?.before(card)
  return { end }
}
