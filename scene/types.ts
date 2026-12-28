import type { Side } from '../rules/types.ts'
import type { Op, Shape, State2, Stuff } from '../sculpt/types.ts'

export interface Landing {
  of: Stuff
  shape: Shape
  weight: number
  pan: number
  copies: number
}

export interface Scene {
  load(state: State2): void
  play(op: Op, state: State2): void
  stop(): void
  show(where: Side | { id: string }): void
  onSide(tell: (side: Side) => void): void
  onLand(tell: (hit: Landing) => void): void
  settled(): Promise<void>
  /** Front and rear three-quarter views, 896 by 448, JPEG without a data URL prefix. */
  picture(): Promise<string>
  resize(): void
  dispose(): void
}

export type CreateScene = (canvas: HTMLCanvasElement) => Scene
