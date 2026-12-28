// The table on the right. The kitchen loads after the leaf, so what happens before that is kept for it.
import type { Side } from '../rules/types.ts'
import type { Op, State2 } from '../sculpt/types.ts'
import type { Landing, Scene } from '../scene/types.ts'
import { make } from './dom.ts'
import { store } from './store.ts'
import type { Kitchen } from './session.ts'

export class LateKitchen implements Kitchen {
  private scene: Scene | null = null
  private canvas: HTMLCanvasElement
  private state: () => State2
  private side: (side: Side) => void
  private land: (hit: Landing) => void

  constructor(canvas: HTMLCanvasElement, state: () => State2, side: (side: Side) => void, land: (hit: Landing) => void) {
    this.canvas = canvas
    this.state = state
    this.side = side
    this.land = land
  }

  async light(): Promise<void> {
    let hint: HTMLElement | undefined
    try {
      if (!window.WebGL2RenderingContext) throw new Error('WebGL 2 is unavailable')
      // ?kitchen=plain keeps the lighter lighting on a phone.
      const plain = new URLSearchParams(location.search).get('kitchen') === 'plain'
      const { createScene } = plain ? await import('../scene/standin.ts') : await import('../scene/index.ts')
      this.scene = createScene(this.canvas)
      if (!store.getItem('ginger.turned')) {
        hint = make('p', { id: 'turn-hint' }, 'You can turn the board yourself, too.')
        this.canvas.after(hint)
      }
    } catch (error) {
      console.warn('No 3D here, so the house is painted.', error)
      this.canvas = this.fresh()
      this.scene = (await import('./flat.ts')).createScene(this.canvas)
    }
    this.watch()
    this.scene.onLand(this.land)
    this.scene.onSide(side => {
      this.side(side)
      if (hint) {
        hint.remove()
        hint = undefined
        store.setItem('ginger.turned', '1')
      }
    })
    this.scene.load(this.state())
    document.documentElement.dataset.kitchen = 'lit'
    new ResizeObserver(() => this.scene?.resize()).observe(this.canvas)
  }

  /** A canvas that has failed once gives no other context. */
  private fresh(): HTMLCanvasElement {
    const next = this.canvas.cloneNode() as HTMLCanvasElement
    this.canvas.replaceWith(next)
    return next
  }

  private watch(): void {
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.scene?.load(this.state())
      this.scene?.resize()
    })
  }

  load(state: State2): void {
    this.scene?.load(state)
  }
  play(op: Op, state: State2): void {
    this.scene?.play(op, state)
  }
  async settled(): Promise<void> {
    await this.scene?.settled()
  }
  async picture(): Promise<string> {
    return this.scene?.picture() ?? ''
  }
  stop(): void {
    this.scene?.stop()
  }
  show(where: Side | { id: string }): void {
    this.scene?.show(where)
  }
}
