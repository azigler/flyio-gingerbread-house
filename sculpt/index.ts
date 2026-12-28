import type { State } from '../rules/types.ts'
import { LIMITS } from './types.ts'
import type { Answer2, Board, Body, Line, Op, State2, Why } from './types.ts'
import { check, expand } from './expand.ts'

export { expand }
export { read } from './read.ts'

export function empty(): State2 {
  return { v: 2, board: { lines: [], makes: {}, old: [] }, before: [], sees: 'front' }
}

export function open(saved?: State | State2): State2 {
  if (!saved) return empty()
  if (saved.v === 2) return saved
  const state = empty()
  state.sees = saved.sees
  state.board.old = saved.pieces
  return state
}

// Edits share unchanged lines. A new definition can change the count of a use.
const sizes = new WeakMap<Line, { makes?: Board['makes']; n: number }>()

function drawn(line: Line, board: Board) {
  const makes = 'use' in line.body ? board.makes : undefined
  const saved = sizes.get(line)
  if (saved && saved.makes === makes) return saved.n
  const n = expand(line.body, board).length
  sizes.set(line, { makes, n })
  return n
}

export function count(board: Board): number {
  return tally(board, Infinity)
}

function tally(board: Board, limit: number) {
  let total = board.old.length
  for (const line of board.lines) {
    total += drawn(line, board)
    if (total > limit) break
  }
  return total
}

const bytes = new WeakMap<Board, number>()
const encoder = new TextEncoder()

function boardBytes(board: Board) {
  const known = bytes.get(board)
  if (known !== undefined) return known
  const size = encoder.encode(JSON.stringify(board)).length
  bytes.set(board, size)
  return size
}

function fit(state: State2): State2 | undefined {
  const header = JSON.stringify({ ...state, board: null, before: [] }).length - 'null'.length
  let left = 400_000 - header - boardBytes(state.board)
  if (left < 0) return
  let start = state.before.length
  while (start > 0 && start > state.before.length - 10) {
    left -= boardBytes(state.before[start - 1]!) + (start < state.before.length ? 1 : 0)
    if (left < 0) break
    start--
  }
  return start ? { ...state, before: state.before.slice(start) } : state
}

function remove(board: Board, id: string): Board | undefined {
  const lines = board.lines.filter(l => l.id !== id)
  if (lines.length !== board.lines.length) return { ...board, lines }
  const gone = new Set(board.old.filter(p => p.id === id || p.row === id).map(p => p.id))
  if (!gone.size) return
  const children = new Map<string, string[]>()
  for (const p of board.old) {
    const ids = children.get(p.on) ?? []
    ids.push(p.id)
    children.set(p.on, ids)
  }
  for (const root of gone) for (const child of children.get(root) ?? []) gone.add(child)
  return { ...board, old: board.old.filter(p => !gone.has(p.id)) }
}

function edit(board: Board, op: Exclude<Op, { op: 'undo' | 'show' }>): Board | Why {
  if (op.op === 'clear') return empty().board
  if (op.op === 'remove') return remove(board, op.id) ?? 'no_such_id'
  if (op.op === 'make') {
    const { makes } = board
    if (Object.values(makes).reduce((n, a) => n + a.length, 0) >= LIMITS.makeLines) return 'full'
    const parts = Object.hasOwn(makes, op.make) ? makes[op.make]! : []
    const next = { ...board, makes: { ...makes, [op.make]: [...parts, op.body] } }
    // Appending can enlarge an earlier part or close a cycle through it.
    for (const use of Object.keys(next.makes)) {
      const result = check({ use, at: [0, 0, 0], turn: [0, 0, 0] }, next)
      if (typeof result !== 'number') return result
    }
    for (const line of board.lines) {
      const result = check(line.body, next)
      if (typeof result !== 'number') return result
    }
    return next
  }
  if (op.op !== 'add' && op.op !== 'change') return 'unreadable'
  const index = board.lines.findIndex(l => l.id === op.id)
  if (op.op === 'change' && index < 0) return 'no_such_id'
  if (index < 0 && board.lines.length >= LIMITS.lines) return 'full'
  const result = check(op.body, board)
  if (typeof result !== 'number') return result
  const lines = board.lines.slice()
  const line = { id: op.id, body: op.body }
  lines[index < 0 ? lines.length : index] = line
  const next = { ...board, lines }
  return drawn(line, next) ? next : 'outside'
}

type Result = { state: State2; answer: Answer2 }

export function apply(state: State2, op: Op, newWish: boolean): Result {
  try {
    return advance(state, op, newWish)
  } catch {
    // A malformed wire op must leave even the undo history untouched.
    return { state, answer: { ok: false, why: 'unreadable' } }
  }
}

function advance(state: State2, op: Op, newWish: boolean): Result {
  const refuse = (why: Why) => ({
    state, answer: { ok: false as const, why, ...('id' in op ? { id: op.id } : {}) },
  })
  let { board, before } = state
  if (op.op === 'undo') {
    const last = before.at(-1)
    if (!last) return refuse('nothing_to_undo')
    board = last
    before = before.slice(0, -1)
  } else if (op.op !== 'show') {
    const result = edit(board, op)
    if (typeof result === 'string') return refuse(result)
    if (newWish) before = [...before.slice(-9), board]
    board = result
  }
  const pieces = tally(board, LIMITS.things)
  if (pieces > LIMITS.things) return refuse('full')
  const next = fit({ ...state, board, before })
  if (!next) return refuse('full')
  return { state: next, answer: { ok: true, op, pieces } }
}

function describeLine(body: Body) {
  const { at, turn, ...rest } = body
  const angle = turn[0] || turn[2] ? turn : turn[1] || undefined
  const size = 'size' in rest ? rest.size : undefined
  return {
    ...rest, at: at.some(Boolean) ? at : undefined, turn: angle,
    size: size && size.every(v => v === size[0]) ? size[0] : size,
  }
}

export function describe(board: Board): string {
  const rows = new Set<string>()
  const text: string[] = []
  for (const p of board.old) {
    const id = p.row ?? p.id
    if (rows.has(id)) continue
    rows.add(id)
    text.push(JSON.stringify({ id, old: true, part: p.part, at: p.pos.map(Math.round) }))
  }
  for (const [make, parts] of Object.entries(board.makes)) {
    for (const part of parts) text.push(JSON.stringify({ make, ...describeLine(part) }))
  }
  for (const { id, body } of board.lines) text.push(JSON.stringify({ id, ...describeLine(body) }))
  return text.join('\n')
}
