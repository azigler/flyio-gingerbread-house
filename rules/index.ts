import {
  CORRECTIONS, correctPlacement, eaveHeight, flatLightPath, insetRoofRow, joinedWalls, matchEave, nearest, place, placementNote, project, realizedOrder,
  relatedRoofs, ridgeRowOffset, roundBody, roundRow, rowLength, rowPath, rowPoint, RULES, seatStepRow,
} from './geometry.ts'
import type { Placement } from './geometry.ts'
import { getPart } from './parts.ts'
import { buildStrip, stripSize } from './strip.ts'
import type {
  Along, Answer, Face, Fields, House, Order, Piece, Refusal, Side, State,
  StopAnswer, Vec2, Why,
} from './types.ts'

export { PARTS, getPart } from './parts.ts'
export { RULES } from './geometry.ts'
export type * from './types.ts'

const capacity = 250
const idPattern = /^[a-z0-9.-]{1,40}$/
const sides: readonly Side[] = ['front', 'back', 'left', 'right']
const faces: readonly Face[] = ['top', ...sides]
const operationNames = ['add', 'change', 'row', 'remove', 'show', 'undo', 'clear'] as const

const lines: Record<Why, string> = {
  off_board: 'The board ends there. Shall we try a little closer to the middle?',
  through: 'That would bump into a piece. Shall we give it a little more room?',
  floating: 'That piece needs somewhere to rest. Shall we try a steadier spot?',
  too_big: 'That size is a tight fit. Shall we try a different size?',
  no_such_part: 'I could not find that in the pantry. Shall we pick another piece?',
  wrong_roof: 'That roof needs a different base. Shall we try a different roof?',
  id_taken: 'There is already a piece by that name. Shall we give this one a new name?',
  no_parent: 'The piece it rests on is missing. Shall we put that in first?',
  no_such_id: 'I could not find that piece. Shall we look at another one?',
  not_yet: 'The writing icing is still in the pantry. Shall we make a pattern instead?',
  full: 'The board is full. Shall we swap one of the pieces already there?',
  bad_order: 'I could not make out that move. Shall we try another way?',
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function tuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && Array.from(value).every(finite)
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && idPattern.test(id)
}

function validSide(side: unknown): side is Side {
  return sides.some(candidate => candidate === side)
}

function validAlong(along: unknown): along is Along {
  return along === 'ridge' || along === 'eave' || along === 'edge'
    || along === 'lower edge' || along === 'gable edge' || along === 'upper edge'
    || along === 'arch' || along === 'top' || validSide(along)
    || (Array.isArray(along) && along.length === 2 && tuple(along[0], 2) && tuple(along[1], 2))
}

function refused(op: Refusal['op'], why: Why, id?: string, by?: string, retry?: Refusal['nearest']): Refusal {
  return {
    status: 'refused', op, ...(id === undefined ? {} : { id }), why,
    ...(by === undefined ? {} : { by }),
    ...(retry === undefined ? {} : { nearest: retry }),
    line: lines[why],
  }
}

function placed(op: Order['op'], id?: string, pieces: Piece[] = [], moved: Piece[] = [], gone: string[] = []): Answer {
  return { status: 'placed', op, ...(id === undefined ? {} : { id }), pieces, moved, gone }
}

function fields(raw: Record<string, unknown>): Fields | undefined {
  const { part, material, on, face, at, size, turn, text } = raw
  if (part !== undefined && (typeof part !== 'string' || part.length === 0)) return
  if (material !== undefined && typeof material !== 'string') return
  if (on !== undefined && !validId(on)) return
  if (face !== undefined && !faces.some(candidate => candidate === face)) return
  if (at !== undefined && !tuple(at, 2)) return
  if (turn !== undefined && !finite(turn)) return
  if (size !== undefined && !finite(size) && !tuple(size, 3)) return
  if (text !== undefined && typeof text !== 'string') return
  return {
    ...(part === undefined ? {} : { part }),
    ...(material === undefined ? {} : { material }),
    ...(on === undefined ? {} : { on }),
    ...(face === undefined ? {} : { face: face as Face }),
    ...(at === undefined ? {} : { at: [...at] as Vec2 }),
    ...(turn === undefined ? {} : { turn }),
    ...(size === undefined ? {} : { size: typeof size === 'number' ? size : [...size] as [number, number, number] }),
    ...(text === undefined ? {} : { text }),
  }
}

