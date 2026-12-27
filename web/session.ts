// The talk between the page and the server about one house. No DOM here, so that node can test it.
//
// The rule for `rev`: a part that fits (mine + 1) is played. A part from before is skipped, because the house on the
// table has it. Any gap means that something happened elsewhere: the house is fetched and loaded whole.
import type { Answer, Piece, Side, State } from '../rules/types.ts'
import type { HouseReply, SayLine, SetOut, SetOutReply, Trouble, VillageOne, VillagePage } from '../server/wire.ts'
import { GUEST_HEADER } from '../server/wire.ts'
import { SANTA } from './lines.ts'

export interface Kitchen {
  load(state: State): void
  play(answer: Answer): void
  stop(): void
  show(where: Side | { id: string }): void
}

/** One exchange on the leaf: what the person said, and what Santa says to it. */
export interface Note {
  heard(words: string): void
  says(bit: string): void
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
  sent: boolean
  turned?: boolean
}

export class Session {
  id: string | null
  rev = -1
  private view: Side = 'front'
  open = true
  readonly pieces = new Map<string, Piece>()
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
  state(): State {
    return { v: 1, wishes: [], pieces: [...this.pieces.values()], sees: this.sees }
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
    this.pieces.clear()
    for (const piece of reply.state.pieces) this.pieces.set(piece.id, piece)
    if (!this.turns[0]?.turned) this.view = reply.state.sees
    this.tools.store.setItem(KEYS.house, reply.id)
    this.tools.kitchen.load(this.state())
    this.tools.leaf.count(this.pieces.size)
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
    const note = this.tools.leaf.note(typeof what === 'string' ? what : undefined)
    const turn = { stopper: new AbortController(), sent: false }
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

  private async turn(what: Blob | string, note: Note, turn: Turn): Promise<void> {
    const { stopper } = turn
    if (stopper.signal.aborted) return
    this.read++ // An earlier wake cannot declare this turn’s house missing.
    const patience = this.tools.patience ?? 45_000
    let watch: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(watch)
      watch = setTimeout(() => stopper.abort('silence'), patience)
    }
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
      alive()
      const typed = typeof what === 'string'
      const res = await this.ask(`/api/houses/${encodeURIComponent(this.id ?? '')}/say`, {
        method: 'POST',
        signal: stopper.signal,
        ...(typed
          ? { body: JSON.stringify({ text: what, sees: this.sees }) }
          : { body: what, headers: { 'content-type': what.type || 'audio/webm', 'x-sees': this.sees } }),
      })
      if (!res.body) throw new Error('no body')
      const before = new Map(this.pieces)
      let show: string | undefined
      for await (const line of lines(res.body)) {
        alive()
        started = true
        this.last = this.now()
        await this.line(line, note)
        if (line.t === 'part' && line.order.op === 'show' && line.answer.status === 'placed') show = line.order.id
        if (line.t === 'done') {
          this.finishView(before, show)
          ended = true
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
      clearTimeout(watch)
    }
    if (!ended) {
      // The stream broke. What the server has kept is the truth, and it goes on the table whole.
      await this.fetchHouse().catch(() => {})
      note.adds(SANTA.broke)
      if (!started && typeof what === 'string') this.tools.leaf.giveBack(what)
    }
    if (this.id) this.tools.store.setItem(KEYS.news, `${this.id} ${this.rev}`)
  }

  // Count each changed piece once, even across repairs and reloads.
  private finishView(before: Map<string, Piece>, show?: string): void {
    const target = show && this.pieces.get(show)
    if (target) {
      this.view = target.side
      this.tools.kitchen.show({ id: target.id })
      return
    }
    if (this.turns[0]?.turned) return
    const counts: Record<Side, number> = { front: 0, left: 0, right: 0, back: 0 }
    for (const [id, piece] of this.pieces) {
      const prior = before.get(id)
      if (prior !== piece && JSON.stringify(prior) !== JSON.stringify(piece)) counts[piece.side]++
      before.delete(id)
    }
    for (const removed of before.values()) counts[removed.side]++
    // Keep the visitor's view in a tie, and face front on an empty board.
    let best = this.sees
    for (const side of Object.keys(counts) as Side[]) if (counts[side] > counts[best]) best = side
    if (!counts[best]) return
    this.view = this.pieces.size ? best : 'front'
    this.tools.kitchen.show(this.sees)
  }

  private async line(line: SayLine, note: Note): Promise<void> {
    switch (line.t) {
      case 'heard':
        if (line.slept) note.slept(line.slept)
        note.heard(line.text)
        if (line.rev !== this.rev) await this.fetchHouse()
        return
      case 'say':
        note.says(line.text)
        if (line.rev > this.rev) await this.fetchHouse()
        return
      case 'part':
        return this.part(line.rev, line.answer)
      case 'done':
        if (line.rev !== this.rev) await this.fetchHouse()
        if (line.line) note.adds(line.line)
        this.setOpen(line.open)
        this.tools.leaf.count(this.pieces.size)
    }
  }

  private async part(rev: number, answer: Answer): Promise<void> {
    const { kitchen, leaf } = this.tools
    if (answer.status === 'refused' || answer.op === 'show') {
      // A show may count as a change: the server keeps the side that the person sees.
      if (answer.status === 'placed' && rev === this.rev + 1) this.rev = rev
      if (rev > this.rev) await this.fetchHouse()
      if (answer.status === 'refused') kitchen.play(answer)
      return
    }
    if (rev <= this.rev) return
    if (rev > this.rev + 1) return this.fetchHouse()
    this.rev = rev
    for (const id of answer.gone) this.pieces.delete(id)
    for (const piece of [...answer.moved, ...answer.pieces]) this.pieces.set(piece.id, piece)
    kitchen.play(answer)
    const part = answer.pieces[0]?.part
    if (part) leaf.landing(part)
    leaf.count(this.pieces.size)
  }

  /** "That's plenty": the server ends the turn, and what it has kept lands at once. */
  async stop(): Promise<void> {
    const turn = this.turns[0]
    if (!turn) return
    this.tools.kitchen.stop()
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

  async report(id: string): Promise<void> {
    const reply = await this.json<{ ok: boolean }>(`/api/village/${encodeURIComponent(id)}/report`, { method: 'POST' })
    if (reply.ok !== true) throw new Error('report failed')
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
    if (save && this.id && (this.pieces.size || this.rev < 0) && this.copy !== `${this.id} ${this.rev}`) kept.unshift(this.id)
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
