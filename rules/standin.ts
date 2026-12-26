// Only for exercising the stream before the real kitchen arrives.
import type { Answer, OpenHouse, Order, Piece, Side, State } from './types.ts'

export const openHouse: OpenHouse = saved => {
  const state: State = structuredClone(saved ?? { v: 1, pieces: [], wishes: [], sees: 'front' })
  function place(order: Order, wish: number, replay = false): Answer {
    const { op } = order
    const before = state.pieces
    const id = 'id' in order ? order.id : undefined
    const pieces: Piece[] = []
    if (op === 'undo') {
      state.wishes.pop()
      state.pieces = []
      for (const w of state.wishes) for (const o of w.orders) place(o, w.wish, true)
      pieces.push(...state.pieces)
    } else if (op === 'clear') state.pieces = []
    else if (op !== 'show') {
      const old = before.find(p => p.id === id)
      state.pieces = before.filter(p => p.id !== id)
      if (op !== 'remove') {
        const [x, b] = ('at' in order && order.at) || [0, 0]
        const part = (Array.isArray(order.part) ? order.part[0] : order.part) ?? old?.part ?? 'snowman'
        pieces.push({ id: order.id, part, on: order.on ?? old?.on ?? 'board', face: order.face ?? 'top',
          pos: [x, 0, -b], quat: [0, 0, 0, 1], size: Array.isArray(order.size) ? order.size : [1, 1, 1], side: state.sees })
        state.pieces.push(...pieces)
      }
    }
    if (!replay && op !== 'undo' && op !== 'show') {
      if (state.wishes.at(-1)?.wish !== wish) state.wishes.push({ wish, orders: [] })
      state.wishes.at(-1)!.orders.push(order)
    }
    const gone = before.filter(p => !state.pieces.some(q => q.id === p.id)).map(p => p.id)
    return { status: 'placed', op, id, pieces, moved: [], gone }
  }
  const api = { apply: (list: unknown[], wish: number) => list.map(o => place(o as Order, wish)), state: () => structuredClone(state),
    look: (side: Side) => { state.sees = side }, undo: () => place({ op: 'undo' }, 0), clear: (wish: number) => place({ op: 'clear' }, wish),
    show: (id: string) => place({ op: 'show', id }, 0), stop: () => ({ landed: state.pieces.map(p => p.id), discarded: [] }),
    load: (saved: State) => Object.assign(state, structuredClone(saved)) }
  return api
}
