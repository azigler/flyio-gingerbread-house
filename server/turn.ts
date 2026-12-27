import { isDeepStrictEqual } from 'node:util'
import { getPart, openHouse } from '../rules/index.ts'
import { placementNote } from '../rules/geometry.ts'
import type { Answer, Order, PlacementNote, Side } from '../rules/types.ts'
import { complete, listen, type Gateway } from '../agent/connectors.ts'
import { readOrders } from '../agent/orders.ts'
import { flour, mixer, oven, prompt, type Message } from '../agent/santa.ts'
import type { Saved, Store } from './store.ts'
import type { SayLine } from './wire.ts'

export type Wish = { sees?: Side } & ({ text: string } | { audio: Uint8Array<ArrayBuffer>; type: string })
type Rejection = { order: Order; existingPart?: string; answer: Extract<Answer, { status: 'refused' }> }

const plurals = new Set([
  'pretzel logs', 'almond slices', 'ginger shingles', 'chocolate squares', 'candy button tiles',
  'fairy lights', 'piped shells', 'loops', 'long drips', 'curls', 'candy buttons', 'chocolate pebbles', 'sugar pearls',
])

function spoken(name: string) {
  return name === 'mouse, red scarf' ? 'mouse in the red scarf' : name
}

export function apology(refused: Rejection[]): string {
  // Only a name from the pantry may go into speech. Orders can contain
  // untrusted words, even when their spelling looks like a part name.
  const parts = new Set<string>()
  for (const { order, existingPart } of refused) {
    const names = existingPart ?? ('part' in order ? order.part : undefined)
    if (!names) continue
    for (const raw of Array.isArray(names) ? names : [names]) {
      const part = getPart(raw)
      if (part) parts.add(part.name)
    }
  }
  const what = [...parts].map(spoken).join(' and the ')
  const single = parts.size === 1 && !plurals.has(what)
  const missing = parts.size === 1 || parts.size === 2
    ? `the ${what} to stay where you wanted ${single ? 'it' : 'them'}`
    : 'everything to stick'
  return `I couldn't quite get ${missing}. Shall we try a little more icing?`
}

export function fitted(note: PlacementNote): string | undefined {
  const name = getPart(note.part)?.name
  if (!name) return
  const part = spoken(name)
  if (note.why === 'limit') return plurals.has(name)
    ? `The ${part} are as big as they go, I'm afraid.`
    : `The ${part} is as big as it goes, I'm afraid.`
  if (note.why === 'room') return `There wasn't room to make the ${part} any bigger.`
  return `The ${part} wouldn't budge. Would you tell me another way?`
}

export function fullBoard(saved: Saved) {
  if (saved.state.wishes.length >= 200)
    return "This house is full of memories! I'd love to start a fresh board with you, or we could set this one out in the village."
}

