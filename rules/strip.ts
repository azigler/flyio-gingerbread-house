import { CORRECTIONS, place, RULES, stripLocations } from './geometry.ts'
import type { Placement } from './geometry.ts'
import { getPart } from './parts.ts'
import type { Piece, Vec2, Vec3, Why } from './types.ts'

type Member = { piece: Piece; order: Placement }
type Failure = { why: Why; by?: string }

export function stripSize(order: Placement, disabledRule?: number): Vec3 | undefined {
  if (disabledRule !== undefined || order.size === undefined) return undefined
  const part = getPart(order.part)
  if (!part || !CORRECTIONS.stripParts.includes(part.name)) return undefined
  const size = Array.isArray(order.size) ? order.size : part.size.map(value => value * (order.size as number))
  const [min, max] = RULES[11][part.family]
  const width = size[0]!
  if (width / part.size[0] <= max + 1e-7) return undefined
  return [
    width,
    Math.max(part.size[1] * min, Math.min(size[1]!, part.size[1] * max)),
    Math.max(part.size[2] * min, Math.min(size[2]!, part.size[2] * max)),
  ]
}

function memberId(base: string, index: number): string {
  if (index === 0) return base
  const suffix = `.${index}`
  return base.slice(0, 40 - suffix.length) + suffix
}

export function buildStrip(
  order: Placement, size: Vec3, pieces: ReadonlyMap<string, Piece>, available: number, disabledRule?: number,
): Member[] | Failure {
  const part = getPart(order.part)!
  const [, max] = RULES[11][part.family]
  if (order.on !== 'board' && !pieces.has(order.on)) return { why: 'no_parent', by: order.on }
  const count = Math.ceil(size[0] / (part.size[0] * max))
  if (count > available) return { why: 'full' }
  const ids = Array.from({ length: count }, (_, index) => memberId(order.id, index))
  const reserved = new Set(ids)
  for (const piece of pieces.values()) {
    if (reserved.has(piece.id)) return { why: 'id_taken', by: piece.id }
    if (piece.row && reserved.has(piece.row)) return { why: 'id_taken', by: piece.row }
  }
  const memberSize: Vec3 = [size[0] / count, size[1], size[2]]
  let failure: Failure = { why: 'floating', by: order.on }
  for (const variant of stripLocations(order, part, pieces, size[0], memberSize)) {
    const remaining = new Map(pieces)
    const built: Member[] = []
    const angle = ((variant.turn ?? 0) % 360) * Math.PI / 180
    const [x, y] = variant.at ?? [0, 0]
    for (let index = 0; index < ids.length; index++) {
      const distance = (index + 0.5) * memberSize[0] - size[0] / 2
      const at: Vec2 = [x + distance * Math.cos(angle), y - distance * Math.sin(angle)]
      const member = { ...variant, id: ids[index]!, at, size: memberSize, row: order.id }
      const piece = place(member, remaining, disabledRule)
      if ('why' in piece) {
        failure = piece
        break
      }
      remaining.set(piece.id, piece)
      built.push({ piece, order: member })
    }
    if (built.length === count) return built
  }
  return failure
}