function parse(raw: unknown): Order | Refusal {
  if (!record(raw)) return refused('?', 'bad_order')
  const op = operationNames.find(candidate => candidate === raw.op)
  const id = validId(raw.id) ? raw.id : undefined
  const bad = () => refused(op ?? '?', 'bad_order', id)
  if (!op) return bad()
  if (raw.text !== undefined) {
    return typeof raw.text === 'string' && !/[\r\n\u2028\u2029]/u.test(raw.text) && Array.from(raw.text).length <= 24
      ? refused(op, 'not_yet', id)
      : bad()
  }
  if (op === 'undo') return { op }
  if (op === 'clear') return { op }
  if (id === undefined || id === 'board') return bad()
  if (op === 'show') return { op, id }
  if (op === 'remove') return { op, id }
  if (op === 'row') {
    const { part, on, along, count, gap } = raw
    const names = Array.isArray(part) ? Array.from(part) : [part]
    const shared = fields({ ...raw, part: undefined })
    if (!shared || !validId(on) || !validAlong(along)
      || names.length === 0 || names.length > capacity
      || !names.every(name => typeof name === 'string' && name.length > 0)
      || (count !== undefined && (!Number.isSafeInteger(count) || (count as number) < 1))
      || (gap !== undefined && (!finite(gap) || gap <= 0))
      || (count === undefined && gap === undefined)) return bad()
    return {
      op, id, on, along: structuredClone(along), part: Array.isArray(part) ? names as string[] : names[0] as string,
      ...(shared.material === undefined ? {} : { material: shared.material }),
      ...(shared.face === undefined ? {} : { face: shared.face }),
      ...(shared.size === undefined ? {} : { size: shared.size }),
      ...(shared.turn === undefined ? {} : { turn: shared.turn }),
      ...(count === undefined ? {} : { count: count as number }),
      ...(gap === undefined ? {} : { gap }),
    }
  }
  const entry = fields(raw)
  if (!entry) return bad()
  if (op === 'change') return { op, id, ...entry }
  if (entry.part === undefined || entry.on === undefined) return bad()
  return { ...entry, op, id, part: entry.part, on: entry.on }
}

interface Standing {
  piece: Piece
  order: Placement
  strip?: Placement
}

type Wish = State['wishes'][number]
interface Checkpoint {
  saved: Wish
  before: Map<string, Standing>
}

function changed(a: Piece, b: Piece): boolean {
  return a.part !== b.part || a.material !== b.material || a.on !== b.on
    || a.face !== b.face || a.side !== b.side || a.row !== b.row
    || a.pos.some((value, i) => value !== b.pos[i])
    || a.quat.some((value, i) => value !== b.quat[i])
    || a.size.some((value, i) => value !== b.size[i])
}

function bareOrder(order: Placement, piece: Piece): Placement {
  return { ...realizedOrder(piece, order), on: piece.on, face: piece.face }
}

class RulesHouse implements House {
  private standing = new Map<string, Standing>()
  private pieces = new Map<string, Piece>()
  private history: Checkpoint[] = []
  private sees: Side = 'front'
  private seesBeforeWish: Side = 'front'
  private recentWish: number | undefined
  private landed = new Set<string>()
  private discarded = new Set<string>()
  private disabledRule: number | undefined
  private previousFit = false
  private flatRound = false
  private looseGable = false

  constructor(disabledRule?: number) {
    this.disabledRule = disabledRule
  }

  private replace(standing: Map<string, Standing>): void {
    this.standing = standing
    this.pieces = new Map(Array.from(standing, ([id, item]) => [id, item.piece]))
  }

  private keep(piece: Piece, order: Placement, strip = this.standing.get(piece.id)?.strip): void {
    this.standing.set(piece.id, { piece, order: bareOrder(order, piece), strip })
    this.pieces.set(piece.id, piece)
  }

