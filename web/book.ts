import { STUFFS } from '../sculpt/types.ts'
import { make } from './dom.ts'
import { SANTA } from './lines.ts'
import { labels } from './pantry.ts'

export function fillBook(book: HTMLElement, idea: (words: string) => void, shut: () => void): void {
  const wishes = SANTA.ideas.map(words => make('li', {}, make('button', { type: 'button', click: () => idea(words) }, words)))
  const shelf = STUFFS.map((stuff, i) => {
    const plate = make('span', { class: 'plate' })
    plate.style.backgroundPosition = `${-(i % 8) * 72}px ${-Math.floor(i / 8) * 60}px`
    return make('li', {}, plate, labels[stuff])
  })
  book.replaceChildren(
    make('header', {}, make('h2', { tabindex: '-1' }, SANTA.book), make('p', {}, SANTA.bookUnder), make('button', { type: 'button', class: 'shut', click: shut }, SANTA.bookClose)),
    make(
      'div', { class: 'pages' },
      make('section', { class: 'ideas' }, make('h3', {}, SANTA.ideasTitle), make('p', {}, SANTA.bookTap), make('ul', {}, ...wishes)),
      make('div', {},
        make('section', { class: 'shelf' }, make('h3', {}, SANTA.stuffTitle), make('ul', {}, ...shelf)),
        make('section', { class: 'how' }, make('h3', {}, SANTA.howTitle), make('p', {}, SANTA.how)),
      ),
    ),
    make('p', { class: 'dare' }, SANTA.dare),
  )
}