export async function turn(store: Store, gateway: Gateway, saved: Saved, wish: Wish, signal: AbortSignal,
  send: (line: SayLine) => void, slept?: number, open = openHouse) {
  const refused: Rejection[] = []
  let unreadable = 0
  let placed = 0
  const skipped: Rejection['answer'][] = []
  let line: string | undefined
  let listening = 'audio' in wish
  try {
    // A previous wish may have filled the board while this one waited.
    line = fullBoard(saved)
    if (line) return
    const house = open(saved.state)
    const replay = house.state()
    if (replay.pieces.length !== saved.state.pieces.length || replay.wishes.length !== saved.state.wishes.length) {
      line = oven
      return
    }
    if (!store.model()) { line = flour; return }
    let text: string
    if ('audio' in wish) {
      const heard = await listen(gateway, wish.audio, wish.type, signal, () => store.recording(wish.audio.byteLength))
      if (!heard) { line = "My ears need a little rest. Would you type your wish for me?"; return }
      if (heard.seconds > 30.5) { line = "Could you tell me a little at a time? I can hear half a minute at once."; return }
      text = heard.text
    } else text = wish.text.trim()
    signal.throwIfAborted()
    send({ t: 'heard', rev: saved.rev, text, slept })
    if (!text) { line = mixer; return }
    listening = false
    if (wish.sees) house.look(wish.sees)
    const messages = prompt(house.state(), saved.history, text, slept)
    const number = ++saved.wish
    const original = new Map(replay.pieces.map(piece => [piece.id, piece]))
    const added = new Set<string>()
    const pending = new Map<string, PlacementNote>()

    function place(order: Order, retryOf?: Order): boolean {
      signal.throwIfAborted()
      const answer = house.apply([order], number)[0]!
      if (answer.status === 'placed') {
        const state = house.state()
        if (order.op === 'undo') {
          pending.clear()
          added.clear()
        }
        for (const id of answer.gone) pending.delete(id)
        if (order.op === 'add' || order.op === 'row') {
          for (const piece of answer.pieces) added.add(piece.id)
        }
        // Only a change to a piece from before the wish can warrant a closing line.
        if (order.op === 'change' && original.has(order.id) && !added.has(order.id)) {
          // A local retry can replace the requested size with a smaller one.
          if (retryOf?.op === 'change' && retryOf.size !== undefined) {
            const piece = state.pieces.find(piece => piece.id === order.id)
            if (piece) answer.note = placementNote(piece, retryOf.size, !answer.pieces.length)
          }
          if (order.size !== undefined || order.part !== undefined) pending.delete(order.id)
          if (answer.note) pending.set(order.id, answer.note)
        } else delete answer.note
        if (JSON.stringify(state) !== JSON.stringify(saved.state)) {
          saved.state = state
          saved.rev++
          store.save(saved)
        }
      }
      send({ t: 'part', rev: saved.rev, order, answer })
      if (answer.status === 'placed') {
        placed++
        // A partially placed row already owns its id. Do not replay the row.
        if ('refused' in answer && Array.isArray(answer.refused)) skipped.push(...answer.refused)
        return true
      }
      if (!retryOf && answer.nearest) return place({ ...order, ...answer.nearest }, order)
      // A move may give just the id. Keep the pantry name from this
      // moment, even if a later order takes that piece away.
      const existingPart = order.op === 'change' && !order.part
        ? saved.state.pieces.find(piece => piece.id === order.id)?.part : undefined
      refused.push({ order, answer, existingPart })
      return false
    }

    async function round(input: Message[], repair?: Rejection[]) {
      const model = store.model()
      if (!model) { line = flour; return }
      const stream = complete(gateway, model, input, signal, () => store.reserve(model))
      return readOrders(stream, text => send({ t: 'say', rev: saved.rev, text }), order => {
        if (repair) {
          const item = repair.shift()
          if (!item || order.op !== item.order.op) return
          refused.splice(refused.indexOf(item), 1)
        }
        place(order)
      }, !!repair, () => { unreadable++ })
    }
    const santa = await round(messages)
    if (santa === undefined) return
    const fix = refused.filter(({ answer }) => ['no_such_part', 'wrong_roof', 'id_taken'].includes(answer.why))
    if (fix.length) {
      // The first answer stands, whatever becomes of its repair.
      await round([...prompt(house.state(), saved.history, text), { role: 'assistant', content: santa },
        { role: 'system', content: 'Repair only these refusals. Output just one corrected JSON order per line, same operations in the same order. No speech. ' + JSON.stringify(fix) }], fix).catch(error => { if (signal.aborted) throw error })
    }
    saved.history = [...saved.history, { visitor: text, santa }].slice(-6)
    store.save(saved)
    const sameBoard = saved.state.pieces.length === original.size &&
      saved.state.pieces.every(piece => isDeepStrictEqual(piece, original.get(piece.id)))
    const notes = [...pending.values()].filter(note => note.why !== 'unchanged' || sameBoard)
    // One sweet missing on a whole new house is nothing to say sorry for; one of two small changes is.
    if (refused.length + unreadable + notes.length > placed / 8) {
      line ??= refused.length || !notes.length ? apology(refused) : fitted(notes[0]!)
    }
  } catch {
    if (!signal.aborted) line = listening ? mixer : oven
  } finally {
    const open = !!store.model()
    const failures = [...refused.map(item => item.answer), ...skipped].map(({ id, why }) => ({ id, why }))
    for (let i = 0; i < unreadable; i++) failures.push({ id: undefined, why: 'bad_order' })
    send({ t: 'done', rev: saved.rev, pieces: saved.state.pieces.length,
      refused: failures, line: line ?? (open ? undefined : flour), open })
  }
}
