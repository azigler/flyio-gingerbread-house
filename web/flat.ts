// The kitchen for a browser without 3D: the house as a painting. Same door as the real one.
import type { Piece } from '../rules/types.ts'
import type { CreateScene } from '../scene/types.ts'
import { paintHouse } from './paint.ts'

export const createScene: CreateScene = (canvas) => {
  const pieces = new Map<string, Piece>()
  const paint = () => paintHouse(canvas, [...pieces.values()])
  return {
    load(state) {
      pieces.clear()
      for (const p of state.pieces) pieces.set(p.id, p)
      paint()
    },
    play(answer) {
      if (answer.status === 'refused') return
      for (const id of answer.gone) pieces.delete(id)
      for (const p of [...answer.moved, ...answer.pieces]) pieces.set(p.id, p)
      paint()
    },
    stop() {},
    show() {},
    onSide() {},
    resize: paint,
    dispose() {},
  }
}
