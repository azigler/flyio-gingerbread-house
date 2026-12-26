// Hold the button, talk, let go. No DOM here: main.ts brings the pointer and the keys, ear.ts the microphone.

export interface Ear {
  /** Asks the browser for the microphone. Throws when there is none or the person says no. */
  open(): Promise<void>
  /** Is there a track that hears right now? A phone call ends it. */
  live(): boolean
  start(): void
  /** The sound since start. */
  stop(): Promise<Blob>
  /** Called when the track goes mute or ends in the middle of a hold. */
  onLost(tell: () => void): void
}

export type HoldState = 'rest' | 'asking' | 'hearing' | 'closing'
/** ready: the browser said yes, now hold and talk. refused: no microphone. short: a tap, no hold. */
export type Hint = 'ready' | 'refused' | 'short'

export interface HoldTools {
  ear: Ear
  touch(): void
  send(sound: Blob): void
  state(state: HoldState): void
  hint(hint: Hint): void
  now?: () => number
  after?: (ms: number, run: () => void) => () => void
}

/** Faster than a person can answer a question: then there was no question, and the hold may record. */
export const NO_QUESTION = 450
/** Shorter than this is a tap. */
export const TAP = 400
/** The server takes 30 seconds of sound at most. */
export const LONGEST = 29_500

export class Hold {
  state: HoldState = 'rest'
  private held = false
  private began = 0
  private lateNo = false
  private endTimer: (() => void) | null = null
  private readonly tools: HoldTools
  private readonly now: () => number
  private readonly after: (ms: number, run: () => void) => () => void

  constructor(tools: HoldTools) {
    this.tools = tools
    this.now = tools.now ?? (() => performance.now())
    this.after =
      tools.after ??
      ((ms, run) => {
        const timer = setTimeout(run, ms)
        return () => clearTimeout(timer)
      })
    tools.ear.onLost(() => this.release())
  }

  private go(state: HoldState): void {
    this.state = state
    this.tools.state(state)
  }

  async press(): Promise<void> {
    if (this.state !== 'rest') return
    this.held = true
    this.lateNo = false
    this.tools.touch()
    if (this.tools.ear.live()) return this.begin()
    this.go('asking')
    const asked = this.now()
    try {
      await this.tools.ear.open()
    } catch (error) {
      this.go('rest')
      if (error instanceof DOMException && error.name === 'AbortError' && !this.held) return
      // The typing line can only take the focus on a phone when the finger goes up.
      if (this.held) this.lateNo = true
      else this.tools.hint('refused')
      return
    }
    if (this.held && this.now() - asked < NO_QUESTION) return this.begin()
    // The question of the browser took the finger off the button. This hold has only asked.
    this.held = false
    this.go('rest')
    this.tools.hint('ready')
  }

  private begin(): void {
    try {
      this.tools.ear.start()
    } catch {
      this.held = false
      this.go('rest')
      this.tools.hint('refused')
      return
    }
    this.began = this.now()
    this.go('hearing')
    this.endTimer = this.after(LONGEST, () => this.release())
  }

  /** The finger goes up, or something else ends the hold. What was said goes out. */
  release(): void {
    this.held = false
    if (this.lateNo) {
      this.lateNo = false
      this.tools.hint('refused')
    }
    if (this.state === 'hearing') void this.finish(true)
  }

  /** Escape: nothing goes out. */
  drop(): void {
    this.held = false
    if (this.state === 'hearing') void this.finish(false)
  }

  private async finish(send: boolean): Promise<void> {
    this.endTimer?.()
    this.endTimer = null
    const long = this.now() - this.began >= TAP
    this.go('closing')
    let sound: Blob | null = null
    try {
      sound = await this.tools.ear.stop()
    } catch {
      sound = null
    }
    this.go('rest')
    if (!send) return
    if (!long) this.tools.hint('short')
    else if (sound?.size) this.tools.send(sound)
    else this.tools.hint('ready')
  }
}
