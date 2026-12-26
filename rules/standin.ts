import type { Answer, OpenHouse, Order, Piece, Side, State } from './types.ts'
export const openHouse: OpenHouse = saved => {
  const state: State = structuredClone(saved ?? { v: 1, pieces: [], wishes: [], sees: 'front' })
  function place(order: Order, wish: number): Answer {
    const { op } = order, board = new Map<string, Piece>(), id = 'id' in order ? order.id : undefined
    if ('text' in order) return { status: 'refused', op, id, why: 'not_yet', ...{ line: 'My writing icing is still cold.' } }
    if (op === 'undo') state.wishes.pop()
    else if (op !== 'show') {
      if (state.wishes.at(-1)?.wish !== wish) state.wishes.push({ wish, orders: [] })
      state.wishes.at(-1)!.orders.push(order)
    }
    for (const { orders } of state.wishes) for (const o of orders) {
      if (o.op === 'clear') board.clear()
      if (o.op === 'remove') board.delete(o.id)
      if (o.op !== 'add' && o.op !== 'change' && o.op !== 'row') continue
      const [x, b] = ('at' in o && o.at) || [0, 0]
      const part = (Array.isArray(o.part) ? o.part[0] : o.part) ?? board.get(o.id)?.part ?? 'snowman'
      board.set(o.id, { id: o.id, part, on: o.on ?? 'board', face: o.face ?? 'top', side: 'front',
        pos: [x, 0, -b], quat: [0, 0, 0, 1], size: Array.isArray(o.size) ? o.size : [1, 1, 1] })
    }
    const gone = state.pieces.filter(p => !board.has(p.id)).map(p => p.id)
    state.pieces = [...board.values()]
    const pieces = state.pieces.filter(p => op === 'undo' || (op !== 'show' && p.id === id))
    return { status: 'placed', op, id, pieces, gone, moved: [] }
  }
  return { apply: (list: unknown[], wish: number) => list.map(o => place(o as Order, wish)), state: () => structuredClone(state),
    look: (side: Side) => { state.sees = side }, undo: () => place({ op: 'undo' }, 0), clear: (wish: number) => place({ op: 'clear' }, wish),
    show: (id: string) => place({ op: 'show', id }, 0), stop: () => ({ landed: state.pieces.map(p => p.id), discarded: [] }),
    load: (saved: State) => Object.assign(state, structuredClone(saved)) }
}