  private start(wish: number): void {
    if (this.recentWish === wish) return
    this.recentWish = wish
    this.seesBeforeWish = this.sees
    this.landed.clear()
    this.discarded.clear()
  }

  private remember(answer: Answer): void {
    if (answer.status === 'refused') {
      if (answer.id !== undefined && !this.pieces.has(answer.id)) this.discarded.add(answer.id)
      return
    }
    for (const piece of [...answer.pieces, ...answer.moved]) {
      this.discarded.delete(piece.id)
      this.landed.add(piece.id)
    }
    for (const id of answer.gone) {
      this.landed.delete(id)
      this.discarded.add(id)
    }
    for (const refusal of answer.refused ?? []) this.remember(refusal)
  }

  private append(order: Order, wish: number, before: Map<string, Standing> | undefined): void {
    const last = this.history.at(-1)
    if (last?.saved.wish === wish) {
      last.saved.orders.push(order)
    } else if (before) {
      this.history.push({ saved: { wish, orders: [order], seesBefore: this.seesBeforeWish }, before })
    }
  }

  private descendants(ids: string[]): Standing[] {
    const children = new Map<string, Standing[]>()
    for (const entry of this.standing.values()) {
      const siblings = children.get(entry.piece.on)
      if (siblings) siblings.push(entry)
      else children.set(entry.piece.on, [entry])
    }
    const found: Standing[] = []
    const roots = new Set(ids)
    for (const id of ids) {
      for (const child of children.get(id) ?? []) {
        if (roots.has(child.piece.id)) continue
        found.push(child)
        ids.push(child.piece.id)
      }
    }
    return found
  }

  private add(order: Placement, offerRetry = true): Piece | Refusal {
    if (this.previousFit) order = { ...order, previousFit: true }
    if (this.pieces.has(order.id) || this.hasRow(order.id)) return refused('add', 'id_taken', order.id, order.id)
    if (this.pieces.size >= capacity) return refused('add', 'full', order.id)
    const result = correctPlacement(order, this.pieces, this.disabledRule)
    if ('why' in result) {
      const retry = offerRetry ? nearest(order, this.pieces, this.disabledRule) : undefined
      return refused('add', result.why, order.id, result.by, retry)
    }
    this.keep(result, order)
    return result
  }

  private hasRow(id: string): boolean {
    for (const piece of this.pieces.values()) {
      if (piece.row === id) return true
    }
    return false
  }

