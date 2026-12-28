import { color } from './colors.ts'
import { LIMITS, PATTERNS, SHAPES, STUFFS } from './types.ts'
import type { Board, Body, Look, Many, Op, Shape, Stuff, Vec2, Vec3, Why } from './types.ts'

type Fields = Record<string, unknown>
type Result = { ok: true; op: Op } | { ok: false; why: Why; id?: string }

const sweets: Partial<Record<Shape, [Stuff, Vec3]>> = {
  gumdrop: ['gumdrop', [2, 2, 2]], 'candy cane': ['candy', [3, 6, 1]],
  peppermint: ['candy', [2.5, 2.5, .8]], marshmallow: ['marshmallow', [3, 3, 3]],
  pretzel: ['caramel', [4, 4, 1]], lollipop: ['candy', [3, 8, 1]],
  star: ['gold leaf', [3, 3, .8]], 'cinnamon stick': ['gingerbread', [1, 8, 1]],
  'chocolate button': ['chocolate', [1.5, .6, 1.5]], 'sugar pearl': ['icing', [.8, .8, .8]],
  snowman: ['icing', [4, 7, 4]], 'ginger person': ['gingerbread', [4, 6, 1]],
  'pine tree': ['icing', [5, 9, 5]], window: ['candy glass', [3, 4, .6]], door: ['chocolate', [4, 7, .8]],
}
const materials = [...STUFFS].sort((a, b) => b.length - a.length)

function word(x: unknown) {
  return typeof x === 'string' && !/[<>@]|:\/\/|www\./i.test(x) ? x.trim().toLowerCase() : ''
}

function name(x: unknown) {
  return word(x).slice(0, 40).replace(/[^a-z0-9.-]/g, '-')
}

function record(x: unknown): x is Fields {
  return !!x && typeof x === 'object' && !Array.isArray(x)
}

function finite(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x)
}

function clamp(x: number, min: number, max: number) {
  return Math.min(max, Math.max(min, x)) || 0
}

function vec(x: unknown): Vec3 | undefined {
  if (Array.isArray(x) && x.length === 3 && x.every(finite)) {
    return x.map(n => clamp(n, -3600, 3600)) as Vec3
  }
}

function size(x: unknown): Vec3 | undefined {
  const v = finite(x) ? [x, x, x] : vec(x)
  if (v) return v.map(n => clamp(Math.abs(n), .01, 100)) as Vec3
}

function points<T extends Vec2 | Vec3>(x: unknown, dim: T['length'], min: number): T[] | undefined {
  if (!Array.isArray(x) || x.length < min || x.length > LIMITS.points) return
  const out: T[] = []
  for (const p of x) {
    if (!Array.isArray(p) || p.length !== dim || !p.every(finite)) return
    out.push(p.map(n => clamp(n, -100, 100)) as T)
  }
  return out
}

function copies(n: number) {
  return clamp(Math.round(n), 1, LIMITS.copies)
}

function many(f: Fields): Many | undefined {
  const m = record(f.many) ? f.many : {}
  const out: Many = {}
  const grid = vec(m.grid)
  const along = points<Vec3>(m.along, 3, 2)
  const spots = points<Vec3>(m.spots, 3, 1)
  if (finite(m.ring) || finite(m.spiral)) {
    if (finite(m.ring)) {
      out.ring = copies(m.ring)
      if (finite(m.arc)) out.arc = clamp(m.arc, -360, 360)
    } else {
      out.spiral = copies(m.spiral as number)
      if (finite(m.rise)) out.rise = clamp(m.rise, -100, 100)
      if (finite(m.to)) out.to = clamp(m.to, 0, 100)
      if (finite(m.turns)) out.turns = clamp(m.turns, -100, 100)
    }
    if (finite(m.radius)) out.radius = clamp(m.radius, 0, 100)
    if (finite(m.from)) out.from = clamp(m.from, -3600, 3600)
  } else if (grid) {
    out.grid = grid.map(copies) as Vec3
    out.step = vec(m.step) ?? [4, 4, 4]
  } else if (along) {
    out.along = along
    out.count = finite(m.count) ? copies(m.count) : 10
  } else if (spots) out.spots = spots
  if (m.mirror === 'x' || m.mirror === 'z' || m.mirror === 'xz') out.mirror = m.mirror
  const grow = m.grow ?? f.grow
  const rock = m.rock ?? f.rock
  if (finite(grow)) out.grow = clamp(grow, .01, 10)
  if (finite(rock)) out.rock = clamp(rock, 0, 360)
  if (Object.keys(out).length) return out
}

function distance([x, y, z]: Vec3, [a, b, c]: Vec3, [u, v, w]: Vec3) {
  const dx = u - a, dy = v - b, dz = w - c
  const dot = (x - a) * dx + (y - b) * dy + (z - c) * dz
  const t = clamp(dot / (dx * dx + dy * dy + dz * dz || 1), 0, 1)
  return Math.hypot(x - a - t * dx, y - b - t * dy, z - c - t * dz)
}

