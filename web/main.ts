// The page. Everything that a person sees first is in index.html; this file wakes it up.
import { store } from './store.ts'
import { make, need } from './dom.ts'
import { Microphone } from './ear.ts'
import { Hold, type HoldState } from './hold.ts'
import { LateKitchen } from './kitchen.ts'
import { LeafView } from './leaf.ts'
import { SANTA } from './lines.ts'
import { KEYS, Session } from './session.ts'
import { sound } from './sound.ts'
import { tour } from './tour.ts'

const talk = need<HTMLButtonElement>('#talk')
const says = need<HTMLElement>('#talk-says')
const wave = need<HTMLCanvasElement>('#wave')
const write = need<HTMLFormElement>('#write')
const words = need<HTMLInputElement>('#words')
const book = need<HTMLElement>('#book')
const cover = need<HTMLButtonElement>('#cover')
const village = need<HTMLElement>('#village')
const toVillage = need<HTMLButtonElement>('#to-village')
const leafEl = need<HTMLElement>('#leaf')

const leaf = new LeafView()
const room = sound(need('#kitchen'))
let session: Session
const kitchen = new LateKitchen(
  need<HTMLCanvasElement>('#table'),
  () => session.state(),
  (side) => {
    session.sees = side
  },
  room.land,
)
session = new Session({ fetch: (path, init) => fetch(path, init), hidden: () => document.hidden, store, kitchen, leaf })

// ---- the button
const ear = new Microphone()
let calm = matchMedia('(prefers-reduced-motion: reduce)').matches
let rest: string = SANTA.hold
const LABEL: Record<Exclude<HoldState, 'rest'>, string> = { asking: SANTA.asking, hearing: SANTA.hearing, closing: SANTA.closing }

function drawWave(): void {
  if (talk.dataset.state !== 'hearing') return
  const pen = wave.getContext('2d')
  const { clientWidth: w, clientHeight: h } = wave
  if (pen && w) {
    const ratio = Math.min(devicePixelRatio, 2)
    if (wave.width !== Math.round(w * ratio)) {
      wave.width = Math.round(w * ratio)
      wave.height = Math.round(h * ratio)
    }
    levels.push(ear.level())
    if (levels.length > 48) levels.shift()
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, w, h)
    pen.strokeStyle = '#fbf0d9'
    pen.lineWidth = 3
    pen.lineCap = 'round'
    pen.beginPath()
    const step = w / 48
    // In calm mode the wave stands still and only grows and shrinks.
    const now = levels.at(-1) ?? 0
    for (let i = 0; i < 48; i++) {
      const loud = calm ? now * (0.55 + 0.45 * Math.sin(i * 1.7)) : (levels[levels.length - 48 + i] ?? 0)
      const tall = 1.5 + loud * (h - 5)
      pen.moveTo((i + 0.5) * step, (h - tall) / 2)
      pen.lineTo((i + 0.5) * step, (h + tall) / 2)
    }
    pen.stroke()
  }
  requestAnimationFrame(drawWave)
}
const levels: number[] = []

let intro = { end() {} }
const hold = new Hold({
  ear,
  touch: () => session.wake(),
  send: (sound) => {
    rest = SANTA.hold
    begin()
    void session.say(sound)
  },
  state: (state) => {
    room.listening(state !== 'rest')
    talk.dataset.state = state
    says.textContent = state === 'rest' ? rest : LABEL[state]
    if (state === 'hearing') {
      session.skipLook()
      levels.length = 0
      intro.end()
      drawWave()
    }
  },
  hint: (hint) => {
    if (hint === 'refused') {
      leaf.tell(SANTA.micNone)
      words.focus()
      return
    }
    if (hint === 'ready') {
      rest = SANTA.ready
      says.textContent = rest
    }
    leaf.tell(hint === 'ready' ? SANTA.micReady : SANTA.tap)
  },
})

const closed = () => talk.hasAttribute('aria-disabled')
const press = () => {
  if (!closed()) void hold.press()
}
let pointer: number | null = null
let spaceDown = false
talk.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || pointer !== null || spaceDown || hold.state !== 'rest' || closed()) return
  pointer = e.pointerId
  try {
    talk.setPointerCapture(e.pointerId)
  } catch {
    // The window listens too.
  }
  press()
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  window.addEventListener(type, (e) => {
    if (pointer !== e.pointerId) return
    pointer = null
    hold.release()
  })
}
function releaseAll(): void {
  pointer = null
  spaceDown = false
  hold.release()
}
addEventListener('blur', releaseAll)
addEventListener('pagehide', releaseAll)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    session.skipLook()
    releaseAll()
  }
})
talk.addEventListener('contextmenu', (e) => e.preventDefault())
// Enter, or the double tap of a screen reader: once to begin, once more to send.
talk.addEventListener('click', (e) => {
  if (e.detail !== 0 || pointer !== null || spaceDown) return
  if (hold.state === 'hearing') hold.release()
  else press()
})