  private row(order: Extract<Order, { op: 'row' }>): Answer {
    if (this.pieces.has(order.id) || this.hasRow(order.id)) {
      return refused('row', 'id_taken', order.id, order.id)
    }
    if (order.on !== 'board' && !this.pieces.has(order.on)) return refused('row', 'no_parent', order.id, order.on)
    const parent = this.pieces.get(order.on)
    const round = !this.flatRound && parent && roundBody(parent) ? roundRow(parent, order) : undefined
    let face = round?.face ?? order.face ?? 'top'
    let path = round?.path ?? (!this.previousFit && this.disabledRule === undefined && typeof order.part === 'string'
      ? flatLightPath({ ...order, part: order.part }, order.along, this.pieces) : undefined)
    path ??= rowPath(order.on, face, order.along, this.pieces, this.disabledRule)
    if (!path && order.face === undefined && order.on !== 'board' && this.disabledRule !== CORRECTIONS.rule) {
      face = 'front'
      path = rowPath(order.on, face, order.along, this.pieces, this.disabledRule)
    }
    if (!path) return refused('row', 'floating', order.id, order.on)
    const [[ax, ay], [bx, by]] = path as [Vec2, Vec2, ...Vec2[]]
    const length = rowLength(path)
    if (!finite(length)) return refused('row', 'bad_order', order.id)
    const count = round?.count ?? order.count ?? (1 + Math.floor(length / (order.gap as number)))
    if (!validId(`${order.id}.${Math.min(count, capacity + 1)}`)) return refused('row', 'bad_order', order.id)
    const names = typeof order.part === 'string' ? [order.part] : order.part
    const candidates: Placement[] = []
    for (let i = 0; i < Math.min(count, capacity); i++) {
      const id = `${order.id}.${i + 1}`
      const fraction = round?.closed ? i / count : count === 1 ? 0.5 : order.count !== undefined
        ? i / (count - 1)
        : length === 0 ? 0.5 : i * (order.gap as number) / length
      const part = names[i % names.length]!
      candidates.push({
        id, row: order.id, on: order.on, face, part,
        ...(this.looseGable ? { looseGable: true } : {}),
        ...(this.flatRound ? { flatRound: true } : {}),
        ...(round?.closed ? { ring: { fraction, drop: round.drop } } : {}),
        ...(round?.closed && ay === 0 && parent?.part === 'waffle cone' && getPart(part)?.kind === 'drip'
          ? { hangFromEdge: true } : {}),
        at: path.length === 2
          ? [ax + fraction * (bx - ax), ay + fraction * (by - ay)]
          : rowPoint(path, fraction * length),
        ...(order.face === undefined ? { defaultRowFace: true } : {}),
        ...(order.turn === undefined ? {} : { turn: order.turn }),
        ...(order.size === undefined ? {} : { size: order.size }),
        ...(round?.size === undefined ? {} : { size: round.size }),
        ...(order.material === undefined ? {} : { material: order.material }),
      })
    }
    const drop = order.along === 'ridge' && this.disabledRule === undefined
      ? ridgeRowOffset(candidates, this.pieces, candidate => place(candidate, this.pieces)) : 0
    if (drop) {
      for (const candidate of candidates) candidate.at = [candidate.at![0], candidate.at![1] - drop]
    }
    // Sweets up a gable sit just under the roof that hangs over it: lower the whole row until the most of it fits.
    if (path.length === 3 && this.disabledRule === undefined && !this.previousFit) {
      let best = { lower: 0, fit: -1 }
      for (let lower = 0; lower <= 6 && best.fit < candidates.length; lower += .5) {
        const fit = candidates.filter(candidate => !('why' in
          correctPlacement({ ...candidate, at: [candidate.at![0], candidate.at![1] - lower] }, this.pieces, this.disabledRule))).length
        if (fit > best.fit) best = { lower, fit }
      }
      for (const candidate of candidates) candidate.at = [candidate.at![0], candidate.at![1] - best.lower]
    }
    const adjusted = this.disabledRule === undefined
      ? insetRoofRow(this.previousFit ? candidates : seatStepRow(candidates, this.pieces), this.pieces) : candidates
    const built: Piece[] = []
    const skips: Refusal[] = []
    for (const candidate of adjusted) {
      const result = this.add(candidate, false)
      if ('why' in result) {
        skips.push(result)
      } else built.push(result)
    }
    if (count > capacity) {
      skips.push(refused('add', 'full', `${order.id}.${capacity + 1}`))
    }
    if (built.length === 0) {
      const first = skips[0]
      return refused('row', first?.why ?? 'floating', order.id, first?.by)
    }
    return {
      status: 'placed', op: 'row', id: order.id, pieces: built, moved: [], gone: [],
      ...(skips.length > 0 ? { refused: skips } : {}),
    }
  }

