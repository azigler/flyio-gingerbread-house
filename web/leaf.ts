// The leaf: what the person says in ballpoint, what Santa says in print.
import { store } from './store.ts'
import { make, need } from './dom.ts'
import { SANTA, span } from './lines.ts'
import type { Leaf, Note } from './session.ts'

const KEEP = 12
interface Said {
  who: 'mine' | 'santa'
  text: string
}

export class LeafView implements Leaf {
  /** Santa's side of the row over the button. */
  onStop: () => void = () => {}
  onSetOut: () => void = () => {}
  onFresh: () => void = () => {}
  onBack: () => void = () => {}
  canGoBack: () => boolean = () => false
  onOpen: (open: boolean) => void = () => {}
  private readonly notes = need<HTMLOListElement>('#notes')
  private readonly aside = need<HTMLElement>('#aside')
  private readonly words = need<HTMLInputElement>('#words')
  private readonly announcer = need<HTMLElement>('#announce')
  private readonly title = need<HTMLElement>('#title h2')
  private readonly under = need<HTMLElement>('#title p')
  private said: Said[] = []
  private pending: string[] = []
  private pieces = 0
  private busy = false
  private name = ''

  constructor() {
    // The newest line stays in sight when the book opens or a keyboard comes up.
    new ResizeObserver(() => this.down()).observe(this.notes)
    this.notes.addEventListener('scroll', () => this.edges(), { passive: true })
    void document.fonts.ready.then(() => this.down())
  }

  /** Said once to a screen reader. */
  announce(text: string): void {
    this.pending.push(text)
    if (this.pending.length > 1) return
    this.announcer.textContent = ''
    requestAnimationFrame(() => {
      this.announcer.textContent = this.pending.join(' ')
      this.pending = []
    })
  }

  private down(): void {
    this.notes.scrollTop = this.notes.scrollHeight
    this.edges()
  }

  private edges(): void {
    const { scrollTop, scrollHeight, clientHeight } = this.notes
    this.notes.classList.toggle('above', scrollTop > 1)
    this.notes.classList.toggle('below', scrollTop + clientHeight < scrollHeight - 1)
  }

  private put(who: Said['who'], ...inside: (Node | string)[]): HTMLLIElement {
    for (const old of this.notes.querySelectorAll('.new')) if (who === 'mine' || old.classList.contains('santa')) old.classList.remove('new')
    const item = make('li', { class: `${who} new` }, ...inside)
    this.notes.append(item)
    while (this.notes.children.length > KEEP) this.notes.firstElementChild?.remove()
    this.down()
    return item
  }

  private remember(who: Said['who'], text: string): void {
    if (!text) return
    this.said = [...this.said, { who, text }].slice(-KEEP)
    store.setItem('ginger.said', JSON.stringify(this.said))
  }

  /** What was said before the page was closed. */
  recall(): void {
    try {
      const said = JSON.parse(store.getItem('ginger.said') ?? '[]') as Said[]
      if (!Array.isArray(said) || !said.length) return
      this.notes.replaceChildren()
      for (const { who, text } of said) this.put(who === 'mine' ? 'mine' : 'santa', make('p', {}, String(text)))
      this.said = said
    } catch {
      // An old or broken note is no loss.
    }
  }

  forget(): void {
    this.said = []
    this.notes.replaceChildren()
    this.edges()
    store.removeItem('ginger.said')
  }

  /** Santa says something by himself. */
  tell(line: string): void {
    const last = this.notes.lastElementChild
    if (last?.classList.contains('santa') && last.textContent === line) return this.announce(line)
    this.put('santa', make('p', {}, line))
    this.announce(line)
  }

