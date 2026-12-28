import type { State } from '../rules/types.ts'
import { LIMITS } from './types.ts'
import type { Answer2, Board, Body, Op, State2, Why } from './types.ts'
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

export function count(board: Board): number {
  return board.lines.reduce((n, line) => n + expand(line.body, board).length, board.old.length)
}

function remove(board: Board, id: string): Board | undefined {
  const lines = board.lines.filter(l => l.id !== id)
  if (lines.length !== board.lines.length) return { ...board, lines }
  const gone = new Set(board.old.filter(p => p.id === id || p.row === id).map(p => p.id))
  if (!gone.size) return
  // Old saves keep parents before children.
  for (const p of board.old) if (gone.has(p.on)) gone.add(p.id)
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
  const index = board.lines.findIndex(l => l.id === op.id)
  if (op.op === 'change' && index < 0) return 'no_such_id'
  if (index < 0 && board.lines.length >= LIMITS.lines) return 'full'
  const result = check(op.body, board)
  if (typeof result !== 'number') return result
  const lines = board.lines.slice()
  lines[index < 0 ? lines.length : index] = { id: op.id, body: op.body }
  const next = { ...board, lines }
  return expand(op.body, next).length ? next : 'outside'
}

export function apply(state: State2, op: Op, newWish: boolean): { state: State2; answer: Answer2 } {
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
  const pieces = count(board)
  if (pieces > LIMITS.things) return refuse('full')
  return { state: { ...state, board, before }, answer: { ok: true, op, pieces } }
}

function describeLine(body: Body) {
  const { at, turn, ...rest } = body
  return { ...rest, at: at.some(Boolean) ? at : undefined, turn: turn.some(Boolean) ? turn : undefined }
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