  private change(order: Extract<Order, { op: 'change' }>): Answer {
    const old = this.standing.get(order.id)
    if (!old) return refused('change', 'no_such_id', order.id)
    if (old.strip) return this.changeStrip(order, old.strip)
    const { op, ...delta } = order
    const entry = { ...old.order, ...delta, looseGable: this.looseGable }
    if (delta.at || delta.face || delta.on) {
      delete entry.ring
      delete entry.hangFromEdge
      entry.flatRound = this.flatRound
    }
    if (!old.piece.row && stripSize(entry, this.disabledRule)) return this.changeStrip(order, old.order)
    if (delta.part !== undefined || delta.on !== undefined || delta.face !== undefined) {
      delete entry.seatSlope
      delete entry.slopeMate
      delete entry.hangFromEdge
      delete entry.fitOpening
      delete entry.cladStripe
      delete entry.defaultRowFace
      delete entry.step
    }
    const geometryEdited = delta.on !== undefined || delta.face !== undefined || delta.at !== undefined
      || delta.turn !== undefined || delta.size !== undefined
    const targetPart = delta.part === undefined ? undefined : getPart(delta.part)
    const roofSwap = targetPart?.kind === 'roof' && getPart(old.piece.part)?.kind === 'roof'
    if (!geometryEdited && (delta.part === undefined || roofSwap)) {
      const piece = { ...old.piece, ...(targetPart === undefined ? {} : { part: targetPart.name }),
        ...(delta.material === undefined ? {} : { material: delta.material }) }
      if (!changed(old.piece, piece)) return placed(op, order.id)
      this.keep(piece, entry)
      return placed(op, order.id, [piece])
    }

    const nextKind = getPart(entry.part)?.kind
    const setsEave = delta.size !== undefined && entry.on === 'board'
      && (nextKind === 'wall' || nextKind === 'gable')
    const linkedWalls = setsEave ? joinedWalls(old.piece, this.pieces) : []
    const roofs = new Set(relatedRoofs(old.piece, this.pieces))
    for (const id of linkedWalls) {
      const piece = this.pieces.get(id)
      if (piece) for (const roof of relatedRoofs(piece, this.pieces)) roofs.add(roof)
    }
    const ids = [order.id, ...linkedWalls, ...roofs]
    const dependents = [...Array.from(roofs, id => this.standing.get(id)!), ...this.descendants(ids)]
    if (delta.on !== undefined && ids.includes(delta.on)) return refused(op, 'no_parent', order.id, delta.on)
    const remaining = new Map(this.pieces)
    remaining.delete(order.id)
    for (const child of dependents) remaining.delete(child.piece.id)
    const candidate = { ...entry, preserveHeight: delta.size !== undefined, previousFit: this.previousFit }
    const updated = correctPlacement(candidate, remaining, this.disabledRule)
    if ('why' in updated) {
      const retry = nearest(candidate, remaining, this.disabledRule)
      if (retry) {
        const checked = place({ ...candidate, ...retry, preserveHeight: retry.size !== undefined || candidate.preserveHeight },
          remaining, this.disabledRule)
        if (!('why' in checked)) return refused(op, updated.why, order.id, updated.by, retry)
      }
      return refused(op, updated.why, order.id, updated.by)
    }
    if (!changed(old.piece, updated)) return placed(op, order.id)

    this.keep(updated, { ...entry, previousFit: this.previousFit })
    remaining.set(updated.id, updated)
    const moved: Piece[] = []
    const gone: string[] = []
    // A connected wall run shares its eave height. Reseat the roofs and the
    // supported decorations after all the walls have their new dimensions.
    const eave = eaveHeight(updated)
    for (const id of linkedWalls) {
      const neighbor = this.standing.get(id)
      if (!neighbor) continue
      const piece = matchEave(neighbor.piece, eave)
      if (!changed(neighbor.piece, piece)) continue
      this.keep(piece, { ...neighbor.order, size: piece.size })
      remaining.set(id, piece)
      moved.push(piece)
    }
    this.reseat(dependents, remaining, moved, gone)
    return placed(op, order.id, [updated], moved, gone)
  }

  private reseat(dependents: Standing[], remaining: Map<string, Piece>, moved: Piece[], gone: string[]): void {
    for (const child of dependents) {
      let anchor = { ...child.order, looseGable: this.looseGable }
      let result = place(anchor, remaining, this.disabledRule)
      if ('why' in result && !anchor.ring && remaining.has(anchor.on)) {
        const pos = project(anchor, remaining, this.disabledRule) ?? child.piece.pos
        const retry = nearest(anchor, remaining, this.disabledRule, { pos, limit: RULES[3].childMove })
        if (retry) {
          anchor = { ...anchor, ...retry }
          result = place(anchor, remaining, this.disabledRule)
        }
      }
      if ('why' in result) {
        this.standing.delete(anchor.id)
        this.pieces.delete(anchor.id)
        gone.push(anchor.id)
      } else {
        this.keep(result, anchor)
        remaining.set(result.id, result)
        if (changed(child.piece, result)) moved.push(result)
      }
    }
  }

