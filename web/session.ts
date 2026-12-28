// The talk between the page and the server about one house. No DOM here, so that node can test it.
//
// The rule for `rev`: a part that fits (mine + 1) is played. A part from before is skipped, because the house on the
// table has it. Any gap means that something happened elsewhere: the house is fetched and loaded whole.
import type { Side } from '../rules/types.ts'
import { apply, count, empty } from '../sculpt/index.ts'
import type { Op, State2 } from '../sculpt/types.ts'
import type { HouseReply, SayLine, SetOut, SetOutReply, Trouble, VillageOne, VillagePage } from '../server/wire.ts'
import { GUEST_HEADER } from '../server/wire.ts'
import { SANTA } from './lines.ts'

export interface Kitchen {
  load(state: State2): void
  play(op: Op, state: State2): void
  settled(): Promise<void>
  picture(): Promise<string>
  stop(): void
}

/** One exchange on the leaf: what the person said, and what Santa says to it. */
export interface Note {
  heard(words: string): void
  says(bit: string, paragraph?: boolean): void
  /** A whole sentence of Santa outside of the stream: a closing line or some trouble. */
  adds(line: string): void
  slept(seconds: number): void
  end(): void
}

export interface Leaf {
  /** words is missing when it was sound: they come with `heard`. */
  note(words?: string): Note
  working(on: boolean): void
  landing(part: string): void
  count(pieces: number): void
  open(on: boolean, line?: string): void
  /** Typed words that never arrived go back into the line. */
  giveBack(words: string): void
}

export interface Store {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface Tools {
  fetch: (path: string, init?: RequestInit) => Promise<Response>
  store: Store
  kitchen: Kitchen
  leaf: Leaf
  hidden?: () => boolean
  now?: () => number
  /** Silence of the server that counts as a break, in milliseconds. */
  patience?: number
}

export const KEYS = { guest: 'ginger.guest', house: 'ginger.house', before: 'ginger.before', copy: 'ginger.copy', news: 'ginger.news' }
const QUIET = 4 * 60_000

/** The server has answered with a sentence of Santa in place of a house. */
export class Sorry extends Error {
  status: number
  body: Trouble
  constructor(status: number, body: Trouble) {
    super(body.line)
    this.status = status
    this.body = body
  }
}

/** Every line of a streamed body, also when a line comes in two halves. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<SayLine> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const whole = rest.split('\n')
      rest = done ? '' : (whole.pop() ?? '')
      for (const line of whole) if (line.trim()) yield JSON.parse(line) as SayLine
      if (done) return
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

interface Turn {
  stopper: AbortController
  look: AbortController
  sent: boolean
  changed?: boolean
  looking?: boolean
  posted?: boolean
  turned?: boolean
}

export class Session {
  id: string | null
  rev = -1
  private view: Side = 'front'
  open = true
  private saved = empty()
  pieces = 0
  private readonly guest: string
  private readonly tools: Tools
  private readonly now: () => number
  private queue: Promise<void> = Promise.resolve()
  private readonly turns: Turn[] = []
  private last = -Infinity
  private making: Promise<void> | null = null
  private board = 0
  private read = 0
  private moving = 0
  private copy: string | null

  constructor(tools: Tools) {
    this.tools = tools
    this.now = tools.now ?? (() => Date.now())
    const { store } = tools
    this.id = store.getItem(KEYS.house)
    this.copy = store.getItem(KEYS.copy)
    // Older pages kept just the name of the current house.
    const legacy = store.getItem('ginger.name')
    if (legacy !== null) {
      if (this.id && !this.name) this.name = legacy
      store.removeItem('ginger.name')
    }
    let guest = store.getItem(KEYS.guest)
    if (!guest) {
      guest = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
      store.setItem(KEYS.guest, guest)
    }
    this.guest = guest
  }

  get name(): string {
    return this.id ? this.tools.store.getItem(`ginger.name.${this.id}`) ?? '' : ''
  }

  set name(value: string) {
    if (this.id) this.tools.store.setItem(`ginger.name.${this.id}`, value)
  }

  get sees(): Side {
    return this.view
  }

  // The kitchen reports hand turns here, even if the visitor turns all the way back.
  set sees(side: Side) {
    this.view = side
    const current = this.turns[0]
    if (current) current.turned = true
  }

  get busy(): boolean {
    return this.turns.length > 0
  }

  /** What stands on the table, for a kitchen that starts late or has lost its memory. */
  state(): State2 {
    return { ...this.saved, sees: this.sees }
  }