  note(words?: string): Note {
    const queued = this.busy
    const ns = 'http://www.w3.org/2000/svg'
    const scribble = document.createElementNS(ns, 'svg')
    scribble.setAttribute('class', 'scribble')
    scribble.setAttribute('viewBox', '0 0 150 24')
    const ink = document.createElementNS(ns, 'path')
    ink.setAttribute('d', 'M4 15c6-14 10-10 8 0 6-12 12-10 10 0 5-9 9-11 11-3s9 4 12-6c2 12 8 10 13 0 0 12 9 9 13-1 2 10 9 9 13 1 5-9 9-6 8 2 7-11 12-8 11 1 6-10 11-9 13-1s9 3 12-5')
    scribble.append(ink)
    const mine = this.put('mine', words === undefined ? scribble : make('p', {}, words))
    if (words !== undefined) this.remember('mine', words)
    let santa: HTMLLIElement | null = null
    let line: HTMLParagraphElement | null = null
    let heard = false
    let unread = ''
    let all = ''
    const waiting = () => {
      santa = this.put('santa', make('p', {}, queued ? SANTA.waiting : words === undefined ? SANTA.justSound : SANTA.thinking))
      santa.classList.add('wait')
    }
    waiting()
    const speak = (): HTMLLIElement => {
      if (!santa) santa = this.put('santa')
      if (santa.classList.contains('wait')) {
        santa.classList.remove('wait')
        santa.replaceChildren()
      }
      return santa
    }
    const flush = () => {
      if (unread.trim()) this.announce(unread.trim())
      unread = ''
    }
    this.flush = flush
    return {
      heard: (text) => {
        if (!text.trim() || heard) return
        heard = true
        this.announce(SANTA.youSaid(words ?? text))
        if (words !== undefined) return
        mine.replaceChildren(make('p', {}, text))
        this.remember('mine', text)
        this.down()
      },
      says: (bit, paragraph) => {
        if (paragraph) {
          line = null
          all += ' '
          unread += ' '
        }
        this.flush = flush
        if (!line) speak().append((line = make('p')))
        line.append(bit)
        unread += bit
        all += bit
        this.down()
      },
      adds: (text) => {
        speak().append(make('p', {}, text))
        unread += ` ${text}`
        all += ` ${text}`
        this.down()
      },
      slept: (seconds) => {
        const text = SANTA.slept(span(seconds))
        speak().append(make('p', {}, text))
        unread += `${text} `
        all += `${text} `
      },
      end: () => {
        flush()
        this.remember('santa', all.trim())
        if (words === undefined && mine.contains(scribble)) mine.remove()
        if (santa?.classList.contains('wait')) santa.remove()
        this.down()
      },
    }
  }
  private flush: () => void = () => {}

  working(on: boolean): void {
    this.busy = on
    this.table()
    this.row()
  }

  /** The big book on the table makes room as soon as something stands there. */
  private table(): void {
    document.body.toggleAttribute('data-baked', this.busy || this.pieces > 0)
  }

  landing(part: string): void {
    this.flush()
    const p = this.aside.querySelector('p')
    if (p) p.textContent = SANTA.landing(part)
  }

  count(pieces: number): void {
    this.pieces = pieces
    this.table()
    this.title.textContent = pieces ? this.name || SANTA.yours : SANTA.title
    this.under.textContent = pieces ? SANTA.yoursUnder(pieces) : SANTA.titleUnder
    if (!this.busy) this.row()
  }

  called(name: string): void {
    this.name = name
    this.count(this.pieces)
  }

  /** The row over the button: what comes down now, or what to do with a finished house. */
  private row(): void {
    const button = (text: string, run: () => void, more = '') => make('button', { type: 'button', class: `link ${more}`, click: run }, text)
    const kids = this.busy
      ? [make('p'), button(SANTA.stop, () => this.onStop(), 'red')]
      : this.pieces
        ? [button(SANTA.setOut, () => this.onSetOut(), 'red'), button(SANTA.newBoard, () => this.onFresh())]
        : []
    if (this.canGoBack()) kids.push(button(SANTA.putBack, () => this.onBack()))
    const focused = this.aside.contains(document.activeElement)
    this.aside.replaceChildren(...kids)
    this.aside.hidden = !kids.length
    if (focused) need<HTMLElement>('#talk').focus()
    this.down()
  }

  private wasOpen = true
  open(on: boolean, line?: string): void {
    if (!on && this.wasOpen && line && !this.busy) this.tell(line)
    this.wasOpen = on
    this.onOpen(on)
  }

  giveBack(words: string): void {
    if (!this.words.value) this.words.value = words
    this.words.dispatchEvent(new Event('input'))
  }
}