  private changeStrip(order: Extract<Order, { op: 'change' }>, source: Placement): Answer {
    const { op, ...delta } = order
    const entry = { ...source, ...delta, looseGable: this.looseGable }
    const ids = Array.from(this.pieces.values())
      .filter(piece => piece.id === order.id || piece.row === order.id).map(piece => piece.id)
    const roots = new Set(ids)
    const dependents = this.descendants([...ids])
    const remaining = new Map(this.pieces)
    for (const id of ids) remaining.delete(id)
    for (const child of dependents) remaining.delete(child.piece.id)
    if (entry.on !== 'board' && !remaining.has(entry.on)) return refused(op, 'no_parent', order.id, entry.on)

    const size = stripSize(entry, this.disabledRule)
    const ordinary = size === undefined ? correctPlacement(entry, remaining, this.disabledRule) : undefined
    const built = ordinary
      ? 'why' in ordinary ? ordinary : [{ piece: ordinary, order: entry }]
      : buildStrip(entry, size!, remaining, capacity - remaining.size - dependents.length, this.disabledRule)
    if (!Array.isArray(built)) return refused(op, built.why, order.id, built.by)
    for (const { piece } of built) roots.delete(piece.id)
    const gone = [...roots]
    const pieces = built.map(member => member.piece).filter(piece => {
      const old = this.pieces.get(piece.id)
      return !old || changed(old, piece)
    })
    if (!pieces.length && !gone.length) return placed(op, order.id)
    for (const id of gone) {
      this.standing.delete(id)
      this.pieces.delete(id)
    }
    for (const member of built) {
      if (member.piece.id === order.id && size === undefined) this.standing.delete(order.id)
      this.keep(member.piece, member.order, member.piece.id === order.id && size ? entry : undefined)
      remaining.set(member.piece.id, member.piece)
    }
    const moved: Piece[] = []
    this.reseat(dependents, remaining, moved, gone)
    return placed(op, order.id, pieces, moved, gone)
  }

  private remove(id: string): Answer {
    const ids = this.pieces.has(id) && !this.standing.get(id)?.strip ? [id]
      : Array.from(this.pieces.values()).filter(piece => piece.row === id).map(piece => piece.id)
    if (ids.length === 0) return refused('remove', 'no_such_id', id)
    this.descendants(ids)
    for (const gone of ids) {
      this.standing.delete(gone)
      this.pieces.delete(gone)
    }
    return placed('remove', id, [], [], ids)
  }

  private perform(order: Order): Answer {
    switch (order.op) {
      case 'add': {
        const request = { ...order, flatRound: this.flatRound, looseGable: this.looseGable }
        const size = stripSize(request, this.disabledRule)
        if (size) {
          const strip = buildStrip(request, size, this.pieces, capacity - this.pieces.size, this.disabledRule)
          if (!Array.isArray(strip)) return refused('add', strip.why, order.id, strip.by)
          for (const member of strip) this.keep(member.piece, member.order, member.piece.id === order.id ? request : undefined)
          return placed('add', order.id, strip.map(member => member.piece))
        }
        const result = this.add(request)
        return 'why' in result ? result : placed('add', order.id, [result])
      }
      case 'row': return this.row(order)
      case 'remove': return this.remove(order.id)
      case 'change': return this.change(order)
      case 'show': return this.show(order.id)
      case 'undo': return this.rewind()
      case 'clear': {
        const gone = [...this.pieces.keys()]
        this.standing.clear()
        this.pieces.clear()
        if (gone.length > 0) this.sees = 'front'
        return placed('clear', undefined, [], [], gone)
      }
    }
  }

  apply(list: unknown[], wish: number): Answer[] {
    if (!Array.isArray(list)) return [refused('?', 'bad_order')]
    if (!Number.isSafeInteger(wish) || wish < 0) return list.map(() => refused('?', 'bad_order'))
    this.start(wish)
    const answers: Answer[] = []
    for (const raw of list) {
      const order = parse(raw)
      if ('why' in order) {
        this.remember(order)
        answers.push(order)
        continue
      }
      const mutates = order.op !== 'undo' && order.op !== 'show'
      const before = mutates && this.history.at(-1)?.saved.wish !== wish ? new Map(this.standing) : undefined
      const answer = this.perform(order)
      if (answer.status === 'placed' && (order.op === 'change' || order.op === 'add' && order.size !== undefined)) {
        const unchanged = !answer.pieces.length && !answer.moved.length && !answer.gone.length
        const note = placementNote(this.pieces.get(order.id)!, order.size, unchanged)
        if (note) answer.note = note
      }
      if (mutates && answer.status === 'placed' && (answer.pieces.length || answer.moved.length || answer.gone.length)) {
        this.append(order, wish, before)
      }
      this.remember(answer)
      answers.push(answer)
    }
    return structuredClone(answers)
  }

