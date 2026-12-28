import { LIMITS } from './types.ts'
import type { Board, Body, Look, Many, Thing, Vec3, Why } from './types.ts'

type Parts = Pick<Board, 'makes'> & Partial<Pick<Board, 'lines'>>
const rad = Math.PI / 180

function repetitions(m?: Many) {
  if (!m) return 1
  if (m.grid) return m.grid[0] * m.grid[1] * m.grid[2]
  if (m.along) return m.count ?? 10
  return m.ring ?? m.spiral ?? m.spots?.length ?? 1
}

function mirrors(m?: Many) {
  return m?.mirror === 'xz' ? 4 : m?.mirror ? 2 : 1
}

function copies(m?: Many) {
  return Math.min(LIMITS.copies, repetitions(m) * mirrors(m))
}

// Check the product before visiting even the first copy.
export function check(body: Body, { makes }: Parts, depth = 0): number | Why {
  const n = copies(body.many)
  if (!('use' in body)) return n
  if (depth >= 4 || !Object.hasOwn(makes, body.use)) return 'no_such_part'
  let total = 0
  for (const piece of makes[body.use]!) {
    const amount = check(piece, { makes }, depth + 1)
    if (typeof amount !== 'number') return amount
    total += n * amount
    if (total > LIMITS.things) return 'full'
  }
  return total || 'no_such_part'
}

function along(path: Vec3[], n: number): Vec3[] {
  let length = 0
  const lengths = path.map(([x, y, z], i) => {
    const [a, b, c] = path[i - 1] ?? path[0]!
    return length += Math.hypot(x - a, y - b, z - c)
  })
  let end = 1
  return Array.from({ length: n }, (_, i) => {
    if (!i || !length) return path[0]!
    const d = length * (i / (n - 1))
    if (!d) return path[0]!
    while (lengths[end]! < d) end++
    const start = lengths[end - 1]!
    const t = (d - start) / (lengths[end]! - start)
    return path[end - 1]!.map((v, k) => v + t * (path[end]![k]! - v)) as Vec3
  })
}

function offset(m: Many, i: number, n: number): [Vec3, number] {
  const u = i / Math.max(1, n - 1)
  if (m.ring || m.spiral) {
    const arc = m.arc ?? 360
    const a = (m.from ?? 0) + (m.ring ? arc * (Math.abs(arc) === 360 ? i / n : u) : 360 * (m.turns ?? 1) * u)
    const r = m.radius ?? 10
    const radius = m.spiral ? r + u * ((m.to ?? r) - r) : r
    return [[Math.sin(a * rad) * radius, (m.rise ?? 0) * u, Math.cos(a * rad) * radius], a]
  }
  if (m.grid) {
    const [w, h, d] = m.grid
    const [x, y, z] = m.step ?? [4, 4, 4]
    return [[(i % w - (w - 1) / 2) * x, (Math.floor(i / (w * d)) - (h - 1) / 2) * y,
      (Math.floor(i / w) % d - (d - 1) / 2) * z], 0]
  }
  return [m.spots?.[i] ?? [0, 0, 0], 0]
}

function rock(id: string, i: number) {
  let hash = 2166136261
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  hash = Math.imul(hash ^ i, 0x45d9f3b)
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
  return hash / 2147483648
}

