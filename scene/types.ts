// What the page asks of the kitchen. The kitchen decides nothing: it draws the answers of the rules.
import type { Answer, Side, State } from '../rules/types.ts'

export interface Scene {
  /** Draw a whole house at once. Nothing falls. Also after the graphics card has lost its memory. */
  load(state: State): void
  /** Show one answer: pieces fall, moved pieces slide, gone pieces leave. Calls wait their turn. */
  play(answer: Answer): void
  /** What has been given to play and has not landed yet lands now. */
  stop(): void
  /** Turn the board to a side, or to the part with this id. */
  show(where: Side | { id: string }): void
  /** Called when the person has turned the board to another side. */
  onSide(tell: (side: Side) => void): void
  /** The size of the canvas has changed. */
  resize(): void
  dispose(): void
}

/** scene/index.ts exports createScene with this type. */
export type CreateScene = (canvas: HTMLCanvasElement) => Scene