  // ---- the server

  private async ask(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set(GUEST_HEADER, this.guest)
    if (typeof init.body === 'string') headers.set('content-type', 'application/json')
    // One more connection attempt for a wake or creation, only before the first response.
    // Never replay a wish, an HTTP error or a broken response body.
    const send = () => this.tools.fetch(path, { ...init, headers })
    let res: Response
    try {
      res = await send()
    } catch (error) {
      if (init.signal?.aborted || (init.method && path !== '/api/houses')) throw error
      res = await send()
    }
    this.last = this.now()
    if (res.ok) return res
    let body: Trouble = { error: 'bad_request', line: SANTA.broke }
    try {
      const said = (await res.json()) as Trouble
      if (typeof said?.line === 'string') body = said
    } catch {
      // A proxy may answer with a page of its own. Santa has a sentence for that.
    }
    throw new Sorry(res.status, body)
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), 15_000)
    try {
      const response = await this.ask(path, { ...init, signal: deadline.signal })
      return await response.json() as T
    } finally {
      clearTimeout(timer)
    }
  }

  // ---- the house

  private take(reply: HouseReply): void {
    this.id = reply.id
    this.rev = reply.rev
    this.saved = reply.state
    this.pieces = count(this.saved.board)
    if (!this.turns[0]?.turned) this.view = reply.state.sees
    this.tools.store.setItem(KEYS.house, reply.id)
    this.tools.kitchen.load(this.state())
    this.tools.leaf.count(this.pieces)
    this.setOpen(reply.open, reply.line)
  }

  private setOpen(open: boolean, line?: string): void {
    this.open = open
    this.tools.leaf.open(open, line)
  }

  private async load(id: string): Promise<HouseReply> {
    const reply = await this.json<HouseReply>(`/api/houses/${encodeURIComponent(id)}`)
    if (reply.id !== id) throw new Error('wrong house')
    return reply
  }

  private async fetchHouse(): Promise<void> {
    const { id, rev, board } = this
    if (!id || this.making) return this.make()
    const read = ++this.read
    try {
      const reply = await this.load(id)
      if (this.board === board && this.id === id && reply.rev >= this.rev) this.take(reply)
    } catch (error) {
      if (!(error instanceof Sorry) || error.body?.error !== 'not_found') throw error // a proxy can say 404 too
      // A missing house has no revision to compare. Only the latest read may replace an unchanged board.
      if (this.board !== board || this.id !== id || this.rev !== rev || this.read !== read) return
      await this.make()
    }
  }

  private create(from?: string): Promise<HouseReply> {
    return this.json('/api/houses', { method: 'POST', body: JSON.stringify(from ? { from } : {}) })
  }

  private make(): Promise<void> {
    this.making ??= this.create()
      .then((reply) => {
        // The visitor may already have turned the empty board before speaking.
        if (!this.id) reply.state.sees = this.sees
        this.changeBoard(reply, false, false)
      })
      .finally(() => {
        this.making = null
      })
    return this.making
  }

  /** When the page opens. A first visit asks for nothing: the house is made when the person begins to talk. */
  async start(): Promise<void> {
    if (this.id) await this.fetchHouse()
  }

  /** The person touches the button: the bakery wakes while they are still talking. */
  wake(): void {
    if (this.moving) return
    if (!this.id) this.make().catch(() => {})
    else if (!this.busy && this.now() - this.last > QUIET) {
      this.last = this.now()
      this.fetchHouse().catch(() => {})
    }
  }

  /** Another tab has changed this house. */
  async elsewhere(news: string | null): Promise<void> {
    const [id, rev] = (news ?? '').split(' ')
    if (id && id === this.id && Number(rev) > this.rev && !this.busy && !this.moving) await this.fetchHouse().catch(() => {})
  }

  // ---- one turn

  /** A second wish waits until Santa has finished the first. */
  say(what: Blob | string): Promise<void> {
    this.skipLook()
    const note = this.tools.leaf.note(typeof what === 'string' ? what : undefined)
    const turn: Turn = { look: new AbortController(), stopper: new AbortController(), sent: false }
    this.turns.push(turn)
    this.tools.leaf.working(true)
    const mine = this.queue.then(() => this.turn(what, note, turn))
    this.queue = mine.finally(() => {
      note.end()
      this.turns.shift()
      if (!this.busy) this.tools.leaf.working(false)
    })
    return this.queue
  }

  private watch(controller: AbortController) {
    const patience = this.tools.patience ?? 45_000
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => clearTimeout(timer)
    function reset() {
      stop()
      timer = setTimeout(() => controller.abort('silence'), patience)
    }
    return { reset, stop }
  }

  private async turn(what: Blob | string, note: Note, turn: Turn): Promise<void> {
    const { stopper } = turn
    if (stopper.signal.aborted) return
    this.read++ // An earlier wake cannot declare this turn’s house missing.
    const watch = this.watch(stopper)
    let ended = false
    let started = false
    try {
      if (!this.id || this.making) {
        // Creation can also belong to a wake or the next wish. Cancel only this wait.
        const stopped = new Promise<void>((resolve) => stopper.signal.addEventListener('abort', () => resolve(), { once: true }))
        await Promise.race([this.make(), stopped])
        if (stopper.signal.aborted) return
      }
      turn.sent = true
      watch.reset()
      const typed = typeof what === 'string'
      const res = await this.ask(`/api/houses/${encodeURIComponent(this.id ?? '')}/say`, {
        method: 'POST',
        signal: stopper.signal,
        ...(typed
          ? { body: JSON.stringify({ text: what, sees: this.sees }) }
          : { body: what, headers: { 'content-type': what.type || 'audio/webm', 'x-sees': this.sees } }),
      })
      if (!res.body) throw new Error('no body')
      for await (const line of lines(res.body)) {
        watch.reset()
        if (line.t === 'heard' || line.t === 'part') started = true
        this.last = this.now()
        await this.line(line, note, turn)
        if (line.t === 'done') {
          ended = true
          watch.stop()
          if (line.look && line.rev === this.rev) await this.look(turn, note)
          break
        }
      }
    } catch (error) {
      if (stopper.signal.aborted && stopper.signal.reason !== 'silence') return
      if (!turn.sent) {
        note.adds(error instanceof Sorry ? error.body.line : SANTA.broke)
        if (typeof what === 'string') this.tools.leaf.giveBack(what)
        return
      }
      if (error instanceof Sorry) {
        note.adds(error.body.line)
        if (typeof what === 'string') this.tools.leaf.giveBack(what)
        // "closed" is also the answer of a server that restarts. The house itself says if the flour is gone.
        if (error.status === 404 || error.body.error === 'closed') await this.fetchHouse().catch(() => {})
        return
      }
    } finally {
      watch.stop()
    }
    if (!ended) {
      // The stream broke. What the server has kept is the truth, and it goes on the table whole.
      await this.fetchHouse().catch(() => {})
      note.adds(SANTA.broke)
      if (!started && typeof what === 'string') this.tools.leaf.giveBack(what)
    }
    if (this.id) this.tools.store.setItem(KEYS.news, `${this.id} ${this.rev}`)
  }

  /** A new wish never waits for a photograph, even if the scene has stopped drawing. */
  skipLook(): void {
    this.turns.at(-1)?.look.abort()
  }

  private async look(turn: Turn, note: Note): Promise<void> {
    const { kitchen, hidden } = this.tools
    const { signal } = turn.look
    if (signal.aborted || hidden?.() || !this.id) return
    turn.looking = true
    const rev = this.rev
    const stopped = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    const watch = this.watch(turn.look)
    try {
      await Promise.race([kitchen.settled(), stopped])
      if (signal.aborted || hidden?.()) return
      const picture = await Promise.race([kitchen.picture(), stopped])
      if (!picture || picture.length > 400_000 || signal.aborted || hidden?.() || rev !== this.rev) return
      turn.posted = true
      watch.reset()
      const reply = await this.ask(`/api/houses/${encodeURIComponent(this.id)}/look`, {
        method: 'POST', signal, body: JSON.stringify({ rev, picture }),
      })
      if (!reply.body) throw new Error('no body')
      let paragraph = true
      for await (const line of lines(reply.body)) {
        if (signal.aborted) return
        watch.reset()
        await this.line(line, note, turn, paragraph)
        if (line.t === 'say' && line.text) paragraph = false
        if (line.t === 'done') return
      }
      await this.fetchHouse()
    } catch (error) {
      // A picture is optional. Only an interrupted repair could have changed the board.
      if (turn.posted && !signal.aborted && !(error instanceof Sorry)) await this.fetchHouse().catch(() => {})
    } finally {
      watch.stop()
      if (signal.reason === 'silence') await this.fetchHouse().catch(() => {})
    }
  }

  private async line(line: SayLine, note: Note, turn: Turn, paragraph = false): Promise<void> {
    switch (line.t) {
      case 'heard':
        if (line.slept) note.slept(line.slept)
        note.heard(line.text)
        if (line.rev !== this.rev) await this.fetchHouse()
        return
      case 'say':
        if (line.text) note.says(line.text, paragraph)
        if (line.rev > this.rev) await this.fetchHouse()
        return
      case 'part':
        await this.part(line.rev, line.op, !turn.changed && !turn.looking)
        if (line.op.op !== 'show') turn.changed = line.op.op !== 'undo'
        return
      case 'done':
        if (line.rev !== this.rev || line.pieces !== this.pieces) await this.fetchHouse()
        if (line.line) note.adds(line.line)
        this.setOpen(line.open)
        this.tools.leaf.count(this.pieces)
    }
  }

  private async part(rev: number, op: Op, newWish: boolean): Promise<void> {
    // A show keeps the current revision. Every edit advances it once.
    const next = this.rev + Number(op.op !== 'show')
    if (rev < next) return
    if (rev > next) return this.fetchHouse()
    const { state, answer } = apply(this.state(), op, newWish)
    if (!answer.ok) return this.fetchHouse()
    this.rev = rev
    this.saved = state
    this.pieces = answer.pieces
    const { kitchen, leaf } = this.tools
    kitchen.play(op, state)
    if (op.op === 'add' || op.op === 'change') leaf.landing('of' in op.body ? op.body.of : 'next bit')
    leaf.count(this.pieces)
  }

  /** "That's plenty": the server ends the turn, and what it has kept lands at once. */
  async stop(): Promise<void> {
    const turn = this.turns[0]
    if (!turn) return
    turn.look.abort()
    this.tools.kitchen.stop()
    if (turn.looking && !turn.posted) return
    if (!turn.sent || !this.id) return turn.stopper.abort('stopped')
    await this.ask(`/api/houses/${encodeURIComponent(this.id)}/stop`, { method: 'POST' }).catch(() => {})
    this.tools.kitchen.stop()
  }

  // ---- the village

  village(after?: string): Promise<VillagePage> {
    return this.json(`/api/village${after ? `?after=${encodeURIComponent(after)}` : ''}`)
  }

  neighbour(id: string): Promise<VillageOne> {
    return this.json(`/api/village/${encodeURIComponent(id)}`)
  }

  setOut(name: string, by: string): Promise<SetOutReply> {
    if (!this.id) return Promise.reject(new Error('no house'))
    const body: SetOut = { house: this.id, name, by }
    return this.json('/api/village', { method: 'POST', body: JSON.stringify(body) })
  }

  // House ids have no spaces. This also reads the single id saved by older pages.
  private cupboard(): string[] {
    return (this.tools.store.getItem(KEYS.before) ?? '').split(' ').filter((id) => id && id !== this.id)
  }

  get before(): string | null {
    return this.cupboard()[0] ?? null
  }

  private changeBoard(reply: HouseReply, copy: boolean, save = true): void {
    const { store } = this.tools
    const kept = this.cupboard().filter((id) => id !== reply.id)
    // An untouched village copy belongs to the village. After a revision it is the visitor's remix.
    // Before the first good answer nobody knows what stands on the board: keep that house too.
    if (save && this.id && (this.pieces || this.rev < 0) && this.copy !== `${this.id} ${this.rev}`) kept.unshift(this.id)
    else if (this.id) store.removeItem(`ginger.name.${this.id}`)
    for (const id of kept.splice(5)) store.removeItem(`ginger.name.${id}`)
    if (kept.length) store.setItem(KEYS.before, kept.join(' '))
    else store.removeItem(KEYS.before)
    this.copy = copy ? `${reply.id} ${reply.rev}` : null
    if (this.copy) store.setItem(KEYS.copy, this.copy)
    else store.removeItem(KEYS.copy)
    this.board++
    this.take(reply)
  }

  /** Serialize board changes with wishes. Leave the board and cupboard alone until the new house arrives. */
  private move(load: () => Promise<HouseReply>, copy: boolean): Promise<void> {
    this.turns[0]?.look.abort()
    this.turns[0]?.stopper.abort('another house')
    this.moving++
    const moved = this.queue.then(async () => {
      await this.making?.catch(() => {})
      this.read++
      this.changeBoard(await load(), copy)
    }).finally(() => { this.moving-- })
    this.queue = moved.catch(() => {})
    return moved
  }

  swap(from?: string): Promise<void> {
    return this.move(() => this.create(from), !!from)
  }

  async back(): Promise<void> {
    const id = this.before
    if (id) await this.move(() => this.load(id), false)
  }
}