// YXZ rotation, then reflect the whole placement in the parent's axes.
function placement(body: Body, m: Many, copy: number, id: string) {
  const { at, turn, scale = [1, 1, 1] } = body
  const n = repetitions(m)
  const i = copy % n, mirror = Math.floor(copy / n)
  const [[dx, dy, dz], angle] = offset(m, i, n)
  const mx = (mirror & 1) && m.mirror !== 'z' ? -1 : 1
  const mz = mirror >= 2 || (mirror === 1 && m.mirror === 'z') ? -1 : 1
  const grow = Math.min(100, Math.max(.001, (m.grow ?? 1) ** i))
  const x = turn[0] * rad, z = turn[2] * rad
  const y = (turn[1] + angle + (m.rock ? m.rock * rock(id, i) : 0)) * rad
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y)
  const e = Math.cos(z), f = Math.sin(z)
  const w = scale[0] * grow, h = scale[1] * grow, l = scale[2] * grow
  const pivot = 'shape' in body && body.size ? body.size[1] / 2 : 0
  const matrix = [
    mx * (c * e + d * b * f) * w, a * f * w, mz * (c * b * f - d * e) * w, 0,
    mx * (d * b * e - c * f) * h, a * e * h, mz * (c * b * e + d * f) * h, 0,
    mx * d * a * l, -b * l, mz * c * a * l, 0,
    mx * (at[0] + dx), at[1] + dy + pivot * h, mz * (at[2] + dz), 1,
  ]
  for (let k = 0; k < 3; k++) matrix[12 + k] = matrix[12 + k]! - matrix[4 + k]! * pivot
  return matrix
}

function multiply(a: number[], b: number[]) {
  const out = b.slice()
  for (let col = 0; col <= 12; col += 4) {
    for (let k = 0; k < 3; k++) {
      out[col + k] = a[k]! * b[col]! + a[k + 4]! * b[col + 1]! + a[k + 8]! * b[col + 2]!
        + (col === 12 ? a[k + 12]! : 0)
    }
  }
  return out
}

function bounds(look: Look): [Vec3, number] {
  if (look.size) return [[0, look.size[1] / 2, 0], 0]
  const points = look.path ?? look.outline ?? look.profile ?? []
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const p of points) {
    for (let j = 0; j < 3; j++) {
      const v = look.profile && !j ? 0 : p[j] ?? 0
      min[j] = Math.min(min[j]!, v)
      max[j] = Math.max(max[j]!, v)
    }
  }
  return [min.map((v, j) => (v + max[j]!) / 2) as Vec3, min[1]!]
}

// JS engines can differ in the last bits of sin and cos. Use the same
// precision for the board edges and the final matrices sent to the scene.
function rounded(n: number) {
  return Math.round(n * 1e9) / 1e9 || 0
}

function visible(matrix: number[], [x, y, z]: Vec3, foot: number) {
  const middle = (k: number) => matrix[12 + k]! + matrix[k]! * x + matrix[k + 4]! * y + matrix[k + 8]! * z
  const cx = middle(0), cz = middle(2), r = rounded(Math.hypot(cx, cz))
  if (r > LIMITS.radius || rounded(middle(1)) > LIMITS.height || !matrix.every(Number.isFinite)) return false
  if (r > LIMITS.board && rounded(matrix[13]! + matrix[5]! * foot) < 2) {
    matrix[12] = matrix[12]! + cx * (LIMITS.board / r - 1)
    matrix[14] = matrix[14]! + cz * (LIMITS.board / r - 1)
  }
  for (let i = 0; i < matrix.length; i++) matrix[i] = rounded(matrix[i]!)
  return true
}

export function expand(body: Body, board: Parts): Thing[] {
  if (typeof check(body, board) !== 'number') return []
  const things: Thing[] = []
  // The stand-alone preview can supply just makes, with no line id.
  const id = board.lines?.find(l => l.body === body)?.id ?? 'piece'

  function visit(b: Body, seed: string, parent?: number[], group?: number) {
    const { at, turn, many = {}, scale, ...shape } = b
    const n = copies(many)
    const pattern = many.along ? { ...many, spots: along(many.along, Math.min(n, repetitions(many))) } : many
    const [center, foot] = 'use' in shape ? [undefined, 0] : bounds(shape)
    for (let i = 0; i < n; i++) {
      const local = placement(b, pattern, i, seed)
      const matrix = parent ? multiply(parent, local) : local
      const copy = group ?? i
      if ('use' in shape) {
        for (const [j, member] of board.makes[shape.use]!.entries()) {
          visit(member, shape.use + '.' + j, matrix, copy)
        }
      } else if (visible(matrix, center!, foot)) {
        things.push({ look: shape, matrix, copy })
      }
    }
  }

  visit(body, id)
  return things
}