  private rewind(): Answer {
    const prior = this.history.pop()
    if (!prior) return placed('undo')
    const restored: Piece[] = []
    const moved: Piece[] = []
    const gone: string[] = []
    for (const [id, { piece }] of prior.before) {
      const current = this.pieces.get(id)
      if (!current) restored.push(piece)
      else if (changed(current, piece)) moved.push(piece)
    }
    for (const id of this.pieces.keys()) {
      if (!prior.before.has(id)) gone.push(id)
    }
    this.replace(prior.before)
    this.sees = prior.saved.seesBefore ?? this.sees
    return placed('undo', undefined, restored, moved, gone)
  }

  undo(): Answer {
    const answer = this.rewind()
    this.remember(answer)
    return structuredClone(answer)
  }

  clear(wish: number): Answer {
    return this.apply([{ op: 'clear' }], wish)[0]!
  }

  show(id: string): Answer {
    const piece = this.pieces.get(id)
    if (!piece) return refused('show', 'no_such_id', id)
    this.sees = piece.side
    return placed('show', id)
  }

  stop(): StopAnswer {
    const summary = { landed: [...this.landed], discarded: [...this.discarded] }
    this.landed.clear()
    this.discarded.clear()
    return summary
  }

  look(side: Side): void {
    if (validSide(side)) this.sees = side
  }

  state(): State {
    return structuredClone({ v: 1, wishes: this.history.map(item => item.saved), pieces: [...this.pieces.values()], sees: this.sees })
  }

