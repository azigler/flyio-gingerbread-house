import { apply, count, read } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import { complete, EmptyJar, listen, sol, type Gateway } from '../agent/connectors.ts'
import { readOrders, unsafe } from '../agent/orders.ts'
import { flour, mixer, oven, prompt, stepBack, tooMany } from '../agent/santa.ts'
import type { Saved, Store } from './store.ts'
import type { LookRequest, SayLine, SayText } from './wire.ts'

export type Wish = SayText | { audio: Uint8Array<ArrayBuffer>; type: string; sees?: State2['sees'] } | LookRequest

export async function turn(store: Store, gateway: Gateway, saved: Saved, wish: Wish, signal: AbortSignal,
  send: (line: SayLine) => void, slept?: number, address = '') {
  const looking = 'picture' in wish
  let listening = 'audio' in wish
  let placed = 0, added = 0, refused = 0
  let newWish = !looking, look = false
  let line: string | undefined
  function say(text: string) { send({ t: 'say', rev: saved.rev, text }) }

  function place(raw: string) {
    signal.throwIfAborted()
    if (looking && placed + refused >= 25) { refused++; return }
    const order = read(raw, saved.state.board)
    if (!order.ok) { refused++; return }
    const { op } = order
    if (looking && (op.op === 'undo' || op.op === 'clear' || op.op === 'show')) { refused++; return }
    if (('id' in op && unsafe(op.id)) || (op.op === 'make' && unsafe(op.make))) { refused++; return }
    const { state, answer } = apply(saved.state, op, newWish)
    if (!answer.ok) { refused++; return }
    if (op.op !== 'show') {
      const next = { ...saved, state, rev: saved.rev + 1 }
      if (!store.save(next)) { refused++; return }
      Object.assign(saved, next)
      newWish = op.op === 'undo'
    }
    placed++
    if (op.op === 'add') added++
    send({ t: 'part', rev: saved.rev, op: answer.op })
  }

  try {
    if (store.limited(address)) { line = tooMany; return }
    if (!store.model(address)) { line = flour; return }
    let text = ''
    if ('audio' in wish) {
      const heard = await listen(gateway, wish.audio, wish.type, signal, () => store.recording(wish.audio.byteLength))
      if (!heard) { line = "My ears need a little rest. Would you type your wish for me?"; return }
      if (heard.seconds > 30.5) { line = "Could you tell me a little at a time? I can hear half a minute at once."; return }
      text = heard.text
    } else if (!looking) text = wish.text.trim()
    signal.throwIfAborted()
    if (!looking) {
      send({ t: 'heard', rev: saved.rev, text, slept })
      if (!text) { line = mixer; return }
      if (wish.sees) saved.state = { ...saved.state, sees: wish.sees }
    }
    listening = false
    let model = store.model(address)
    if (!model) { line = flour; return }
    if (looking && saved.look === sol) model = sol
    delete saved.look
    if (looking) {
      store.save(saved)
      say(stepBack)
    }
    const messages = prompt(saved.state, saved.history, text, slept, looking ? wish.picture : undefined)
    const stream = complete(gateway, model, messages, signal, chosen => {
      if (chosen !== model) say('')
      model = chosen
      return store.reserve(chosen, address)
    }, { looking })
    const santa = await readOrders(stream, speech => { if (!looking) say(speech) }, place, looking)
    signal.throwIfAborted()
    if (!looking) {
      saved.history = [...saved.history, { visitor: text, santa }].slice(-6)
      look = added >= 8
      if (look) saved.look = model
      store.save(saved)
    }
    if (refused > (placed + refused) / 4) line = "I'm sorry, I couldn't get it all to stick!"
  } catch (error) {
    if (!signal.aborted) {
      if (error instanceof EmptyJar) line = store.limited(address) ? tooMany : flour
      else line = listening ? mixer : oven
    }
  } finally {
    const open = !!store.model(address)
    send({ t: 'done', rev: saved.rev, pieces: count(saved.state.board), refused,
      line: line ?? (open ? undefined : flour), open, look })
  }
}