/** The space bar talks from everywhere but where it has its own work. */
const ownSpace = (target: EventTarget | null) => target instanceof Element && target !== talk && Boolean(target.closest('input, textarea, button, a, select, dialog, #village'))
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !ownSpace(e.target)) {
    e.preventDefault()
    if (e.repeat || spaceDown || pointer !== null || hold.state !== 'rest') return
    spaceDown = true
    press()
  } else if (e.key === 'Escape') {
    if (hold.state === 'hearing') hold.drop()
    else if (!village.hidden) leaveVillage()
    else if (!book.hidden) shutBook()
  }
})
addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || !spaceDown) return
  spaceDown = false
  if (!ownSpace(e.target)) e.preventDefault()
  hold.release()
})

// ---- the typing line
const full = () => write.toggleAttribute('data-full', Boolean(words.value))
words.addEventListener('input', full)
words.addEventListener('focus', () => session.wake())
write.addEventListener('submit', (e) => {
  e.preventDefault()
  const text = words.value.trim()
  if (!text || closed()) return
  words.value = ''
  full()
  intro.end()
  begin()
  void session.say(text)
})

/** Something is on its way: on a phone the book makes room for the table. */
function begin(): void {
  if (!book.hidden && !matchMedia('(min-width: 900px)').matches) shutBook(false)
}

// ---- the book
async function openBook(): Promise<void> {
  if (!book.childElementCount) {
    const { fillBook } = await import('./book.ts')
    fillBook(
      book,
      (idea) => {
        words.value = idea
        full()
        if (!matchMedia('(min-width: 900px)').matches) shutBook(false)
        words.focus()
      },
      () => shutBook(),
    )
  }
  intro.end()
  book.hidden = false
  cover.hidden = true
  cover.setAttribute('aria-expanded', 'true')
  document.body.dataset.view = 'book'
  need<HTMLElement>('h2', book).focus()
}
function shutBook(focus = true): void {
  book.hidden = true
  cover.hidden = false
  cover.setAttribute('aria-expanded', 'false')
  document.body.dataset.view = 'table'
  if (focus) cover.focus()
}
cover.addEventListener('click', () => void openBook())
// The book on a phone ends where the button begins.
new ResizeObserver(([box]) => {
  if (box) document.documentElement.style.setProperty('--controls', `${Math.ceil(box.contentRect.height + 14)}px`)
}).observe(need('#talkbox'))

// ---- the village
const kitchenParts = [leafEl, need<HTMLElement>('#kitchen'), cover, book]
async function goToVillage(): Promise<void> {
  const { openVillage } = await import('./village.ts')
  intro.end()
  village.hidden = false
  for (const el of kitchenParts) el.inert = true
  await openVillage(village, {
    session,
    leave: leaveVillage,
    brought: (house) => {
      leaveVillage()
      leaf.forget()
      leaf.called(house.name)
      leaf.tell(SANTA.brought(house.name, house.by))
      session.name = house.name
    },
  })
}
function leaveVillage(): void {
  village.hidden = true
  village.replaceChildren()
  for (const el of kitchenParts) el.inert = false
  toVillage.focus()
}
toVillage.addEventListener('click', () => void goToVillage())

leaf.onStop = () => void session.stop()
leaf.onSetOut = async () => {
  const { askNames } = await import('./village.ts')
  askNames(session, session.name, (house) => {
    session.name = house.name
    leaf.called(house.name)
    leaf.tell(SANTA.setOutDone(house.name))
    void goToVillage()
  })
}
const another = (move: () => Promise<void>, line: string) => async () => {
  try {
    await move()
    leaf.forget()
    leaf.called(session.name)
    leaf.tell(line)
  } catch (error) {
    leaf.tell(error instanceof Error && 'body' in error ? error.message : SANTA.broke)
  }
}
leaf.onFresh = another(() => session.swap(), SANTA.fresh)
leaf.onBack = another(() => session.back(), SANTA.isBack)
leaf.canGoBack = () => session.before !== null
leaf.onOpen = (open) => {
  talk.toggleAttribute('aria-disabled', !open)
  if (!open) talk.setAttribute('aria-disabled', 'true')
  write.hidden = !open
  if (hold.state === 'rest') says.textContent = open ? rest : SANTA.closed
}

// ---- the start
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => {
  calm = e.matches
})
need('#talkbox').append(make('p', { id: 'space', 'aria-hidden': 'true' }, SANTA.space))
full()
if (session.id) {
  leaf.called(session.name)
  leaf.recall()
  session
    .start()
    .then(() => leaf.tell(session.open ? SANTA.helloBack : SANTA.flour))
    .catch(() => leaf.tell(SANTA.broke))
}
intro = tour()
addEventListener('storage', (e) => {
  if (e.key === KEYS.news) void session.elsewhere(e.newValue)
})
// The leaf is painted first; the kitchen is heavy and comes after it.
requestAnimationFrame(() => setTimeout(() => void kitchen.light(), 0))
