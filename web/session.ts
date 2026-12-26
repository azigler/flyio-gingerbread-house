// The talk between the page and the server about one house. No DOM here, so that node can test it.
//
// The rule for `rev`: a part that fits (mine + 1) is played. A part from before is skipped, because the house on the
// table has it. Any gap means that something happened elsewhere: the house is fetched and loaded whole.
import type { Answer, Order, Piece, Side, State } from '../rules/types.ts'
import type { HouseReply, SayLine, SetOut, Trouble, VillageHouse, VillageOne, VillagePage } from '../server/wire.ts'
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

export const KEYS = { guest: 'ginger.guest', house: 'ginger.house', before: 'ginger.before', news: 'ginger.news' }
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

export class Session {
  id: string | null
  rev = -1
  sees: Side = 'front'
  open = true
  readonly pieces = new Map<string, Piece>()
  private readonly guest: string
  private readonly tools: Tools
  private readonly now: () => number
  private queue: Promise<void> = Promise.resolve()
  private waiting = 0
  private last = -Infinity
  private making: Promise<void> | null = null
  private running: AbortController | null = null

  constructor(tools: Tools) {
    this.tools = tools
    this.now = tools.now ?? (() => Date.now())
    const { store } = tools
    this.id = store.getItem(KEYS.house)
    let guest = store.getItem(KEYS.guest)
    if (!guest) {
      guest = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
      store.setItem(KEYS.guest, guest)
    }
    this.guest = guest
  }

  get busy(): boolean {
    return this.waiting > 0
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
    const res = await this.tools.fetch(path, { ...init, headers })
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
    return (await (await this.ask(path, init)).json()) as T
  }

  // ---- the house

  private take(reply: HouseReply): void {
    this.id = reply.id
    this.rev = reply.rev
    this.pieces.clear()
    for (const piece of reply.state.pieces) this.pieces.set(piece.id, piece)
    this.sees = reply.state.sees
    this.tools.store.setItem(KEYS.house, reply.id)
    this.tools.kitchen.load(this.state())
    this.tools.leaf.count(this.pieces.size)
    this.setOpen(reply.open, reply.line)
  }

  private setOpen(open: boolean, line?: string): void {
    this.open = open
    this.tools.leaf.open(open, line)
  }

  private async fetchHouse(): Promise<void> {
    if (!this.id) return this.make()
    try {
      this.take(await this.json<HouseReply>(`/api/houses/${encodeURIComponent(this.id)}`))
    } catch (error) {
      if (!(error instanceof Sorry) || error.status !== 404) throw error
      // The bakery does not know this house any more. A new board is better than an error for ever.
      this.id = null
      this.tools.store.removeItem(KEYS.house)
      await this.make()
    }
  }

  private make(from?: string): Promise<void> {
    this.making ??= this.json<HouseReply>('/api/houses', { method: 'POST', body: JSON.stringify(from ? { from } : {}) })
      .then((reply) => this.take(reply))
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
    if (!this.id) this.make().catch(() => {})
    else if (!this.busy && this.now() - this.last > QUIET) {
      this.last = this.now()
      this.fetchHouse().catch(() => {})
    }
  }

  /** Another tab has changed this house. */
  async elsewhere(news: string | null): Promise<void> {
    const [id, rev] = (news ?? '').split(' ')
    if (id && id === this.id && Number(rev) !== this.rev && !this.busy) await this.fetchHouse().catch(() => {})
  }

  // ---- one turn

  /** A second wish waits until Santa has finished the first. */
  say(what: Blob | string): Promise<void> {
    const note = this.tools.leaf.note(typeof what === 'string' ? what : undefined)
    this.waiting++
    this.tools.leaf.working(true)
    const mine = this.queue.then(() => this.turn(what, note))
    this.queue = mine.finally(() => {
      note.end()
      this.waiting--
      if (!this.waiting) this.tools.leaf.working(false)
    })
    return this.queue
  }

  private async turn(what: Blob | string, note: Note): Promise<void> {
    const stopper = new AbortController()
    this.running = stopper
    const patience = this.tools.patience ?? 45_000
    let watch: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(watch)
      watch = setTimeout(() => stopper.abort('silence'), patience)
    }
    let ended = false
    let started = false
    try {
      if (!this.id || this.making) await this.make()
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
      for await (const line of lines(res.body)) {
        alive()
        started = true
        this.last = this.now()
        await this.line(line, note)
        if (line.t === 'done') {
          ended = true
          break
        }
      }
    } catch (error) {
      if (stopper.signal.aborted && stopper.signal.reason === 'another house') return
      if (error instanceof Sorry) {
        note.adds(error.body.line)
        if (typeof what === 'string') this.tools.leaf.giveBack(what)
        // "closed" is also the answer of a server that restarts. The house itself says if the flour is gone.
        if (error.status === 404 || error.body.error === 'closed') await this.fetchHouse().catch(() => {})
        return
      }
    } finally {
      clearTimeout(watch)
      if (this.running === stopper) this.running = null
    }
    if (!ended) {
      // The stream broke. What the server has kept is the truth, and it goes on the table whole.
      await this.fetchHouse().catch(() => {})
      note.adds(SANTA.broke)
      if (!started && typeof what === 'string') this.tools.leaf.giveBack(what)
    }
    if (this.id) this.tools.store.setItem(KEYS.news, `${this.id} ${this.rev}`)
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
        return this.part(line.rev, line.order, line.answer)
      case 'done':
        if (line.rev !== this.rev) await this.fetchHouse()
        if (line.line) note.adds(line.line)
        this.setOpen(line.open)
        this.tools.leaf.count(this.pieces.size)
    }
  }

  private async part(rev: number, order: Order, answer: Answer): Promise<void> {
    const { kitchen, leaf } = this.tools
    if (answer.status === 'refused' || answer.op === 'show') {
      // A show may count as a change: the server keeps the side that the person sees.
      if (answer.status === 'placed' && rev === this.rev + 1) this.rev = rev
      if (rev > this.rev) await this.fetchHouse()
      if (answer.status === 'refused') kitchen.play(answer)
      else if (order.op === 'show') kitchen.show({ id: order.id })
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
    if (!this.busy || !this.id) return
    this.tools.kitchen.stop()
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
    await this.ask(`/api/village/${encodeURIComponent(id)}/report`, { method: 'POST' })
  }

  setOut(name: string, by: string): Promise<VillageHouse> {
    if (!this.id) return Promise.reject(new Error('no house'))
    const body: SetOut = { house: this.id, name, by }
    return this.json('/api/village', { method: 'POST', body: JSON.stringify(body) })
  }

  /** A copy of a village house, or an empty board, comes to the table. The old house waits in the cupboard. */
  async swap(from?: string): Promise<void> {
    this.running?.abort('another house')
    await this.queue
    const before = this.pieces.size ? this.id : null
    await this.making?.catch(() => {})
    await this.make(from)
    if (before) this.tools.store.setItem(KEYS.before, before)
  }

  get before(): string | null {
    const id = this.tools.store.getItem(KEYS.before)
    return id && id !== this.id ? id : null
  }

  /** The house from the cupboard and the one on the table change places. */
  async back(): Promise<void> {
    const id = this.before
    if (!id) return
    this.running?.abort('another house')
    await this.queue
    const now = this.pieces.size ? this.id : null
    this.id = id
    await this.fetchHouse()
    if (now) this.tools.store.setItem(KEYS.before, now)
    else this.tools.store.removeItem(KEYS.before)
  }
}
