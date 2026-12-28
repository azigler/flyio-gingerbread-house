// Three cards on the first visit. The arrow lives outside the tilted paper in viewport coordinates.
import { store } from './store.ts'
import { gumdrop, make, need } from './dom.ts'
import { SANTA } from './lines.ts'

const SEEN = 'ginger.tour'

export function tour(): { end: () => void } {
  if (store.getItem(SEEN)) return { end() {} }
  let at = 0
  const card = make('section', { id: 'tour', 'aria-label': SANTA.tourName })
  const ns = 'http://www.w3.org/2000/svg'
  const arrow = document.createElementNS(ns, 'svg')
  arrow.setAttribute('class', 'arrow')
  arrow.setAttribute('aria-hidden', 'true')
  const shaft = document.createElementNS(ns, 'line')
  const head = document.createElementNS(ns, 'path')
  head.setAttribute('d', 'M-16 -11L0 0L-16 11')
  arrow.append(shaft, head)

  function aim() {
    if (!card.isConnected) return
    const box = card.getBoundingClientRect()
    const target = need(['#talk', '#table', '#cover'][at]!).getBoundingClientRect()
    const desk = matchMedia('(min-width: 900px)').matches
    const left = desk && at === 0
    const up = !desk && at === 1
    const book = !desk && at === 2
    const x = box.left + (left ? 0 : book ? 5 : box.width * .5)
    const y = up ? box.top : left ? box.bottom - 72 : box.bottom
    // Aim low on the table, where the board sits. Keep the phone's book arrow beside the controls.
    const dx = target.left + (book ? 13 : target.width * .5) - x
    const dy = target.top + target.height * (at === 1 ? .68 : .5) - y
    const distance = Math.hypot(dx, dy)
    const length = book ? distance - target.height / 2 - 3 : Math.min(desk ? 90 : 64, distance - 12)
    arrow.style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(dy, dx)}rad)`
    shaft.setAttribute('x2', String(length))
    head.setAttribute('transform', `translate(${length} 0)`)
  }

  const observer = new ResizeObserver(aim)
  const end = () => {
    store.setItem(SEEN, '1')
    const inside = card.contains(document.activeElement)
    observer.disconnect()
    window.removeEventListener('resize', aim)
    card.remove()
    arrow.remove()
    if (inside) need<HTMLElement>('#talk').focus()
  }
  const show = (focus: boolean) => {
    const text = SANTA.tour[at]
    if (!text) return end()
    card.dataset.card = String(at)
    const title = make('h2', { tabindex: '-1' }, text.title)
    card.replaceChildren(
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
    aim()
  }
  need('#leaf').before(card, arrow)
  for (const element of [card, need('#kitchen'), need('#talkbox'), need('#cover')]) observer.observe(element)
  window.addEventListener('resize', aim)
  show(false)
  return { end }
}