function repeats(at: Vec3, path: Vec3[]) {
  let near = Infinity, mid = Infinity, spread = 0
  for (const [i, point] of path.entries()) {
    if (point.filter((n, k) => at[k] && Math.abs(n - at[k]!) < .01).length >= 2) return true
    const prev = path[i - 1] ?? point
    near = Math.min(near, distance(at, prev, point))
    mid = Math.min(mid, distance([0, 0, 0], prev, point))
    spread = Math.max(spread, distance(point, path[0]!, path[0]!))
  }
  return near < mid && near <= Math.max(4.5, spread / 3)
}

function look(f: Fields): Look | undefined {
  const kind = word(f.shape)
  const shape = SHAPES.find(s => s === kind)
  if (!shape) return
  const sweet = sweets[shape]
  const stuff = word(f.of)
  const of = (stuff ? materials.find(s => stuff.includes(s)) : sweet?.[0]) ?? 'gingerbread'
  const out: Look = { shape, of }
  const hue = color(word(f.color)) ?? color(stuff.replace(of, '').trim())
  if (hue) out.color = hue
  if (finite(f.glow)) out.glow = clamp(f.glow, 0, 1)
  else if (shape === 'window') out.glow = .6
  const pattern = PATTERNS.find(p => p === f.pattern)
  if (pattern) out.pattern = pattern
  for (const key of ['piped', 'round', 'closed', 'smooth'] as const) {
    if (f[key] === true || f[key] === 1) out[key] = true
  }
  if (finite(f.sides)) out.sides = clamp(Math.round(f.sides), 3, 80)
  if (finite(f.top)) out.top = clamp(f.top, 0, 10)
  if (finite(f.thick)) out.thick = clamp(f.thick, .01, 50)
  if (finite(f.end)) out.end = clamp(f.end, 0, 50)
  if (shape === 'tube') {
    out.path = points(f.path, 3, 2)
    if (!out.path) return
  } else if (shape === 'lathe') {
    out.profile = points(f.profile, 2, 2)
    if (!out.profile) return
  } else if (shape === 'cutout') {
    out.outline = points(f.outline, 2, 3)
    if (!out.outline) return
    let left = LIMITS.points - out.outline.length
    if (Array.isArray(f.holes) && f.holes.length <= LIMITS.points) {
      for (const hole of f.holes) {
        const ring = points<Vec2>(hole, 2, 3)
        if (!ring || ring.length > left || new Set(ring.map(String)).size < 3) continue
        left -= ring.length
        out.holes ??= []
        out.holes.push(ring)
      }
    }
  } else out.size = size(f.size) ?? (sweet ? [...sweet[1]] : [4, 4, 4])
  return out
}

function bodyOf(raw: Fields, old?: Body): Body | undefined {
  const f: Fields = { ...old, ...raw }
  const use = name(raw.shape === undefined ? f.use : raw.use)
  if (raw.use !== undefined && !use) return
  const prior = old?.many, change = raw.many
  if (prior && record(change)) {
    const { mirror, grow, rock } = prior
    const replaces = ['ring', 'grid', 'along', 'spots', 'spiral'].some(k => k in change && !(k in prior))
    f.many = { ...(replaces ? { mirror, grow, rock } : prior), ...change }
  }
  const body = use ? { use } : look(f)
  if (!body) return
  const turn: Vec3 = finite(f.turn) ? [0, clamp(f.turn, -3600, 3600), 0] : vec(f.turn) ?? [0, 0, 0]
  const at: Vec3 = vec(f.at) ?? [0, 0, 0]
  const out: Body = { ...body, at, turn }
  const scale = size(f.scale)
  if (use && scale) out.scale = scale
  const m = many(f)
  if (m) {
    const path = m.spots ?? m.along
    if (raw.at && path && repeats(at, path)) out.at = [0, 0, 0]
    out.many = m
  }
  return out
}

function nextId(board: Board) {
  const taken = new Set(board.lines.map(l => l.id))
  for (const p of board.old) {
    taken.add(p.id)
    if (p.row) taken.add(p.row)
  }
  let i = board.lines.length + 1
  while (taken.has('piece-' + i)) i++
  return 'piece-' + i
}

export function read(line: string, board: Board): Result {
  const bad = { ok: false, why: 'unreadable' } as const
  if (typeof line !== 'string' || line.length > 16384) return bad
  let raw: unknown
  try { raw = JSON.parse(line.trim().replace(/,$/, '')) } catch { return bad }
  if (!record(raw)) return bad
  const op = raw.op ?? (raw.make !== undefined ? 'make' : 'add')
  if (op === 'clear' || op === 'undo') return { ok: true, op: { op } }
  const id = name(raw.id) || (op === 'add' ? nextId(board) : '')
  if (op === 'remove' || op === 'show') return id ? { ok: true, op: { op, id } } : bad
  if (op !== 'make' && op !== 'add' && op !== 'change') return bad
  const old = op === 'change' ? board.lines.find(l => l.id === id)?.body : undefined
  if (op === 'change' && !old) return { ok: false, why: 'no_such_id', id }
  const body = bodyOf(raw, old)
  if (!body) return bad
  if (op === 'make') {
    const make = name(raw.make)
    return make ? { ok: true, op: { op, make, body } } : bad
  }
  return { ok: true, op: { op, id, body } }
}
