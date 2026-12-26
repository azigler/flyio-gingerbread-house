// Santa's Pantry Book. It never places a part: it only says how to ask for one.
import { make } from './dom.ts'
import { SANTA } from './lines.ts'
import { PARTS, SHELVES } from './pantry.ts'

export function fillBook(book: HTMLElement, idea: (words: string) => void, shut: () => void): void {
  const could = make('div', { class: 'could', 'aria-live': 'polite' }, SANTA.bookTap)
  let pressed: HTMLButtonElement | null = null
  const shelf = ({ title, parts }: (typeof SHELVES)[number]) =>
    make(
      'section',
      { class: 'shelf' },
      make('h3', {}, title),
      make(
        'ul',
        {},
        ...parts.map(([name, say]) => {
          const plate = make('span', { class: 'plate' })
          const i = PARTS.indexOf(name)
          plate.style.backgroundPosition = `${-(i % 8) * 72}px ${-Math.floor(i / 8) * 60}px`
          const button = make('button', { type: 'button', class: 'part', 'aria-pressed': 'false' }, plate, name)
          button.addEventListener('click', () => {
            pressed?.setAttribute('aria-pressed', 'false')
            pressed = button
            button.setAttribute('aria-pressed', 'true')
            could.replaceChildren(make('span', {}, SANTA.could), ' ', make('q', {}, say))
          })
          return make('li', {}, button)
        }),
      ),
    )
  book.replaceChildren(
    make('header', {}, make('h2', { tabindex: '-1' }, SANTA.book), make('p', {}, SANTA.bookUnder), make('button', { type: 'button', class: 'shut', click: shut }, SANTA.bookClose)),
    make(
      'div',
      { class: 'pages' },
      make('div', { class: 'left' }, ...SHELVES.slice(0, 4).map(shelf)),
      make('div', { class: 'right' }, ...SHELVES.slice(4).map(shelf)),
      make(
        'section',
        { class: 'ideas' },
        make('h3', {}, SANTA.ideasTitle),
        make('ul', {}, ...SANTA.ideas.map((words) => make('li', {}, make('button', { type: 'button', click: () => idea(words) }, `“${words}”`)))),
      ),
      make('section', { class: 'how' }, make('h3', {}, SANTA.howTitle), make('p', {}, SANTA.how)),
    ),
    could,
  )
}