  load(saved: State): State {
    if (!record(saved) || saved.v !== 1 || !validSide(saved.sees)
      || !Array.isArray(saved.wishes) || !Array.isArray(saved.pieces) || saved.pieces.length > capacity) return this.state()
    for (const checkpoint of saved.wishes) {
      if (!record(checkpoint) || !Number.isSafeInteger(checkpoint.wish) || checkpoint.wish < 0
        || !Array.isArray(checkpoint.orders) || checkpoint.orders.length === 0
        || checkpoint.orders.some(order => !record(order) || order.op === 'undo' || order.op === 'show')
        || (checkpoint.legacyOrders !== undefined && (!Number.isSafeInteger(checkpoint.legacyOrders)
          || checkpoint.legacyOrders < 1 || checkpoint.legacyOrders > checkpoint.orders.length))
        || (checkpoint.previousFitOrders !== undefined && (!Number.isSafeInteger(checkpoint.previousFitOrders)
          || checkpoint.previousFitOrders <= (checkpoint.legacyOrders ?? 0) || checkpoint.previousFitOrders > checkpoint.orders.length))
        || (checkpoint.flatRoundOrders !== undefined && (!Number.isSafeInteger(checkpoint.flatRoundOrders)
          || checkpoint.flatRoundOrders <= (checkpoint.previousFitOrders ?? checkpoint.legacyOrders ?? 0)
          || checkpoint.flatRoundOrders > checkpoint.orders.length))
        || (checkpoint.looseGableOrders !== undefined && (!Number.isSafeInteger(checkpoint.looseGableOrders)
          || checkpoint.looseGableOrders <= (checkpoint.flatRoundOrders ?? checkpoint.previousFitOrders ?? checkpoint.legacyOrders ?? 0)
          || checkpoint.looseGableOrders > checkpoint.orders.length))
        || (checkpoint.seesBefore !== undefined && !validSide(checkpoint.seesBefore))) return this.state()
    }

    const replay = (fallback?: 'gable' | 'flat' | 'previous' | 'legacy'): RulesHouse | undefined => {
      const next = new RulesHouse(this.disabledRule)
      for (const checkpoint of saved.wishes) {
        const { orders, wish, seesBefore } = checkpoint
        const legacyOrders = fallback === 'legacy' ? orders.length : checkpoint.legacyOrders ?? 0
        const previousFitOrders = fallback === 'previous' ? orders.length : checkpoint.previousFitOrders ?? legacyOrders
        const flatRoundOrders = fallback === 'flat' ? orders.length : checkpoint.flatRoundOrders ?? previousFitOrders
        const looseGableOrders = fallback === 'gable' ? orders.length : checkpoint.looseGableOrders ?? flatRoundOrders
        next.looseGable = true
        next.flatRound = true
        if (seesBefore) next.look(seesBefore)
        if (legacyOrders) {
          next.disabledRule = CORRECTIONS.rule
          next.previousFit = true
          const answers = next.apply(orders.slice(0, legacyOrders), wish)
          const prior = next.history.at(-1)
          if (prior?.saved.wish !== wish || answers.some(answer => answer.status === 'refused')) return undefined
          prior.saved.legacyOrders = legacyOrders
          next.disabledRule = this.disabledRule
          next.previousFit = false
        }
        if (legacyOrders < previousFitOrders) {
          next.previousFit = true
          const answers = next.apply(orders.slice(legacyOrders, previousFitOrders), wish)
          next.previousFit = false
          const prior = next.history.at(-1)
          if (prior?.saved.wish !== wish || answers.some(answer => answer.status === 'refused')) return undefined
          prior.saved.previousFitOrders = previousFitOrders
        }
        if (previousFitOrders < flatRoundOrders) {
          const answers = next.apply(orders.slice(previousFitOrders, flatRoundOrders), wish)
          const prior = next.history.at(-1)
          if (prior?.saved.wish !== wish || answers.some(answer => answer.status === 'refused')) return undefined
          prior.saved.flatRoundOrders = flatRoundOrders
        }
        next.flatRound = false
        if (flatRoundOrders < looseGableOrders) {
          const answers = next.apply(orders.slice(flatRoundOrders, looseGableOrders), wish)
          const prior = next.history.at(-1)
          if (prior?.saved.wish !== wish || answers.some(answer => answer.status === 'refused')) return undefined
          prior.saved.looseGableOrders = looseGableOrders
        }
        next.looseGable = false
        if (looseGableOrders < orders.length) {
          const answers = next.apply(orders.slice(looseGableOrders), wish)
          if (answers.some(answer => answer.status === 'refused')) return undefined
        }
        if (seesBefore === undefined) delete next.history.at(-1)?.saved.seesBefore
      }
      if (next.pieces.size === saved.pieces.length && next.history.length === saved.wishes.length) return next
      return undefined
    }

    const matches = (house: RulesHouse | undefined): boolean => house !== undefined
      && [...house.pieces.values()].every((piece, i) => {
        const expected = saved.pieces[i]
        return record(expected) && expected.id === piece.id && tuple(expected.pos, 3)
          && tuple(expected.quat, 4) && tuple(expected.size, 3) && !changed(piece, expected)
      })

    let next = replay()
    if (this.disabledRule === undefined && !matches(next)
        && saved.wishes.every(wish => wish.looseGableOrders === undefined)) {
      const gable = replay('gable')
      if (matches(gable)) next = gable
    }
    if (this.disabledRule === undefined && !matches(next)
        && saved.wishes.every(wish => wish.flatRoundOrders === undefined)) {
      const flat = replay('flat')
      if (matches(flat)) next = flat
    }
    if (this.disabledRule === undefined && !matches(next)
        && saved.wishes.every(wish => wish.previousFitOrders === undefined)) {
      const previous = replay('previous')
      if (matches(previous)) next = previous
      else if (saved.wishes.every(wish => wish.legacyOrders === undefined)) {
        const legacy = replay('legacy')
        if (matches(legacy)) next = legacy
      }
    }
    if (!next) return this.state()
    this.replace(next.standing)
    this.history = next.history
    this.sees = saved.sees
    this.recentWish = undefined
    this.stop()
    return this.state()
  }
}

export function openHouse(saved?: State, options?: { disabledRule?: number }): House {
  const house = new RulesHouse(options?.disabledRule)
  if (saved !== undefined) house.load(saved)
  return house
}
