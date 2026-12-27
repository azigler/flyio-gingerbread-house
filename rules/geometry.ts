import { BOARD_RADIUS_CM, PARTS, getPart } from './parts.ts'
import type { Part } from './parts.ts'
import type { Along, Face, Fields, Order, Piece, PlacementNote, Quat, Side, Vec2, Vec3, Why } from './types.ts'

export const RULES = {
  1: { towerAxis: 0.5, radiusMin: 1.05, radiusMax: 1.35, rimSink: 0.5, rimGap: 0.2 },
  2: { penetration: 0.5, thicknessFraction: 0.10 },
  3: { faceGap: 0.3, edgeSlack: 0.5, childMove: 2 },
  4: { sink: 0.3, airGap: 0.2 },
  5: { seam: 0.4, seamCross: 0.6, wallGap: 0.4, overhangMin: 1, overhangMax: 4 },
  6: { proudMin: 0.3, proudMax: 1, edge: 1.5, spacing: 1.5, doorSill: 0.5 },
  7: { chimneySeat: 0.3, chimneyCeiling: 0.3, figureSlope: 35, ridgeRange: 1.5, normalAngle: 5 },
  8: { boardMargin: 1.5 },
  9: { seam: 0.5, eaveHeight: 0.5, fins: 0.3 },
  10: { boundaryTolerance: 1e-7 },
  11: { structure: [0.5, 2], opening: [0.7, 1.5], decoration: [0.6, 1.8], openingHeight: 0.85 },
  12: { uprightAngle: 10, chimneyAngle: 15, facingDot: 0.985 },
} as const

export const CORRECTIONS = {
  rule: 13,
  stripParts: ['fairy lights', 'long drips', 'piped shells', 'red icing'] as readonly string[],
  thickWall: 3,
  claddingRise: 0.5,
  claddingDepth: 1,
  collisionMove: 4,
  boardCollisionParts: ['figure', 'yard', 'lantern'] as readonly string[],
  boardSearchSteps: 24,
  boardFitParts: ['snowy tree', 'pine tree'] as readonly string[],
  wallEdgeParts: ['trim', 'light', 'drip', 'sweet'] as readonly string[],
  roofEndInset: [0.25, 0.5, 1, 1.5, 2, 2.5, 3],
  edgeDrop: [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4],
  ridgeDrop: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4],
  occupiedCornerSnap: 3,
  windowMinimum: 2.5,
  doorMinimumHeight: 4,
  stepReach: 3,
} as const

export type Placement = Required<Pick<Fields, 'part' | 'on'>> &
  Omit<Fields, 'part' | 'on'> & {
    id: string
    row?: string
    preserveHeight?: boolean
    keepWallFront?: boolean
    fitOpening?: boolean
    cladStripe?: boolean
    defaultRowFace?: boolean
    seatSlope?: boolean
    slopeMate?: string
    hangFromEdge?: boolean
    step?: number
    previousFit?: boolean
    flatRound?: boolean
    looseGable?: boolean
    ring?: { fraction: number; drop?: number }
  }
type Failure = { why: Why; by?: string }
type Patch = Pick<Fields, 'at' | 'turn' | 'size' | 'face'>
type Frame = {
  origin: Vec3
  across: Vec3
  up: Vec3
  normal: Vec3
  width: number
  length: number
}
type Basis = [Vec3, Vec3, Vec3]
type Box = { axes: Basis; center: Vec3; half: Vec3; bounds: Vec3 }

const EPS = 1e-7
const UP: Vec3 = [0, 1, 0]
const RIGHT: Vec3 = [1, 0, 0]
const FRONT: Vec3 = [0, 0, 1]
const UNTURNED: Quat = [0, 0, 0, 1]
const radians = Math.PI / 180
const cardinal = 90
const wallSideTurn: Record<Side, number> = { front: 0, left: 90, back: 180, right: 270 }
const wallKinds = new Set<Part['kind']>(['wall', 'gable', 'tower'])
const roofKinds = new Set<Part['kind']>(['roof', 'cone'])

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
]
const length = (a: Vec3) => Math.hypot(...a)
const unit = (a: Vec3): Vec3 => mul(a, 1 / length(a))
const horizontal = (a: Vec3): Vec3 => [a[0], 0, a[2]]
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const beyond = (value: number, low: number, high: number) => value < low - EPS || value > high + EPS
const normTurn = (turn: number) => ((turn + 180) % 360 + 360) % 360 - 180

function axisAngle(axis: Vec3, degrees: number): Quat {
  const half = normTurn(degrees) * radians / 2
  return [...mul(axis, Math.sin(half)), Math.cos(half)]
}

function rotate(q: Quat, v: Vec3): Vec3 {
  const parts: Vec3 = [q[0], q[1], q[2]]
  const tangent = mul(cross(parts, v), 2)
  return add(v, add(mul(tangent, q[3]), cross(parts, tangent)))
}

function multiply(a: Quat, b: Quat): Quat {
  const av: Vec3 = [a[0], a[1], a[2]]
  const bv: Vec3 = [b[0], b[1], b[2]]
  return [...add(add(mul(bv, a[3]), mul(av, b[3])), cross(av, bv)), a[3] * b[3] - dot(av, bv)]
}

function fromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  const trace = x[0] + y[1] + z[2]
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1)
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]
  }
  if (x[0] >= y[1] && x[0] >= z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2])
    return [s / 4, (x[1] + y[0]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]
  }
  if (y[1] >= z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2])
    return [(x[1] + y[0]) / s, s / 4, (y[2] + z[1]) / s, (z[0] - x[2]) / s]
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1])
  return [(z[0] + x[2]) / s, (y[2] + z[1]) / s, s / 4, (x[1] - y[0]) / s]
}

function axes(quat: Quat): Basis {
  if (quat[3] === 1 && quat[0] === 0 && quat[1] === 0 && quat[2] === 0) return [RIGHT, UP, FRONT]
  return [rotate(quat, RIGHT), rotate(quat, UP), rotate(quat, FRONT)]
}

function direction(v: Vec3): Side {
  if (Math.abs(v[0]) > Math.abs(v[2]) + EPS) return v[0] < 0 ? 'left' : 'right'
  return v[2] < 0 ? 'back' : 'front'
}

function sideOf(piece: Piece, parent: Piece | undefined, normal?: Vec3): Side {
  if (normal && length(horizontal(normal)) > EPS) return direction(normal)
  return parent?.side ?? direction(piece.pos)
}

function isWall(piece: Piece): boolean {
  const p = partOf(piece)
  return p !== undefined && wallKinds.has(p.kind)
}

function isPlanarWall(piece: Piece): boolean {
  const kind = partOf(piece)?.kind
  return kind === 'wall' || kind === 'gable'
}

function isSlope(piece: Piece): boolean {
  return partOf(piece)?.kind === 'roof'
}

function partOf(piece: Piece): Part | undefined {
  return Object.hasOwn(PARTS, piece.part) ? PARTS[piece.part] : getPart(piece.part)
}

/** A gable shares an eave with the walls beside it. The cap takes the remaining 3/7. */
export function eaveHeight(piece: Piece): number {
  return partOf(piece)?.kind === 'gable' ? piece.size[1] * 4 / 7 : piece.size[1]
}

export function matchEave(piece: Piece, high: number): Piece {
  const ratio = partOf(piece)?.kind === 'gable' ? 7 / 4 : 1
  return { ...piece, size: [piece.size[0], high * ratio, piece.size[2]] }
}

function corners(wall: Piece): [Vec3, Vec3] {
  const half = mul(axes(wall.quat)[0], wall.size[0] / 2)
  return [sub(wall.pos, half), add(wall.pos, half)]
}

function wallsJoin(a: Piece, b: Piece): boolean {
  if (Math.abs(dot(axes(a.quat)[2], axes(b.quat)[2])) > 0.1) return false
  const [al, ar] = corners(a)
  const [bl, br] = corners(b)
  const seam = Math.min(length(sub(al, bl)), length(sub(al, br)), length(sub(ar, bl)), length(sub(ar, br)))
  return seam <= RULES[9].seam + 0.1 + EPS
}

/** Planar board walls joined by their actual corners. */
export function joinedWalls(wall: Piece, pieces: ReadonlyMap<string, Piece>): string[] {
  if (!isPlanarWall(wall) || wall.on !== 'board') return []
  const remaining = [...pieces.values()].filter(piece =>
    piece.id !== wall.id && piece.on === 'board' && isPlanarWall(piece))
  const component = [wall]
  const seen = new Set([wall.id])
  for (const from of component) {
    for (const other of remaining) {
      if (seen.has(other.id) || !wallsJoin(from, other)) continue
      seen.add(other.id)
      component.push(other)
    }
  }
  return component.slice(1).map(piece => piece.id)
}

function pieceDimensions(part: Part, size: Fields['size']): Vec3 {
  if (Array.isArray(size)) return [...size]
  const factor = size ?? 1
  return mul(part.size, factor)
}

function scaleLimited(part: Part, on: string): boolean {
  return !roofKinds.has(part.kind) && !(wallKinds.has(part.kind) && on === 'board')
}

/** Compare with the order before any correction. A strip keeps its full width across several pieces. */
export function placementNote(piece: Piece, size: Fields['size'], unchanged: boolean): PlacementNote | undefined {
  const part = getPart(piece.part)!
  if (size !== undefined) {
    const wanted = pieceDimensions(part, size)
    let limited = false
    for (const [axis, actual] of piece.size.entries()) {
      if (axis === 0 && piece.row === piece.id) continue
      if (axis === 2 && part.family === 'opening') continue
      const asked = wanted[axis]!
      if (actual >= asked * .85 && !(unchanged && actual + EPS < asked)) continue
      const maximum = part.size[axis]! * RULES[11][part.family][1]
      if (!scaleLimited(part, piece.on) || actual + EPS < maximum) return { part: part.name, why: 'room' }
      limited = true
    }
    if (limited) return { part: part.name, why: 'limit' }
  }
  if (unchanged) return { part: part.name, why: 'unchanged' }
}

function planWall(
  order: Placement, size: Vec3, pieces: ReadonlyMap<string, Piece>, snap: boolean, avoidOtherRuns: boolean,
): Piece {
  const [x, back] = order.at ?? [0, 0]
  let pos: Vec3 = [x, 0, -back]
  const turn = order.turn ?? 0
  const sideHint = order.face !== undefined && order.face !== 'top' && Math.abs(normTurn(turn)) <= 15
    ? wallSideTurn[order.face] : turn
  let heading = snap ? Math.round(sideHint / cardinal) * cardinal : turn
  const walls = snap ? [...pieces.values()].filter(candidate =>
    candidate.id !== order.id && isPlanarWall(candidate)) : []
  if (snap) {
    const [along, , out] = axes(axisAngle(UP, -heading))
    for (const candidate of walls) {
      if (candidate.on !== 'board') continue
      if (dot(out, axes(candidate.quat)[2]) < 0.98) continue
      const offset = sub(candidate.pos, pos)
      const ahead = dot(offset, out)
      if (ahead >= 4 && ahead <= 42 && Math.abs(dot(offset, along)) <= 7) {
        if (avoidOtherRuns && walls.some(other => {
          if (other.on !== 'board' || dot(out, axes(other.quat)[2]) > -0.98) return false
          const relative = sub(other.pos, pos)
          const between = dot(relative, out)
          return between > EPS && between < ahead - EPS && Math.abs(dot(relative, along)) <= other.size[0] / 2
        })) continue
        heading += 180
        break
      }
    }
  }
  const quat = axisAngle(UP, -heading)
  const [across, , normal] = axes(quat)
  const side = direction(normal)
  const result: Piece = { id: order.id, part: order.part, on: 'board', face: 'top', pos, quat, size, side }
  if (!snap) return result

  // Locate real nearby corners before matching length and height. Parallel walls can
  // share a run, but a visitor can also build an unconnected second house.
  const joinSearch = 9
  const joins: { candidate: Piece; end: number; normal: number; along: number; error: number }[] = []
  let parallel: Piece | undefined
  let parallelDistance = Infinity
  for (const candidate of walls) {
    if (Math.abs(candidate.pos[1]) > EPS) continue
    const [candidateAcross, , candidateNormal] = axes(candidate.quat)
    const alignment = dot(normal, candidateNormal)
    if (alignment < -0.98) {
      const offset = sub(candidate.pos, pos)
      const distance = Math.abs(dot(offset, normal))
      if (distance >= 4 && distance < parallelDistance && Math.abs(dot(offset, across)) <= joinSearch) {
        parallel = candidate
        parallelDistance = distance
      }
    }
    if (Math.abs(alignment) > 0.1) continue
    for (const end of [-1, 1]) {
      const wanted = add(pos, mul(across, end * size[0] / 2))
      for (const otherEnd of [-1, 1]) {
        const corner = add(candidate.pos, mul(candidateAcross, otherEnd * candidate.size[0] / 2))
        const error = length(sub(corner, wanted))
        if (error <= joinSearch) {
          if (avoidOtherRuns && error > CORRECTIONS.occupiedCornerSnap && walls.some(other =>
            other.on === 'board' && Math.abs(dot(candidateNormal, axes(other.quat)[2])) <= 0.1
            && corners(other).some(end => length(sub(end, corner)) <= RULES[9].seam + 0.1 + EPS))) continue
          joins.push({ candidate, end, normal: dot(corner, normal), along: dot(corner, across), error })
        }
      }
    }
  }

  joins.sort((a, b) => a.error - b.error)
  const near = joins[0]
  let width = size[0]
  let eave = eaveHeight(result)
  if (near) {
    const far = joins.find(join => join.end !== near.end && join.candidate !== near.candidate)
    const center = far ? (near.along + far.along) / 2 : near.along - near.end * width / 2
    width = far ? Math.abs(far.along - near.along) : width
    pos = add(mul(across, center), mul(normal, far ? (near.normal + far.normal) / 2 : near.normal))
    if (!order.preserveHeight) eave = eaveHeight(near.candidate)
  } else if (parallel) {
    pos = add(mul(across, dot(parallel.pos, across)), mul(normal, dot(pos, normal)))
    width = parallel.size[0]
    if (!order.preserveHeight) eave = eaveHeight(parallel)
  }
  const high = getPart(order.part)?.kind === 'gable' ? eave * 7 / 4 : eave
  if (order.keepWallFront) {
    const oldDepth = getPart(order.part)!.size[2]
    pos = sub(pos, mul(normal, (size[2] - oldDepth) / 2))
  }
  return { ...result, pos, size: [width, high, size[2]] }
}

function roofRidge(piece: Piece): Vec3 {
  const [, uphill, normal] = axes(piece.quat)
  return add(piece.pos, add(mul(uphill, piece.size[1]), mul(normal, piece.size[2] / 2)))
}

/** Roofs which used a wall to fit the eave, gable or opposing ridge. */
export function relatedRoofs(wall: Piece, pieces: ReadonlyMap<string, Piece>): string[] {
  if (!isPlanarWall(wall)) return []
  const roofs = [...pieces.values()].filter(roof => {
    const support = pieces.get(roof.on)
    return isSlope(roof) && support !== undefined && isPlanarWall(support)
  })
  const affected = roofs.filter(roof => {
    if (roof.on === wall.id) return true
    const [across, along] = axes(roof.quat)
    const offset = horizontal(sub(wall.pos, roof.pos))
    const run = unit(horizontal(along))
    return Math.abs(dot(offset, across)) <= roof.size[0] / 2 + 2
      && !beyond(dot(offset, run), -2, length(horizontal(mul(along, roof.size[1]))) + 2)
  })
  return roofs.filter(roof => affected.includes(roof) || affected.some(other =>
    length(sub(roofRidge(roof), roofRidge(other))) <= RULES[5].seam + EPS)).map(roof => roof.id)
}

function supportingWall(order: Placement, named: Piece | undefined, pieces: ReadonlyMap<string, Piece>): Piece | undefined {
  if (named && isWall(named)) return named
  if (named && roofKinds.has(partOf(named)?.kind ?? 'yard')) return undefined
  const at = order.at ?? [0, 0]
  const center = named ? add(named.pos, [at[0], 0, -at[1]]) : [at[0], 0, -at[1]] as Vec3
  const wantCone = getPart(order.part)?.kind === 'cone'
  const facing = rotate(axisAngle(UP, -(order.turn ?? 0)), FRONT)
  let best: Piece | undefined
  let score = Infinity
  for (const piece of pieces.values()) {
    if (piece.id === order.id || !isWall(piece)) continue
    if (wantCone !== (partOf(piece)?.kind === 'tower')) continue
    const distance = length(horizontal(sub(center, piece.pos)))
    const fit = distance - 2 * dot(facing, rotate(piece.quat, FRONT))
    if (distance <= 20 && fit < score) {
      score = fit
      best = piece
    }
  }
  return best
}

function planCone(order: Placement, parent: Piece, size: Vec3, snap: boolean): Piece {
  const { towerAxis, radiusMin, radiusMax } = RULES[1]
  const [x, back] = order.at ?? [0, 0]
  const offset: Vec3 = [x, 0, -back]
  const axis = snap && length(offset) > towerAxis ? [0, 0, 0] as Vec3 : offset
  const diameter = Math.min(parent.size[0], parent.size[2])
  const requested = snap && order.size === undefined
    ? diameter * (radiusMin + radiusMax) / 2 : (size[0] + size[2]) / 2
  const roofWidth = snap ? clamp(requested, diameter * radiusMin, diameter * radiusMax) : requested
  return {
    id: order.id, part: order.part, on: parent.id, face: 'top', side: parent.side,
    pos: add(parent.pos, add(axis, [0, parent.size[1], 0])),
    quat: axisAngle(UP, -(order.turn ?? 0)), size: [roofWidth, size[1], roofWidth],
  }
}

function gableSlope(order: Placement, parent: Piece, size: Vec3, pieces: ReadonlyMap<string, Piece>): {
  across: Vec3; outward: Vec3; wall: Vec3; ridge: Vec3; width: number
} {
  const [gableAcross, , gableFront] = axes(parent.quat)
  const side = order.at?.[0] ?? 0
  const heading = dot(rotate(axisAngle(UP, -(order.turn ?? 0)), FRONT), gableAcross)
  const prior = [...pieces.values()].find(piece => piece.id !== order.id && piece.on === parent.id && isSlope(piece))
  const choice = Math.abs(side) > EPS ? Math.sign(side)
    : Math.abs(heading) > 0.5 ? Math.sign(heading)
    : prior ? -Math.sign(dot(axes(prior.quat)[2], gableAcross)) : -1
  const outward = mul(gableAcross, choice)
  const across = cross(UP, outward)
  const half = parent.size[0] / 2
  let width = size[0]
  let center = sub(parent.pos, mul(gableFront, Math.max(0, width / 2 - 2.5)))
  const opposite = [...pieces.values()].find(piece => piece.id !== parent.id
    && partOf(piece)?.kind === 'gable' && dot(axes(piece.quat)[2], gableFront) < -0.98
    && Math.abs(dot(sub(piece.pos, parent.pos), gableAcross)) <= 4
    && dot(sub(piece.pos, parent.pos), gableFront) < -4)
  if (opposite) {
    width = length(horizontal(sub(parent.pos, opposite.pos))) + 5
    center = mul(add(parent.pos, opposite.pos), 0.5)
  }
  return {
    across, outward, width,
    wall: add(center, mul(outward, half)),
    ridge: add(center, [0, parent.size[1] + size[2], 0]),
  }
}

function planSlope(order: Placement, parent: Piece, size: Vec3, pieces: ReadonlyMap<string, Piece>, snap: boolean): Piece {
  const [parentAcross, , parentNormal] = axes(parent.quat)
  const gable = snap && partOf(parent)?.kind === 'gable' ? gableSlope(order, parent, size, pieces) : undefined
  const across = gable?.across ?? parentAcross
  const outward = gable?.outward ?? unit(horizontal(parentNormal))
  const wallTop = parent.pos[1] + eaveHeight(parent)
  const depth = gable ? 0 : parent.size[2] / 2
  const overhang = (RULES[5].overhangMin + RULES[5].overhangMax) / 2
  const thickness = size[2]
  const edge = add(gable?.wall ?? parent.pos, mul(outward, depth + overhang))
  const result = { id: order.id, part: order.part, on: parent.id, face: 'top' as const, side: direction(outward) }
  if (!snap) {
    const [drift, rise] = order.at ?? [0, 0]
    return {
      ...result, pos: add(add(edge, mul(across, drift)), [0, wallTop + rise - parent.pos[1], 0]),
      quat: multiply(parent.quat, axisAngle(RIGHT, -(order.turn ?? 0))), size,
    }
  }
  const targetHalfSpan = clamp(size[1] * Math.SQRT1_2 - overhang, 4, 20)
  let ridge = gable?.ridge ?? add(parent.pos, mul(outward, -targetHalfSpan))
  if (!gable) ridge[1] = wallTop + targetHalfSpan * Math.tan(35 * radians) + thickness
  let width = gable?.width ?? parent.size[0] + 2 * overhang
  let opposite: Piece | undefined
  let oppositeDistance = Infinity
  let crossWall: Piece | undefined
  let crossError = Infinity
  let paired: Piece | undefined
  for (const piece of pieces.values()) {
    if (piece.id === parent.id || piece.id === order.id) continue
    const relative = sub(piece.pos, parent.pos)
    if (!gable && isPlanarWall(piece)) {
      const [, , normal] = axes(piece.quat)
      const facing = dot(normal, outward)
      if (facing < -0.98) {
        const span = -dot(relative, outward)
        if (span > 3 && span < oppositeDistance && Math.abs(dot(relative, across)) < parent.size[0] / 2 + 2) {
          opposite = piece
          oppositeDistance = span
        }
      } else if (Math.abs(facing) < 0.1) {
        const inset = -dot(relative, outward)
        const error = Math.abs(Math.abs(dot(relative, across)) - parent.size[0] / 2)
          + Math.abs(inset - piece.size[0] / 2)
        if (inset > 2 && error < crossError && error <= 6) {
          crossWall = piece
          crossError = error
        }
      }
    }
    const support = pieces.get(piece.on)
    const inwardRun = -dot(relative, outward)
    if (isSlope(piece) && support && isPlanarWall(support) && piece.side === direction(mul(outward, -1))
        && Math.abs(dot(relative, across)) < parent.size[0] / 2 + 2
        && inwardRun > 0 && inwardRun < 45) paired = piece
  }

  if (opposite) {
    ridge = mul(add(parent.pos, opposite.pos), 0.5)
    ridge[1] = Math.max(wallTop, opposite.pos[1] + eaveHeight(opposite))
      + oppositeDistance / 2 * Math.tan(35 * radians) + thickness
    width = (parent.size[0] + opposite.size[0]) / 2 + 2 * overhang
  }
  if (crossWall) {
    if (!opposite) {
      const inset = -dot(sub(crossWall.pos, parent.pos), outward)
      ridge = add(parent.pos, mul(outward, -inset))
      ridge[1] = wallTop + inset * Math.tan(35 * radians) + thickness
    }
    if (partOf(crossWall)?.kind === 'gable') {
      ridge[1] = Math.max(wallTop + 1, crossWall.pos[1] + crossWall.size[1] + thickness)
    }
  }
  if (paired && (!opposite || paired.on === opposite.id)) {
    ridge = roofRidge(paired)
    width = paired.size[0]
  } else if (!order.previousFit) {
    // Expose the stepped biscuit's full depth as a ledge. A normal gable
    // keeps its overhang. The other roof half inherits this ridge and width.
    let left = -width / 2
    let right = width / 2
    for (const wall of pieces.values()) {
      if (wall.part !== 'stepped front' || (wall !== parent && !wallsJoin(parent, wall))) continue
      const outwardAlongRidge = dot(axes(wall.quat)[2], across)
      if (Math.abs(outwardAlongRidge) < 0.98) continue
      const inner = dot(sub(wall.pos, ridge), across) - outwardAlongRidge * wall.size[2] / 2
      if (outwardAlongRidge > 0) right = Math.min(right, inner)
      else left = Math.max(left, inner)
    }
    if (right - left > EPS && right - left < width - EPS) {
      ridge = add(ridge, mul(across, (left + right) / 2))
      width = right - left
    }
  }

  // The upper faces meet at the ridge. Solve against the underside at the
  // wall line so the 3D biscuit thickness doesn't raise it off the wall.
  const outerRun = Math.max(overhang + 2, -dot(sub(ridge, edge), outward))
  const wallRun = outerRun - overhang
  const rise = Math.max(0.1, ridge[1] - wallTop)
  let pitch = Math.atan2(Math.max(0.1, rise - thickness), wallRun)
  for (let i = 0; i < 5; i++) {
    pitch = Math.atan2(Math.max(0.1, rise - thickness / Math.cos(pitch)), wallRun)
  }
  const uphill = add(mul(outward, -Math.cos(pitch)), mul(UP, Math.sin(pitch)))
  const normal = add(mul(outward, Math.sin(pitch)), mul(UP, Math.cos(pitch)))
  const lengthOnSlope = outerRun / Math.cos(pitch)
  const foot = sub(ridge, add(mul(uphill, lengthOnSlope), mul(normal, thickness / 2)))
  const quat = fromAxes(across, uphill, normal)
  return { ...result, pos: foot, quat, size: [width, lengthOnSlope, thickness] }
}

function planCladding(order: Placement, parent: Piece, size: Vec3): Piece {
  // Roof panels may also be thin stripes laid on top of a supporting slope.
  // Both shapes share axes, so the contact is flush across the entire stripe.
  const width = Math.min(size[0], parent.size[0])
  const rise = Math.min(size[1], parent.size[1])
  const [x, y, z] = axes(parent.quat)
  const [atX, atY] = order.at ?? [0, (parent.size[1] - rise) / 2]
  const along = clamp(atX, (width - parent.size[0]) / 2, (parent.size[0] - width) / 2)
  const up = clamp(atY, 0, parent.size[1] - rise)
  const lift = (parent.size[2] + size[2]) / 2
  const pos = add(parent.pos, add(add(mul(x, along), mul(y, up)), mul(z, lift)))
  return {
    id: order.id, part: order.part, on: parent.id, face: 'top', side: parent.side,
    pos, quat: parent.quat, size: [width, rise, size[2]],
  }
}

const TOWER_WAIST = 0.86
const bands: readonly string[] = ['piped shells', 'red icing']

export function roundBody(parent: Piece): boolean {
  return parent.part === 'round tower' || parent.part === 'waffle cone'
}

function radiusAt(parent: Piece, height: number): number {
  const radius = parent.size[0] / 2
  const up = height / parent.size[1]
  if (parent.part === 'waffle cone') return radius * (1 - up)
  // The baked tower is slimmer between its foot and its collar.
  return up > 0.06 && up < 0.92 ? radius * TOWER_WAIST : radius
}

// Across is arc length on this parallel. A ring keeps its angles on resize.
function roundFrame(parent: Piece, face: Side, order: Placement): Frame {
  const [across, height] = order.at ?? [0, 0]
  const h = parent.size[1]
  const up = order.ring?.drop === undefined ? clamp(height, 0, h) : Math.max(0, h - order.ring.drop)
  const radius = radiusAt(parent, up)
  const angle = order.ring ? order.ring.fraction * 2 * Math.PI : across / Math.max(radius, EPS)
  const yaw = multiply(parent.quat, axisAngle(UP, angle / radians - wallSideTurn[face]))
  const [tangent, axis, radial] = axes(yaw)
  const slope = parent.part === 'waffle cone' ? parent.size[0] / (2 * h) : 0
  const normal = unit(add(radial, mul(axis, slope)))
  return {
    origin: add(parent.pos, add(mul(axis, up), mul(radial, radius))),
    across: tangent, up: cross(normal, tangent), normal, width: 2 * Math.PI * radius, length: h,
  }
}

/** Invert the round seat for Santa. A hanging drip touches at its upper edge. */
export function roundAt(parent: Piece, piece: Piece): Vec2 {
  const frame = frameOf(parent, piece.face)
  if (piece.face === 'top') {
    if (parent.part === 'waffle cone') return [0, 0]
    const foot = sub(piece.pos, frame.origin)
    return [dot(foot, frame.across), dot(foot, frame.up)]
  }
  const [, up, front] = axes(piece.quat)
  let back = sub(sub(piece.pos, parent.pos), mul(front, piece.size[2] / 2))
  if (piece.part === 'long drips' && back[1] < -EPS) back = add(back, mul(up, piece.size[1]))
  const height = dot(back, frame.up)
  const angle = Math.atan2(dot(back, frame.across), dot(back, frame.normal))
  return [angle * radiusAt(parent, height), height]
}

function frameOf(parent: Piece, face: Face): Frame {
  const [x, y, z] = axes(parent.quat)
  const [w, h, d] = parent.size
  if (face === 'top' && isSlope(parent)) {
    return { origin: add(parent.pos, mul(z, d / 2)), across: x, up: y, normal: z, width: w, length: h }
  }
  if (face === 'top') {
    return { origin: add(parent.pos, mul(y, h)), across: x, up: mul(z, -1), normal: y, width: w, length: d }
  }
  if (face === 'left') {
    return { origin: add(parent.pos, mul(x, -w / 2)), across: z, up: y, normal: mul(x, -1), width: d, length: h }
  }
  if (face === 'right') {
    return { origin: add(parent.pos, mul(x, w / 2)), across: mul(z, -1), up: y, normal: x, width: d, length: h }
  }
  if (face === 'back') {
    return { origin: add(parent.pos, mul(z, -d / 2)), across: mul(x, -1), up: y, normal: mul(z, -1), width: w, length: h }
  }
  return { origin: add(parent.pos, mul(z, d / 2)), across: x, up: y, normal: z, width: w, length: h }
}

// These ledges follow the stepped front's painted outline.
function stepLedges(parent: Piece): [left: number, right: number, height: number][] {
  const [width, height] = parent.size
  const eave = eaveHeight(parent)
  const middle = (eave + height) / 2
  return [
    [-width / 2, -width / 3.2, eave], [-width / 3.2, -width / 7, middle],
    [-width / 7, width / 7, height],
    [width / 7, width / 3.2, middle], [width / 3.2, width / 2, eave],
  ]
}

function nearestStep(parent: Piece, [x, y]: Vec2, row = false): number {
  let closest = -1
  let distance = Infinity
  for (const [index, [left, right, height]] of stepLedges(parent).entries()) {
    const error = Math.hypot(x - (row ? (left + right) / 2 : clamp(x, left, right)), y - height)
    if (error < distance) {
      distance = error
      closest = index
    }
  }
  return closest
}

/** Seat a horizontal row on one ledge, keeping the order and spacing of its sweets. */
export function seatStepRow(candidates: Placement[], pieces: ReadonlyMap<string, Piece>): Placement[] {
  const first = candidates[0]
  const last = candidates.at(-1)
  const parent = first && pieces.get(first.on)
  if (!first?.at || !last?.at || parent?.part !== 'stepped front'
      || (first.face !== 'front' && !first.defaultRowFace)) return candidates
  const [ax, ay] = first.at
  const [bx, by] = last.at
  if (Math.abs(ay - by) > EPS || ay < eaveHeight(parent) - CORRECTIONS.stepReach
      || Math.abs((ax + bx) / 2) > parent.size[0] / 2
      || candidates.some(candidate => getPart(candidate.part)?.kind !== 'sweet')) return candidates
  const step = nearestStep(parent, [(ax + bx) / 2, ay], true)
  const [left, right] = stepLedges(parent)[step]!
  const available = right - left
  const sizes = candidates.map(candidate => fitSize(getPart(candidate.part)!, candidate))
  const minWidths = candidates.map(candidate => getPart(candidate.part)!.size[0] * RULES[11].decoration[0])
  const minWidth = Math.max(...minWidths)
  const width = Math.min(available / candidates.length, Math.max(...sizes.map(size => size[0])))
  if (width < minWidth - EPS) return candidates
  const spacing = Math.max(width, Math.min(
    Math.abs(bx - ax) / Math.max(1, candidates.length - 1),
    (available - width) / Math.max(1, candidates.length - 1),
  ))
  const span = spacing * (candidates.length - 1)
  const center = clamp((ax + bx) / 2, left + (span + width) / 2, right - (span + width) / 2)
  return candidates.map((candidate, index) => {
    const size = sizes[index]!
    const scale = Math.min(1, width / size[0])
    const part = getPart(candidate.part)!
    return {
      ...candidate, face: 'front', step, turn: 0,
      at: [center + (bx < ax ? -1 : 1) * (index * spacing - span / 2), ay],
      size: size.map((value, axis) => Math.max(value * scale, part.size[axis]! * RULES[11].decoration[0])) as Vec3,
    }
  })
}

function opposingSlopes(a: Piece, b: Piece): boolean {
  const [, , normalA] = axes(a.quat)
  const [, , normalB] = axes(b.quat)
  return a.id !== b.id && isSlope(b)
    && dot(unit(horizontal(normalA)), unit(horizontal(normalB))) < -0.98
    && length(sub(roofRidge(a), roofRidge(b))) <= RULES[5].seam + EPS
}

function slopeHeight(point: Vec3, frame: Frame): number | undefined {
  if (frame.normal[1] <= EPS) return undefined
  const y = point[1] - dot(sub(point, frame.origin), frame.normal) / frame.normal[1]
  const relative = sub([point[0], y, point[2]], frame.origin)
  if (Math.abs(dot(relative, frame.across)) > frame.width / 2 + EPS
      || beyond(dot(relative, frame.up), 0, frame.length)) return undefined
  return y
}

function seatOnSlopes(piece: Piece, parent: Piece, mate: Piece | undefined, chimney: boolean): number | undefined {
  const frame = frameOf(parent, 'top')
  const other = mate && opposingSlopes(parent, mate) ? frameOf(mate, 'top') : undefined
  const [right, , front] = axes(piece.quat)
  // A sample at the centre as well as the corners keeps detached slabs from
  // bracketing an unsupported foot. The surface on either side closes the seam.
  const points: Vec2[] = [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]]
  let low = Infinity
  for (const [x, z] of points) {
    const point = add(piece.pos, add(mul(right, x * piece.size[0] / 2), mul(front, z * piece.size[2] / 2)))
    const h = slopeHeight(point, frame) ?? (other && slopeHeight(point, other))
    if (h === undefined) return undefined
    low = Math.min(low, h)
  }
  return low - (chimney ? Math.min(RULES[7].chimneySeat, parent.size[2] / 2) : 0)
}

function genericPlacement(order: Placement, part: Part, parent: Piece | undefined, size: Vec3, disabledRule?: number): Piece {
  const face = order.face ?? (parent && part.wallMounted ? 'front' : 'top')
  const turn = order.turn ?? 0
  const base = { id: order.id, part: order.part, on: order.on, face, size }
  if (!parent) {
    const [x, back] = order.at ?? [0, 0]
    const pos: Vec3 = [x, 0, -back]
    const quat = turn ? axisAngle(UP, -turn) : UNTURNED
    return { ...base, pos, quat, side: direction(pos) }
  }
  const round = !order.flatRound && roundBody(parent)
  const curved = round && face !== 'top'
  const frame = curved ? roundFrame(parent, face, order) : frameOf(parent, face)
  const isRoofTop = face === 'top' && isSlope(parent)
  const [across, up] = order.at ?? [0, isRoofTop ? frame.length / 2 : 0]
  const anchor = curved || (round && parent.part === 'waffle cone') ? frame.origin
    : add(frame.origin, add(mul(frame.across, across), mul(frame.up, up)))
  const ridgeSweet = isRoofTop && part.kind === 'sweet' && Math.abs(up - frame.length) <= EPS
  const outward = frame.normal
  let pos = anchor
  let quat: Quat

  const step = order.step === undefined || parent.part !== 'stepped front' || face !== 'front'
    || part.kind !== 'sweet' ? undefined : stepLedges(parent)[order.step]
  if (step) {
    // Put the centre of the foot on the front edge of the ledge. The
    // candy may overhang the thin biscuit, but still touches the ledge.
    pos = add(anchor, mul(frame.up, step[2] - up))
    quat = parent.quat
  } else if (face === 'top' && (!isRoofTop || part.gravity || part.kind === 'chimney' || ridgeSweet)) {
    const [parentRight] = axes(parent.quat)
    const levelRight = unit(horizontal(parentRight))
    const facing = cross(levelRight, UP)
    quat = multiply(fromAxes(levelRight, UP, facing), axisAngle(UP, -turn))
    if (isRoofTop && !ridgeSweet) {
      const [right, , front] = axes(quat)
      const spread = Math.abs(dot(right, outward)) * size[0] / 2 + Math.abs(dot(front, outward)) * size[2] / 2
      const extraSink = part.kind === 'chimney' && disabledRule !== 7 ? RULES[7].chimneySeat : 0
      pos = add(anchor, mul(UP, -(spread + extraSink) / outward[1]))
    }
  } else if (isRoofTop) {
    quat = multiply(fromAxes(frame.across, outward, mul(frame.up, -1)), axisAngle(UP, -turn))
  } else if (!curved && part.gravity && !part.wallMounted) {
    const front = unit(horizontal(frame.normal))
    quat = multiply(fromAxes(cross(UP, front), UP, front), axisAngle(UP, -turn))
    pos = add(anchor, mul(outward, size[2] / 2))
    if (order.hangFromEdge) pos = sub(pos, mul(UP, size[1]))
  } else {
    quat = multiply(fromAxes(frame.across, frame.up, outward), axisAngle(FRONT, -turn))
    const proud = clamp(size[2] / 2, RULES[6].proudMin, RULES[6].proudMax)
    pos = add(anchor, mul(outward, part.family === 'opening' ? proud - size[2] / 2 : size[2] / 2))
    if (curved && order.hangFromEdge) pos = sub(pos, mul(rotate(quat, UP), size[1]))
  }

  const piece: Piece = { ...base, pos, quat, side: parent.side }
  return { ...piece, side: sideOf(piece, parent, face !== 'top' ? outward : undefined) }
}

type Planned = { part: Part; piece: Piece; parent?: Piece }

function plan(order: Placement, pieces: ReadonlyMap<string, Piece>, disabledRule?: number): Planned | Failure {
  const part = Object.hasOwn(PARTS, order.part) ? PARTS[order.part] : getPart(order.part)
  if (!part) return { why: 'no_such_part' }
  let parent = order.on === 'board' ? undefined : pieces.get(order.on)
  if (order.on !== 'board' && !parent) return { why: 'no_parent', by: order.on }
  let size = pieceDimensions(part, order.size)
  const structural = wallKinds.has(part.kind) || roofKinds.has(part.kind)
  if (structural) {
    // The proposed dimensions for structure are hints, including a zero
    // thickness in some model orders. A physical biscuit still has a foot.
    size = [
      size[0] > EPS ? size[0] : part.size[0],
      size[1] > EPS ? size[1] : part.size[1],
      size[2] > EPS ? size[2] : part.size[2],
    ]
  }
  if (size.some(value => !Number.isFinite(value) || value <= EPS || value > 1000)) return { why: 'too_big' }
  let piece: Piece
  if (roofKinds.has(part.kind)) {
    // Older prompt examples encoded a roof as [ridge, thickness, slope].
    if (part.kind === 'roof' && size[1] <= 4 && size[2] > 4) size = [size[0], size[2], size[1]]
    if (parent && roofKinds.has(partOf(parent)?.kind ?? 'yard')) {
      const wide = size[0] >= parent.size[0] / 2
      const stripe = order.cladStripe && size[1] <= parent.size[1] * CORRECTIONS.claddingRise
      if (part.kind !== 'roof' || !isSlope(parent) || !Array.isArray(order.size)
          || size[2] > CORRECTIONS.claddingDepth || (wide && !stripe)) return { why: 'wrong_roof', by: parent.id }
      piece = planCladding(order, parent, size)
    } else {
      parent = supportingWall(order, parent, pieces)
      if (!parent) return { why: 'no_parent', by: order.on }
      const tower = partOf(parent)?.kind === 'tower'
      if ((part.kind === 'cone') !== tower && disabledRule !== 1) return { why: 'wrong_roof', by: parent.id }
      if (tower || part.kind === 'cone') {
        piece = planCone(order, parent, size, disabledRule !== 1)
      } else {
        if (disabledRule !== 5) size[2] = clamp(size[2], 0.5, 2)
        piece = planSlope(order, parent, size, pieces, disabledRule !== 5)
      }
    }
  } else if (!parent && isPlanarWallPart(part)) {
    if (disabledRule !== 9 && !order.keepWallFront && size[2] > CORRECTIONS.thickWall) size[2] = part.size[2]
    piece = planWall(order, size, pieces, disabledRule !== 9, disabledRule !== CORRECTIONS.rule)
  } else if (!parent && part.kind === 'tower') {
    const diameter = (size[0] + size[2]) / 2
    piece = genericPlacement({ ...order, face: 'top' }, part, undefined, [diameter, size[1], diameter], disabledRule)
  } else {
    piece = genericPlacement(order, part, parent, size, disabledRule)
    if (order.seatSlope && parent && piece.face === 'top' && isSlope(parent)) {
      const mate = order.slopeMate === undefined ? undefined : pieces.get(order.slopeMate)
      const y = seatOnSlopes(piece, parent, mate, part.kind === 'chimney')
      if (y === undefined) return { why: 'floating', by: parent.id }
      piece.pos[1] = y
    }
  }
  piece.part = part.name
  piece.pos = piece.pos.map(nonzero) as Vec3
  piece.quat = piece.quat.map(nonzero) as Quat
  if (order.material !== undefined) piece.material = order.material
  if (order.row !== undefined) piece.row = order.row
  return { part, piece, parent }
}

function nonzero(number: number): number {
  return Math.abs(number) <= EPS ? 0 : number
}

function isPlanarWallPart(part: Part): boolean {
  return part.kind === 'wall' || part.kind === 'gable'
}

const cachedBoxes = new WeakMap<Piece, Box>()

function boxOf(piece: Piece): Box {
  const cached = cachedBoxes.get(piece)
  if (cached) return cached
  const basis = axes(piece.quat)
  const half = mul(piece.size, 0.5)
  const center = add(piece.pos, mul(basis[1], half[1]))
  const bounds: Vec3 = [0, 0, 0]
  for (const i of [0, 1, 2] as const) {
    bounds[i] = Math.abs(basis[0][i]) * half[0]
      + Math.abs(basis[1][i]) * half[1] + Math.abs(basis[2][i]) * half[2]
  }
  const box = { axes: basis, center, half, bounds }
  cachedBoxes.set(piece, box)
  return box
}

function radiusOn(box: Box, axis: Vec3): number {
  return Math.abs(dot(box.axes[0], axis)) * box.half[0]
    + Math.abs(dot(box.axes[1], axis)) * box.half[1]
    + Math.abs(dot(box.axes[2], axis)) * box.half[2]
}

function boundsOverlap(a: Box, b: Box): boolean {
  return Math.abs(a.center[0] - b.center[0]) < a.bounds[0] + b.bounds[0] - EPS
    && Math.abs(a.center[1] - b.center[1]) < a.bounds[1] + b.bounds[1] - EPS
    && Math.abs(a.center[2] - b.center[2]) < a.bounds[2] + b.bounds[2] - EPS
}

function penetrates(A: Box, B: Box, a: Piece, b: Piece): boolean {
  const distance = sub(A.center, B.center)
  const max = Math.min(RULES[2].penetration, RULES[2].thicknessFraction * Math.min(...a.size, ...b.size))
  if ([0, 1, 2].some(i => Math.abs(distance[i]!) >= A.bounds[i]! + B.bounds[i]! - max - EPS)) return false
  const testAxis = (axis: Vec3) => radiusOn(A, axis) + radiusOn(B, axis) - Math.abs(dot(distance, axis)) > max + EPS
  if (!A.axes.every(testAxis) || !B.axes.every(testAxis)) return false
  for (const aAxis of A.axes) {
    for (const bAxis of B.axes) {
      const axis = cross(aAxis, bAxis)
      const axisLength = length(axis)
      if (axisLength > EPS && !testAxis(mul(axis, 1 / axisLength))) return false
    }
  }
  return true
}

function obstructing(
  piece: Piece, part: Part, parent: Piece | undefined, pieces: ReadonlyMap<string, Piece>, slopeMate?: string,
): Piece | undefined {
  if (part.soft || part.interior) return undefined
  const box = boxOf(piece)
  for (const candidate of pieces.values()) {
    if (candidate.id === piece.id || candidate.id === parent?.id) continue
    // A seated chimney crosses the seam into the adjacent slab by design.
    if (candidate.id === slopeMate && parent && opposingSlopes(parent, candidate)) continue
    const test = boxOf(candidate)
    if (!boundsOverlap(box, test)) continue
    const other = partOf(candidate)
    if (!other || other.soft || other.interior) continue
    if (part.family === 'opening' && other.family === 'opening' && piece.on === candidate.on && piece.face === candidate.face) continue
    // The joints between snapped walls and roof halves are by design.
    if (wallKinds.has(part.kind) && isPlanarWall(candidate) && isPlanarWallPart(part)
        && Math.abs(dot(axes(candidate.quat)[2], axes(piece.quat)[2])) < 0.1) {
      const axis = axes(candidate.quat)[2]
      const along = Math.abs(dot(sub(piece.pos, candidate.pos), axis))
      if (along >= piece.size[0] / 2 - candidate.size[2] / 2 - EPS) continue
    }
    if (roofKinds.has(part.kind) && (wallKinds.has(other.kind)
        || (isSlope(candidate) && dot(axes(candidate.quat)[2], horizontal(axes(piece.quat)[2])) < -0.1))) continue
    if (parent && isSlope(parent) && isSlope(candidate) && candidate.on !== parent.on) {
      const nearRidge = Math.abs(dot(sub(piece.pos, roofRidge(parent)), axes(parent.quat)[1])) < 1.5 + EPS
      if (nearRidge && part.kind !== 'chimney') continue
    }
    // A drip below the cone rim can clear the cylinder but cross its box corners.
    if (parent && roundBody(parent) && other.kind === 'tower') {
      const offset = horizontal(sub(box.center, candidate.pos))
      if (length(offset) > EPS && length(offset) - radiusOn(box, unit(offset)) >= candidate.size[0] / 2 - EPS) continue
    }
    if (penetrates(box, test, piece, candidate)) return candidate
  }
  return undefined
}

function towerCorner(piece: Piece, part: Part, blocker: Piece, pieces: ReadonlyMap<string, Piece>): Piece | undefined {
  if (piece.on !== 'board' || part.kind !== 'tower' || (!isPlanarWall(blocker) && !isSlope(blocker))) return
  const box = boxOf(blocker)
  const away = horizontal(sub(piece.pos, box.center))
  // This is a corner fit. A tower centered down the middle of a wall should
  // still report the obstruction and let the speaker choose a different spot.
  const [across, , normal] = box.axes
  if (Math.abs(dot(away, across)) < blocker.size[0] / 3
      && Math.abs(dot(away, normal)) < piece.size[0] / 4) return
  const bearing = Math.atan2(away[2], away[0])
  for (let distance = 0.25; distance <= 4; distance += 0.25) {
    for (const turn of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
      const angle = bearing + turn * Math.PI / 8
      const pos = add(piece.pos, [distance * Math.cos(angle), 0, distance * Math.sin(angle)]).map(nonzero) as Vec3
      const candidate = { ...piece, pos, side: direction(pos) }
      if (!outsideBoard(candidate, part) && !obstructing(candidate, part, undefined, pieces)) return candidate
    }
  }
  return undefined
}

function outsideBoard(piece: Piece, part: Part, curved = false): boolean {
  const limit = BOARD_RADIUS_CM - RULES[8].boardMargin
  const [w, h, d] = piece.size
  const radius = Math.hypot(piece.pos[0], piece.pos[2])
  if (part.kind === 'tower' || part.kind === 'cone') {
    return radius + Math.max(w, d) / 2 > limit + EPS
  }
  const end = curved || part.kind === 'roof' ? h : 0
  if (!end && radius + Math.hypot(w, d) / 2 <= limit + EPS) return false
  const [x, y, z] = axes(piece.quat)
  for (const across of [-w / 2, w / 2]) {
    for (const deep of [-d / 2, d / 2]) {
      const corner = add(piece.pos, add(mul(x, across), mul(z, deep)))
      const opposite = add(corner, mul(y, end))
      if (length(horizontal(corner)) > limit + EPS || length(horizontal(opposite)) > limit + EPS) return true
    }
  }
  return false
}

function openingCheck(piece: Piece, part: Part, parent: Piece | undefined, pieces: ReadonlyMap<string, Piece>, order: Placement): Failure | undefined {
  if (part.family !== 'opening') return undefined
  if (!parent || !isWall(parent) || piece.face === 'top') return { why: 'floating', by: parent?.id ?? 'board' }
  const curved = !order.flatRound && roundBody(parent)
  const frame = curved ? roundFrame(parent, piece.face, order) : frameOf(parent, piece.face)
  const box = boxOf(piece)
  const center = sub(box.center, frame.origin)
  const x = dot(center, frame.across)
  const y = dot(center, frame.up) + (curved ? frame.origin[1] - parent.pos[1] : 0)
  const w = radiusOn(box, frame.across)
  const h = radiusOn(box, frame.up)
  const rule = RULES[6]
  const bottom = y - h
  const top = y + h
  const proud = dot(center, frame.normal) + radiusOn(box, frame.normal)
  let width = frame.width
  if (partOf(parent)?.kind === 'gable' && top > eaveHeight(parent)) {
    width *= clamp((frame.length - top) / (frame.length - eaveHeight(parent)), 0, 1)
  }
  const lower = part.kind === 'door' ? 0 : rule.edge
  if (beyond(proud, rule.proudMin, rule.proudMax) || bottom < lower - EPS || top > frame.length - rule.edge + EPS
      || Math.abs(x) + w > width / 2 - rule.edge + EPS
      || (part.kind === 'door' && bottom > rule.doorSill + EPS)) return { why: 'floating', by: parent.id }
  for (const other of pieces.values()) {
    if (other.id === piece.id || other.on !== piece.on || other.face !== piece.face
        || partOf(other)?.family !== 'opening') continue
    const obstacle = boxOf(other)
    const distance = sub(box.center, obstacle.center)
    const overlapX = w + radiusOn(obstacle, frame.across) - Math.abs(dot(distance, frame.across))
    const overlapY = h + radiusOn(obstacle, frame.up) - Math.abs(dot(distance, frame.up))
    if (overlapX > -rule.spacing + EPS && overlapY > -rule.spacing + EPS) return { why: 'through', by: other.id }
  }
  return undefined
}

function anchorCheck(piece: Piece, part: Part, parent: Piece, order: Placement): Failure | undefined {
  const frame = frameOf(parent, piece.face)
  const top = piece.face === 'top'
  const isRoofTop = top && isSlope(parent)
  const [x, y] = order.at ?? [0, isRoofTop ? frame.length / 2 : 0]
  const rule = RULES[3]
  if (part.family === 'opening') return undefined
  if (!order.flatRound && roundBody(parent)) {
    // A side anchor lies on the tangent plane by construction. The cone's
    // only level seat is its tip. A tower has a circular top.
    if (!top || parent.part === 'waffle cone') return undefined
    if (Math.hypot(x, y) > parent.size[0] / 2 + EPS) return { why: 'floating', by: parent.id }
  }
  if (order.step !== undefined && parent.part === 'stepped front' && piece.face === 'front' && part.kind === 'sweet') {
    const step = stepLedges(parent)[order.step]
    if (step && x - piece.size[0] / 2 >= step[0] - EPS && x + piece.size[0] / 2 <= step[1] + EPS) return undefined
    return { why: 'floating', by: parent.id }
  }
  const low = top && !isRoofTop ? -frame.length / 2 : 0
  const high = top && !isRoofTop ? frame.length / 2 : frame.length
  const gableEnd = (piece.face === 'front' || piece.face === 'back') && partOf(parent)?.kind === 'gable'
  const eave = gableEnd ? eaveHeight(parent) : frame.length
  const width = gableEnd && y > eave
    ? frame.width * clamp((frame.length - y) / (frame.length - eave), 0, 1)
    : frame.width
  if (Math.abs(x) > width / 2 + rule.edgeSlack + EPS || beyond(y, low - rule.edgeSlack, high + rule.edgeSlack)) {
    return { why: 'floating', by: parent.id }
  }
  if (isRoofTop) return undefined
  if (!top) {
    const box = boxOf(piece)
    const relative = sub(box.center, frame.origin)
    const gap = dot(relative, frame.normal) - radiusOn(box, frame.normal)
    const center = dot(relative, frame.up)
    // The order gives the foot. On a sloping edge the biscuit can end
    // before the middle of the sweet, even when its foot touches the wall.
    if (gableEnd && parent.part === 'gable wall' && !order.looseGable) {
      const half = frame.width / 2 * clamp((frame.length - center) / (frame.length - eave), 0, 1)
      if (center < -EPS || Math.abs(dot(relative, frame.across)) > half - rule.edgeSlack + EPS) {
        return { why: 'floating', by: parent.id }
      }
    }
    const radius = radiusOn(box, frame.up)
    const bottom = center - radius
    const contactWidth = gableEnd && bottom > eave
      ? frame.width * clamp((frame.length - bottom) / (frame.length - eave), 0, 1)
      : frame.width
    const edge = Math.abs(dot(relative, frame.across)) - radiusOn(box, frame.across)
    if (Math.abs(gap) > rule.faceGap + EPS || bottom > frame.length + EPS
        || center + radius < -EPS || edge > contactWidth / 2 + EPS) return { why: 'floating', by: parent.id }
    return undefined
  }
  const [px, , pz] = axes(parent.quat)
  const box = boxOf(piece)
  if (Math.abs(x) + radiusOn(box, px) > frame.width / 2 + rule.edgeSlack + EPS
      || Math.abs(y) + radiusOn(box, pz) > frame.length / 2 + rule.edgeSlack + EPS) {
    return { why: 'floating', by: parent.id }
  }
  return undefined
}

function slopeCheck(piece: Piece, part: Part, parent: Piece | undefined, seated?: boolean): Failure | undefined {
  if (!parent || !isSlope(parent) || piece.face !== 'top') return undefined
  if (seated) return undefined
  const [, roofAlong, roofNormal] = axes(parent.quat)
  const rule = RULES[7]
  if (part.kind === 'chimney') {
    const [right, , front] = axes(piece.quat)
    const spread = Math.abs(dot(right, roofNormal)) * piece.size[0] / 2
      + Math.abs(dot(front, roofNormal)) * piece.size[2] / 2
    if (2 * spread + rule.chimneySeat >= parent.size[2] - rule.chimneyCeiling + EPS) {
      return { why: 'through', by: parent.id }
    }
  }
  if (part.kind === 'figure') {
    const angle = Math.acos(clamp(roofNormal[1], -1, 1)) / radians
    const fromRidge = Math.abs(dot(sub(piece.pos, roofRidge(parent)), roofAlong))
    const tilt = Math.acos(clamp(dot(axes(piece.quat)[1], roofNormal), -1, 1)) / radians
    if (angle > rule.figureSlope + EPS && fromRidge > rule.ridgeRange + EPS && tilt > rule.normalAngle + EPS) {
      return { why: 'floating', by: parent.id }
    }
  }
  return undefined
}

export function retrySupport(
  order: Placement, pieces: ReadonlyMap<string, Piece>, failure: Failure,
  tryExact: (candidate: Placement) => Piece | Failure,
): Piece | undefined {
  if (failure.why !== 'floating' && failure.why !== 'through') return undefined
  if (order.row && failure.why === 'through' && failure.by && pieces.get(failure.by)?.row === order.row) return undefined
  const part = getPart(order.part)
  const parent = pieces.get(order.on)
  if (!parent || !part || part.family === 'opening') return undefined
  const rawFace = order.face ?? (part.wallMounted ? 'front' : 'top')
  const roof = rawFace === 'top' && isSlope(parent)
  const attempts: Placement[] = []

  if (!order.previousFit && part.name === 'fairy lights' && rawFace !== 'top' && !isWall(parent) && !isSlope(parent)) {
    const [x] = order.at ?? [0, 0]
    const frame = frameOf(parent, 'top')
    const [w, , d] = pieceDimensions(part, order.size)
    const halfX = Math.max(0, (frame.width - w) / 2)
    const halfY = Math.max(0, (frame.length - d) / 2)
    const at: Vec2 = rawFace === 'left' || rawFace === 'right'
      ? [rawFace === 'left' ? -halfX : halfX, clamp(x, -halfY, halfY)]
      : [clamp(rawFace === 'back' ? -x : x, -halfX, halfX), rawFace === 'back' ? halfY : -halfY]
    attempts.push({ ...order, face: 'top', at })
  }

  if (roof && (part.kind === 'chimney' || part.kind === 'figure')) {
    const frame = frameOf(parent, 'top')
    const [x, y] = order.at ?? [0, frame.length / 2]
    const mate = [...pieces.values()].find(piece => opposingSlopes(parent, piece))
    const base = { ...order, seatSlope: true, ...(mate ? { slopeMate: mate.id } : {}) }
    attempts.push(base)
    const [w, , d] = pieceDimensions(part, order.size)
    const radius = Math.hypot(w, d) / 2
    const half = Math.max(0, frame.width / 2 - radius)
    const margin = radius / Math.max(EPS, frame.normal[1])
    attempts.push({
      ...base,
      at: [clamp(x, -half, half), clamp(y, margin, Math.max(margin, frame.length - (mate ? 0 : margin)))],
    })
  } else if (isWall(parent) && CORRECTIONS.wallEdgeParts.includes(part.kind)) {
    const face = order.defaultRowFace && rawFace === 'top' ? 'front' : rawFace
    if (face !== 'top') {
      const frame = frameOf(parent, face)
      const isGable = (face === 'front' || face === 'back') && partOf(parent)?.kind === 'gable'
      const eave = isGable ? eaveHeight(parent) : frame.length
      const [x, y] = order.at ?? [0, 0]
      const up = clamp(y, 0, frame.length)
      const halfAt = (height: number) => frame.width / 2
        * (height > eave ? (frame.length - height) / (frame.length - eave) : 1)
      const candidate = (height: number): Placement => ({
        ...order, face, at: [clamp(x, -halfAt(height), halfAt(height)), height],
      })
      attempts.push(candidate(up))
      if (part.kind === 'drip') {
        attempts.push({ ...candidate(up), hangFromEdge: true })
        for (const drop of CORRECTIONS.edgeDrop) {
          attempts.push({ ...candidate(Math.max(0, up - drop)), hangFromEdge: true })
        }
      }
    }
  }

  for (const candidate of attempts) {
    const result = tryExact(candidate)
    if (!('why' in result)) return result
  }
  return undefined
}

/** Move a whole second ridge row down its own slab if the first row is in the way. */
export function ridgeRowOffset(
  candidates: Placement[], pieces: ReadonlyMap<string, Piece>, validate: (candidate: Placement) => Piece | Failure,
): number {
  const first = candidates[0]
  if (!first || first.face !== 'top') return 0
  const parent = pieces.get(first.on)
  if (!parent || !isSlope(parent)) return 0
  const mate = [...pieces.values()].find(piece => opposingSlopes(parent, piece))
  if (!mate) return 0
  const sweets = new Set<string>()
  for (const piece of pieces.values()) {
    if (piece.on === mate.id && piece.face === 'top' && partOf(piece)?.kind === 'sweet'
        && Math.abs(dot(sub(piece.pos, roofRidge(mate)), axes(mate.quat)[1])) <= RULES[7].ridgeRange + EPS) {
      sweets.add(piece.id)
    }
  }
  if (!sweets.size) return 0
  const touches = (failure: Failure) => failure.why === 'through' && failure.by !== undefined && sweets.has(failure.by)
  if (!candidates.some(candidate => {
    const result = validate(candidate)
    return 'why' in result && touches(result)
  })) return 0
  for (const drop of CORRECTIONS.ridgeDrop) {
    if (candidates.every(candidate => {
      const [x, y] = candidate.at!
      const result = validate({ ...candidate, at: [x, y - drop] })
      return !('why' in result) || !touches(result)
    })) return drop
  }
  return 0
}

/** Keep spacing even when one of a roof row's ends needs room above the wall. */
export function insetRoofRow(candidates: Placement[], pieces: ReadonlyMap<string, Piece>): Placement[] {
  const first = candidates[0]
  const last = candidates.at(-1)
  const parent = first && pieces.get(first.on)
  if (!first || !last || first === last || first.face !== 'top' || !parent || !isSlope(parent)) return candidates
  const [ax, ay] = first.at!
  const [bx, by] = last.at!
  const span = Math.hypot(bx - ax, by - ay)
  if (span <= EPS) return candidates

  const endInset = (from: Placement, to: Placement): number | undefined => {
    const result = place(from, pieces)
    if (!('why' in result)) return 0
    const blocker = result.by && pieces.get(result.by)
    if (result.why !== 'through' || !blocker || !isWall(blocker)) return undefined
    const [x, y] = from.at!
    const [u, v] = to.at!
    for (const inset of CORRECTIONS.roofEndInset) {
      if (inset >= span) break
      const at: Vec2 = [x + (u - x) * inset / span, y + (v - y) * inset / span]
      if (!('why' in place({ ...from, at }, pieces))) return inset
    }
    return undefined
  }
  const begin = endInset(first, last)
  const end = endInset(last, first)
  if (begin === undefined || end === undefined || begin + end >= span || begin + end === 0) return candidates
  const trial = new Map(pieces)
  const inset = candidates.map(candidate => {
    const [x, y] = candidate.at!
    const fraction = Math.hypot(x - ax, y - ay) / span
    const delta = (begin * (1 - fraction) - end * fraction) / span
    return { ...candidate, at: [x + (bx - ax) * delta, y + (by - ay) * delta] as Vec2 }
  })
  for (const candidate of inset) {
    const result = place(candidate, trial)
    if ('why' in result) return candidates
    trial.set(candidate.id, result)
  }
  return inset
}

/** Signed clearance from a flat support plane to the lowest contact point. */
export function flatContact(gap: number, disabledRule?: number): boolean {
  return disabledRule === 4 || !beyond(gap, -RULES[4].sink, RULES[4].airGap)
}

export function validOrientation(
  upDot: number, facingDot: number, kind: 'upright' | 'chimney' | 'mount', disabledRule?: number,
): boolean {
  if (disabledRule === 12) return true
  const rule = RULES[12]
  const limit = kind === 'chimney' ? rule.chimneyAngle : rule.uprightAngle
  return upDot + EPS >= Math.cos(limit * radians) && (kind !== 'mount' || facingDot + EPS >= rule.facingDot)
}

function orientationCheck(piece: Piece, part: Part, parent: Piece | undefined, order: Placement): Failure | undefined {
  const [, up, front] = axes(piece.quat)
  const curved = parent && !order.flatRound && roundBody(parent) && piece.face !== 'top'
  if (part.gravity && !curved && !validOrientation(up[1], 1, part.kind === 'chimney' ? 'chimney' : 'upright')) {
    return { why: 'floating', by: parent?.id ?? 'board' }
  }
  if (part.wallMounted && parent && piece.face !== 'top') {
    const frame = curved ? roundFrame(parent, piece.face, order) : frameOf(parent, piece.face)
    if (!validOrientation(dot(up, frame.up), dot(front, frame.normal), 'mount')) return { why: 'floating', by: parent.id }
  }
  return undefined
}

function insideHouse(piece: Piece, part: Part, pieces: ReadonlyMap<string, Piece>): Piece | undefined {
  if (pieces.size < 5 || part.interior || part.soft || part.family === 'structure') return undefined
  const center = boxOf(piece).center
  const sides: Partial<Record<Side, { piece: Piece; distance: number }>> = {}
  for (const other of pieces.values()) {
    if (!isPlanarWall(other) || other.pos[1] > EPS) continue
    const [across, , normal] = axes(other.quat)
    const relative = sub(center, other.pos)
    const signed = dot(relative, normal)
    const distance = Math.abs(signed)
    if (distance <= RULES[10].boundaryTolerance || Math.abs(dot(relative, across)) >= other.size[0] / 2) continue
    const side = direction(mul(normal, signed < 0 ? 1 : -1))
    if (distance < (sides[side]?.distance ?? Infinity)) sides[side] = { piece: other, distance }
  }
  const { front, back, left, right } = sides
  if (!front || !back || !left || !right) return undefined
  if (!wallsJoin(front.piece, left.piece) || !wallsJoin(front.piece, right.piece)
      || !wallsJoin(back.piece, left.piece) || !wallsJoin(back.piece, right.piece)) return undefined
  const walls = [front.piece.id, back.piece.id, left.piece.id, right.piece.id]
  for (const other of pieces.values()) {
    if (!isSlope(other) || !walls.includes(other.on)) continue
    const [across, uphill, normal] = axes(other.quat)
    const surface = add(other.pos, mul(normal, other.size[2] / 2))
    const relative = sub(center, surface)
    const run = length(horizontal(uphill))
    const inset = dot(relative, mul(horizontal(uphill), 1 / run))
    if (dot(relative, normal) < -RULES[10].boundaryTolerance
        && !beyond(inset, 0, run * other.size[1])
        && Math.abs(dot(relative, across)) <= other.size[0] / 2 + EPS) return other
  }
  return undefined
}

function scaleCheck(piece: Piece, part: Part, parent: Piece | undefined, fitOpening = false, previousFit = false): Failure | undefined {
  if (scaleLimited(part, piece.on)) {
    const [min, max] = RULES[11][part.family]
    if (piece.size.some((value, i) => beyond(value / part.size[i]!, fitOpening && i < 2 ? 0 : min, max))) {
      return { why: 'too_big', by: parent?.id }
    }
  }
  if (part.family === 'opening' && parent && (
    piece.size[1] > eaveHeight(parent) * RULES[11].openingHeight + EPS
    || (fitOpening && !previousFit && (part.kind === 'door'
      ? piece.size[1] < CORRECTIONS.doorMinimumHeight - EPS
      : Math.min(piece.size[0], piece.size[1]) < CORRECTIONS.windowMinimum - EPS))
  )) {
    return { why: 'too_big', by: parent.id }
  }
  return undefined
}

/** Build the requested world position before fit checks. */
export function project(order: Placement, pieces: ReadonlyMap<string, Piece>, disabledRule?: number): Vec3 | undefined {
  const candidate = plan(order, pieces, disabledRule)
  return 'piece' in candidate ? candidate.piece.pos : undefined
}

export function place(
  order: Placement, pieces: ReadonlyMap<string, Piece>, disabledRule?: number, probe = false,
): Piece | Failure {
  const candidate = plan(order, pieces, disabledRule)
  if ('why' in candidate) return candidate
  const { piece, part, parent } = candidate
  if (!piece.pos.every(Number.isFinite) || !piece.quat.every(Number.isFinite)) return { why: 'floating', by: parent?.id }
  if (disabledRule !== 4 && !parent && piece.face !== 'top') return { why: 'floating', by: 'board' }
  // Board plans have a level foot at y=0 by construction. Only a child
  // can need a projected contact check against a supporting top surface.
  if (parent && piece.face === 'top' && !isSlope(parent) && !roofKinds.has(part.kind) && disabledRule !== 4) {
    const box = boxOf(piece)
    const { normal, origin } = frameOf(parent, 'top')
    const gap = dot(sub(box.center, origin), normal) - radiusOn(box, normal)
    if (!flatContact(gap, disabledRule)) return { why: 'floating', by: parent?.id ?? 'board' }
  }
  const curved = parent && !order.flatRound && roundBody(parent) && piece.face !== 'top'
  if (disabledRule !== 8 && outsideBoard(piece, part, curved)) return { why: 'off_board', by: 'board' }
  const failure = (disabledRule === 11 ? undefined : scaleCheck(piece, part, parent, order.fitOpening, order.previousFit))
    ?? (disabledRule === 12 ? undefined : orientationCheck(piece, part, parent, order))
    ?? (disabledRule === 3 || !parent || roofKinds.has(part.kind) ? undefined : anchorCheck(piece, part, parent, order))
    ?? (disabledRule === 6 ? undefined : openingCheck(piece, part, parent, pieces, order))
    ?? (disabledRule === 7 ? undefined : slopeCheck(piece, part, parent, order.seatSlope))
  if (failure) return failure
  if (disabledRule !== 10) {
    const interior = insideHouse(piece, part, pieces)
    if (interior) return { why: 'through', by: interior.id }
  }
  if (disabledRule !== 2) {
    const other = obstructing(piece, part, parent, pieces, order.slopeMate)
    if (other) {
      if (!probe && disabledRule !== 9) {
        const corner = towerCorner(piece, part, other, pieces)
        if (corner) return corner
      }
      if (part.kind === 'cone' && parent && disabledRule !== 1 && partOf(parent)?.kind === 'tower') {
        const minimum = Math.min(parent.size[0], parent.size[2]) * RULES[1].radiusMin
        const tucked = { ...piece, size: [minimum, piece.size[1], minimum] as Vec3 }
        if (!obstructing(tucked, part, parent, pieces)) return tucked
      }
      return { why: 'through', by: other.id }
    }
  }
  return piece
}

function fitSize(part: Part, order: Pick<Fields, 'size'>): Vec3 {
  const [minimum, maximum] = RULES[11][part.family]
  return pieceDimensions(part, order.size).map((value, axis) =>
    clamp(value, part.size[axis]! * minimum, part.size[axis]! * maximum)) as Vec3
}

function openingPositions(
  order: Placement, parent: Piece, face: Face, part: Part, size: Vec3, pieces: ReadonlyMap<string, Piece>,
): Vec2[] {
  const frame = frameOf(parent, face)
  const { edge, spacing } = RULES[6]
  const half = frame.width / 2 - edge - size[0] / 2
  const low = part.kind === 'door' ? 0 : edge
  const high = part.kind === 'door' ? 0 : frame.length - edge - size[1]
  if (half < -EPS || high < low - EPS) return []
  const eave = eaveHeight(parent)
  const rise = partOf(parent)?.kind === 'gable' ? frame.length - eave : 0
  const slope = rise > EPS ? frame.width / (2 * rise) : 0
  const intercept = slope * (frame.length - size[1]) - edge - size[0] / 2
  const [wantedX, wantedY] = order.at ?? [0, 0]
  // A closest point lies on a horizontal border, a vertical obstacle border,
  // or a gable edge. Include the projections and intersections on those edges.
  const levels = new Set([low, high, clamp(wantedY, low, high)])
  const addLevel = (height: number) => {
    if (!beyond(height, low, high)) levels.add(height)
  }
  if (slope) {
    addLevel((intercept - half) / slope)
    addLevel(intercept / slope)
    for (const sign of [-1, 1]) {
      const offset = (sign * wantedX + slope * wantedY - intercept) / (1 + slope * slope)
      addLevel(wantedY - slope * offset)
    }
  }
  const blocked: [left: number, right: number, bottom: number, top: number][] = []
  for (const other of pieces.values()) {
    if (other.id === order.id || other.on !== parent.id || other.face !== face || partOf(other)?.family !== 'opening') continue
    const box = boxOf(other)
    const relative = sub(box.center, frame.origin)
    const x = dot(relative, frame.across)
    const y = dot(relative, frame.up) - size[1] / 2
    const dx = radiusOn(box, frame.across) + size[0] / 2 + spacing
    const dy = radiusOn(box, frame.up) + size[1] / 2 + spacing
    blocked.push([x - dx, x + dx, y - dy, y + dy])
    addLevel(y - dy)
    addLevel(y + dy)
    if (slope) {
      addLevel((intercept - Math.abs(x - dx)) / slope)
      addLevel((intercept - Math.abs(x + dx)) / slope)
    }
  }
  blocked.sort((a, b) => a[0] - b[0])
  const points: { at: Vec2; distance: number }[] = []
  for (const y of levels) {
    const edgeX = slope ? Math.min(half, intercept - slope * y) : half
    if (edgeX < -EPS) continue
    const offer = (left: number, right: number) => {
      if (right < left - EPS) return
      for (const x of new Set([clamp(wantedX, left, right), left, right])) {
        points.push({ at: [x, y], distance: Math.hypot(x - wantedX, y - wantedY) })
      }
    }
    let next = -edgeX
    for (const [left, right, bottom, top] of blocked) {
      if (left > edgeX + EPS) break
      if (y <= bottom + EPS || y >= top - EPS || right <= next) continue
      if (left >= next - EPS) offer(next, left)
      next = right
    }
    offer(next, edgeX)
  }
  return points.sort((a, b) => a.distance - b.distance).map(candidate => candidate.at)
}

function fitWindow(
  order: Placement, size: Vec3, minimumScale: number, tryExact: (candidate: Placement) => Piece | Failure,
): Piece | undefined {
  const atScale = (scale: number) => tryExact({ ...order, size: [size[0] * scale, size[1] * scale, size[2]] })
  const smallest = atScale(minimumScale)
  if ('why' in smallest) return undefined
  let best = smallest
  let low = minimumScale
  let high = 1
  for (let pass = 0; pass < 10; pass++) {
    const middle = (low + high) / 2
    const result = atScale(middle)
    if ('why' in result) high = middle
    else {
      best = result
      low = middle
    }
  }
  return best
}

function moveToBoard(order: Placement, part: Part, pieces: ReadonlyMap<string, Piece>, disabledRule?: number): Placement {
  const at = order.at ?? [0, 0]
  const inside = (candidate: Placement) => {
    const planned = plan(candidate, pieces, disabledRule)
    return 'piece' in planned && !outsideBoard(planned.piece, part)
  }
  // Interpolate from the board centre. Every trial measures the oriented
  // footprint, so wide snowbanks keep more of their requested position.
  const magnitude = Math.max(Math.abs(at[0]), Math.abs(at[1]))
  const capped = magnitude > BOARD_RADIUS_CM ? mul([at[0] / magnitude, at[1] / magnitude, 0], BOARD_RADIUS_CM) : at
  const [x, y] = capped
  if (inside(order)) return order
  if (inside({ ...order, at: [0, 0] })) {
    let low = 0
    let high = 1
    for (let step = 0; step < CORRECTIONS.boardSearchSteps; step++) {
      const ratio = (low + high) / 2
      if (inside({ ...order, at: [x * ratio, y * ratio] })) low = ratio
      else high = ratio
    }
    return { ...order, at: [x * low, y * low] }
  }
  const size = pieceDimensions(part, order.size)
  // Snow can be wider than the whole board even at its centre.
  const foot = Math.hypot(size[0], size[2])
  const limit = 2 * (BOARD_RADIUS_CM - RULES[8].boardMargin) - EPS
  if (!(foot > limit + EPS)) return order
  return moveToBoard({ ...order, size: [size[0] * limit / foot, size[1], size[2] * limit / foot] },
    part, pieces, disabledRule)
}

function sideWallOrder(order: Placement, size: Vec3, pieces: ReadonlyMap<string, Piece>): Placement {
  const face = order.face
  if (!face || face === 'top' || order.at?.some(value => value !== 0)) return order
  const [, , normal] = axes(axisAngle(UP, -wallSideTurn[face]))
  let extent = -Infinity
  for (const piece of pieces.values()) {
    if (piece.on !== 'board' || !isPlanarWall(piece)) continue
    const [across] = axes(piece.quat)
    const projection = dot(piece.pos, normal) + Math.abs(dot(across, normal)) * piece.size[0] / 2
    extent = Math.max(extent, projection)
  }
  if (!Number.isFinite(extent)) {
    const radius = BOARD_RADIUS_CM - RULES[8].boardMargin
    const half = Math.min(size[0] / 2, radius)
    extent = Math.max(0, Math.sqrt(radius * radius - half * half) - size[2] / 2)
  }
  return { ...order, at: [normal[0] * extent, -normal[2] * extent], turn: wallSideTurn[face] }
}

const correctedAnchors = new WeakMap<Piece, Placement>()

export function realizedOrder(piece: Piece, requested: Placement): Placement {
  return correctedAnchors.get(piece) ?? requested
}

/** Keep exact placements as the fast path. Retry only with bounded, validated edits. */
export function correctPlacement(order: Placement, pieces: ReadonlyMap<string, Piece>, disabledRule?: number): Piece | Failure {
  if (disabledRule !== undefined) return place(order, pieces, disabledRule)
  const part = Object.hasOwn(PARTS, order.part) ? PARTS[order.part]! : getPart(order.part)
  if (!part) return { why: 'no_such_part' }
  const parent = pieces.get(order.on)
  const original = order
  if (!parent && order.on === 'board' && isPlanarWallPart(part)) {
    const size = pieceDimensions(part, order.size)
    order = sideWallOrder(order, size, pieces)
    const keepFront = size[2] > CORRECTIONS.thickWall
    if (keepFront !== (order.keepWallFront ?? false)) order = { ...order, keepWallFront: keepFront }
  }
  if (!order.previousFit && parent?.part === 'stepped front' && part.kind === 'sweet'
      && order.step === undefined && !order.row && order.at
      && (order.face === 'front' || (order.face === undefined && order.at[1] > parent.size[2] / 2))) {
    const step = nearestStep(parent, order.at)
    const ledge = stepLedges(parent)[step]
    if (ledge && Math.abs(order.at[1] - ledge[2]) <= CORRECTIONS.stepReach) {
      const seated = { ...order, face: 'front' as const, step, size: fitSize(part, order), turn: 0 }
      const placed = place(seated, pieces)
      if (!('why' in placed)) {
        correctedAnchors.set(placed, seated)
        return placed
      }
    }
  }
  const exact = place(order, pieces)
  if (!('why' in exact)) {
    if (order !== original) correctedAnchors.set(exact, order)
    return exact
  }
  const tryExact = (candidate: Placement) => {
    const placed = place(candidate, pieces)
    if (!('why' in placed)) correctedAnchors.set(placed, candidate)
    return placed
  }
  if (exact.why === 'wrong_roof' && parent && isSlope(parent) && part.kind === 'roof'
      && (order.face === undefined || order.face === 'top') && Array.isArray(order.size)) {
    return tryExact({ ...order, cladStripe: true })
  }
  if (exact.why !== 'too_big' && exact.why !== 'floating' && exact.why !== 'through' && exact.why !== 'off_board') return exact
  const shape = fitSize(part, order)
  const checksSize = scaleLimited(part, order.on)
  const requested = pieceDimensions(part, order.size)
  const fitted = checksSize && shape.some((value, axis) => value !== requested[axis])
    ? { ...order, size: shape } : order
  let result = fitted === order ? exact : tryExact(fitted)
  if (!('why' in result)) return result
  if (parent && !order.flatRound && roundBody(parent) && order.row) return result
  if (!order.previousFit && part.name === 'fairy lights' && order.on === 'board' && order.face !== 'top') {
    result = tryExact({ ...fitted, face: 'top' })
    if (!('why' in result)) return result
  }

  let face = order.face ?? 'front'
  // A side wall's exterior is its local front. A model can address it by
  // the world side instead, which would otherwise select the thin end grain.
  if (parent && (face === 'left' || face === 'right') && face === parent.side && isPlanarWall(parent)
      && frameOf(parent, face).width < shape[0] + 2 * RULES[6].edge) face = 'front'
  if (part.family === 'opening' && parent && isWall(parent) && face !== 'top') {
    const frame = frameOf(parent, face)
    const inset = (part.kind === 'door' ? 1 : 2) * RULES[6].edge
    const constrained: Vec3 = [
      Math.min(shape[0], frame.width - 2 * RULES[6].edge),
      Math.min(shape[1], eaveHeight(parent) * RULES[11].openingHeight, frame.length - inset),
      shape[2],
    ]
    const opening = { ...order, face, turn: 0, fitOpening: true }
    const minimumScale = CORRECTIONS.windowMinimum / Math.min(shape[0], shape[1])
    const window = part.kind === 'window' && !order.previousFit
    if (window && minimumScale <= 1) {
      const wanted = tryExact({ ...opening, size: shape })
      if (!('why' in wanted)) return wanted
      const smaller = fitWindow(opening, shape, minimumScale, tryExact)
      if (smaller) return smaller
    }
    const findOpening = (size: Vec3) => {
      for (const at of openingPositions(order, parent, face, part, size, pieces)) {
        const corrected = tryExact({ ...opening, size, at })
        if (!('why' in corrected)) return corrected
      }
      return undefined
    }
    const full = window ? shape : constrained
    if (full[0] > EPS && full[1] > EPS
        && (order.previousFit || full[1] >= (window ? CORRECTIONS.windowMinimum : CORRECTIONS.doorMinimumHeight))) {
      const moved = findOpening(full)
      if (moved) return moved
    }
    if (window && minimumScale < 1) {
      const smallest: Vec3 = [shape[0] * minimumScale, shape[1] * minimumScale, shape[2]]
      const moved = findOpening(smallest)
      if (moved) {
        const at = realizedOrder(moved, opening).at
        return fitWindow({ ...opening, at }, shape, minimumScale, tryExact) ?? moved
      }
    }
  }
  const supported = retrySupport(fitted, pieces, result, tryExact)
  if (supported) return supported
  if (!parent && order.on === 'board' && result.why === 'off_board'
      && (part.kind === 'snow' || CORRECTIONS.boardFitParts.includes(part.name) || wallKinds.has(part.kind)
        || (!order.previousFit && part.name === 'fairy lights'))) {
    const moved = moveToBoard(part.name === 'fairy lights' ? { ...fitted, face: 'top' } : fitted, part, pieces)
    const attempt = tryExact(moved)
    if (!('why' in attempt)) return attempt
    if (attempt.why === 'through') {
      const pos = project(moved, pieces)
      const retry = pos && nearest(moved, pieces, undefined, { pos, limit: CORRECTIONS.collisionMove })
      if (retry) return tryExact({ ...moved, ...retry })
    }
    return attempt
  }
  if (parent && (fitted.face ?? (part.wallMounted ? 'front' : 'top')) === 'top' && !isSlope(parent)
      && result.why === 'floating' && partOf(parent)?.kind !== 'gable'
      && !wallKinds.has(part.kind) && !roofKinds.has(part.kind)) {
    const frame = frameOf(parent, 'top')
    const [x, y] = fitted.at ?? [0, 0]
    const size = pieceDimensions(part, fitted.size)
    const footprint = boxOf(genericPlacement(fitted, part, parent, size))
    const halfX = Math.max(0, frame.width / 2 + RULES[3].edgeSlack - radiusOn(footprint, frame.across))
    const halfY = Math.max(0, frame.length / 2 + RULES[3].edgeSlack - radiusOn(footprint, frame.up))
    const corrected = tryExact({ ...fitted, at: [clamp(x, -halfX, halfX), clamp(y, -halfY, halfY)] })
    if (!('why' in corrected)) return corrected
  }
  const blocker = result.by === undefined ? undefined : pieces.get(result.by)
  const nearBoard = !parent && order.on === 'board'
    && (CORRECTIONS.boardCollisionParts.includes(part.kind) && blocker && (isWall(blocker) || isSlope(blocker))
      || part.name === 'chocolate pebbles' && fitted !== order)
  const nearDecor = parent && isWall(parent) && (fitted.face ?? (part.wallMounted ? 'front' : 'top')) !== 'top'
    && CORRECTIONS.wallEdgeParts.includes(part.kind)
  const nearLantern = parent && part.kind === 'lantern'
  if (result.why === 'through' && !order.row && (nearBoard || nearDecor || nearLantern)) {
    const pos = project(fitted, pieces)
    const retry = pos && nearest(fitted, pieces, undefined, { pos, limit: CORRECTIONS.collisionMove })
    if (retry) return tryExact({ ...fitted, ...retry })
  }
  return result
}

export function roundRow(parent: Piece, order: Extract<Order, { op: 'row' }>): {
  face: Face; path: Vec2[]; closed?: boolean; drop?: number; count?: number; size?: number
} | undefined {
  const { along, face } = order
  const cone = parent.part === 'waffle cone'
  const side = face && face !== 'top' ? face : 'front'
  const [diameter, height] = parent.size
  const short = Array.isArray(along) && Math.abs(along[1][0] - along[0][0]) < 0.75 * diameter - EPS
  if (cone && ((short && (!face || face === 'top')) || (along === 'ridge' && !face))) {
    return { face: 'top', path: [[0, 0], [0, 0]], count: 1 }
  }
  if (short && Array.isArray(along)) return { face: side, path: along }
  const names = typeof order.part === 'string' ? [order.part] : order.part
  const sizes = names.map(name => getPart(name)).map((part): Vec3 => part ? fitSize(part, order) : [0, 0, 0])
  const halfWidth = Math.max(...sizes.map(size => size[0])) / 2
  const tall = Math.max(...sizes.map(size => size[1]))
  const slope = cone ? diameter / (2 * height) : 0
  const inward = tall * slope / Math.hypot(1, slope)
  let up = 0
  let drop: number | undefined
  if (Array.isArray(along)) {
    up = clamp((along[0][1] + along[1][1]) / 2, 0, height)
  } else if (along !== 'eave' && along !== 'lower edge') {
    if (!['ridge', 'edge', 'upper edge', 'arch', 'top'].includes(along)) return undefined
    drop = tall
    if (cone) {
      // Leave room at the narrow end of each tilted sweet. Two tangent
      // backs meet at half the angle between neighbours.
      const count = order.count ?? 4
      const clearance = count > 2 ? halfWidth / Math.tan(Math.PI / count) : 0
      drop = Math.max(tall, (inward + clearance) / slope)
    }
    up = Math.max(0, height - drop)
  }
  const radius = radiusAt(parent, up)
  const circumference = 2 * Math.PI * radius
  let count = order.count
  if (!count && order.gap) {
    const hangs = up === 0 && names.every(name => getPart(name)?.kind === 'drip')
    const narrow = hangs ? radius : radius - inward
    const fit = narrow > 0 ? Math.PI / Math.atan(halfWidth / narrow) : 1
    count = Math.max(1, Math.floor(Math.min(fit + EPS, circumference / order.gap)))
  }
  // Straight icing makes a band: as many short pieces as meet each other all the way around.
  let size: number | undefined
  const wide = 2 * halfWidth
  if (order.size === undefined && names.every(name => bands.includes(name)) && radius - inward > 1) {
    const smallest = RULES[11].decoration[0]
    count = clamp(Math.floor(Math.PI / Math.atan(smallest * wide / 2 / (radius - inward))), 3, 8)
    size = clamp(2 * (radius - inward) * Math.tan(Math.PI / count) / wide, smallest, RULES[11].decoration[1])
  }
  return { face: side, path: [[0, up], [circumference, up]], closed: true, drop, count, size }
}

export function segment(on: string, face: Face, along: Along, pieces: ReadonlyMap<string, Piece>): [Vec2, Vec2] | undefined {
  if (Array.isArray(along)) return along
  if (along !== 'edge' && along !== 'eave' && along !== 'ridge') return undefined
  if (on === 'board') return along === 'edge' ? [[-20, -15], [20, -15]] : undefined
  const parent = pieces.get(on)
  if (!parent) return undefined
  const frame = frameOf(parent, face)
  const roof = isSlope(parent) && face === 'top'
  if (along !== 'edge' && !roof) return undefined
  const end = Math.max(0, frame.width / 2 - 1)
  const up = along === 'ridge' ? frame.length : 0
  return [[-end, up], [end, up]]
}

export function flatLightPath(order: Placement, along: Along, pieces: ReadonlyMap<string, Piece>): Vec2[] | undefined {
  const parent = pieces.get(order.on)
  const part = getPart(order.part)
  if (!parent || isWall(parent) || isSlope(parent) || part?.name !== 'fairy lights'
      || (order.face !== undefined && order.face !== 'top')) return undefined
  const [width, , depth] = fitSize(part, order)
  const angle = normTurn(order.turn ?? 0) * radians
  const cosine = Math.abs(Math.cos(angle))
  const sine = Math.abs(Math.sin(angle))
  const halfX = Math.max(0, (parent.size[0] - width * cosine - depth * sine) / 2)
  const halfY = Math.max(0, (parent.size[2] - width * sine - depth * cosine) / 2)
  switch (along) {
    case 'edge':
    case 'front': return [[-halfX, -halfY], [halfX, -halfY]]
    case 'back': return [[-halfX, halfY], [halfX, halfY]]
    case 'left': return [[-halfX, -halfY], [-halfX, halfY]]
    case 'right': return [[halfX, -halfY], [halfX, halfY]]
    default: return undefined
  }
}

export function rowPath(
  on: string, face: Face, along: Along, pieces: ReadonlyMap<string, Piece>, disabledRule?: number,
): Vec2[] | undefined {
  const exact = segment(on, face, along, pieces)
  if (exact || disabledRule === CORRECTIONS.rule || Array.isArray(along)) return exact
  if (along === 'lower edge') return rowPath(on, face, 'eave', pieces, disabledRule)
  if (on === 'board') {
    switch (along) {
      case 'front': return [[-20, -15], [20, -15]]
      case 'back': return [[-20, 15], [20, 15]]
      case 'left': return [[-15, -20], [-15, 20]]
      case 'right': return [[15, -20], [15, 20]]
      default: return undefined
    }
  }
  const parent = pieces.get(on)
  if (!parent) return undefined
  const frame = frameOf(parent, face)
  const upper = along === 'ridge' || along === 'gable edge' || along === 'upper edge' || along === 'arch' || along === 'top'
  if (upper && isSlope(parent) && face === 'top') return segment(on, face, 'ridge', pieces)
  if (face === 'top' || (!upper && along !== 'eave')) return undefined
  const end = Math.max(0, frame.width / 2 - 1)
  const gable = upper && (face === 'front' || face === 'back') && partOf(parent)?.kind === 'gable'
  if (gable) return [[-end, eaveHeight(parent)], [0, frame.length], [end, eaveHeight(parent)]]
  const up = upper ? frame.length : 0
  return [[-end, up], [end, up]]
}

export function rowLength(path: Vec2[]): number {
  let length = 0
  for (let index = 1; index < path.length; index++) {
    const [x, y] = path[index - 1]!
    const [nextX, nextY] = path[index]!
    length += Math.hypot(nextX - x, nextY - y)
  }
  return length
}

export function rowPoint(path: Vec2[], distance: number): Vec2 {
  for (let index = 1; index < path.length; index++) {
    const [x, y] = path[index - 1]!
    const [nextX, nextY] = path[index]!
    const length = Math.hypot(nextX - x, nextY - y)
    if (length > 0 && distance <= length) {
      const ratio = distance / length
      return [x + ratio * (nextX - x), y + ratio * (nextY - y)]
    }
    distance -= length
  }
  return path.at(-1)!
}

/** The strip keeps one axis and one centre even when the support needs a fit. */
export function stripLocations(
  order: Placement, part: Part, pieces: ReadonlyMap<string, Piece>, width: number, memberSize: Vec3,
): Placement[] {
  const parent = pieces.get(order.on)
  const face = order.face ?? (parent && (part.wallMounted || isPlanarWall(parent)) ? 'front' : 'top')
  const angle = normTurn(order.turn ?? 0) * radians
  if (!parent) {
    const at = order.at ?? [0, 0]
    const corners: Vec2[] = []
    for (const x of [-width / 2, width / 2]) {
      for (const y of [-memberSize[2] / 2, memberSize[2] / 2]) {
        corners.push([x * Math.cos(angle) + y * Math.sin(angle), y * Math.cos(angle) - x * Math.sin(angle)])
      }
    }
    const fits = (fraction: number) => corners.every(([x, y]) =>
      Math.hypot(x + fraction * at[0], y + fraction * at[1]) <= BOARD_RADIUS_CM - RULES[8].boardMargin)
    const variants: Placement[] = [{ ...order, face: 'top', at }]
    if (!fits(1) && fits(0)) {
      let low = 0
      let high = 1
      for (let pass = 0; pass < 24; pass++) {
        const middle = (low + high) / 2
        if (fits(middle)) low = middle
        else high = middle
      }
      variants.push({ ...order, face: 'top', at: [low * at[0], low * at[1]] })
    }
    return variants
  }
  const slope = isSlope(parent)
  const frame = frameOf(parent, face)
  const at = order.at ?? [0, slope && face === 'top' ? frame.length / 2 : 0]
  const variants: Placement[] = [{ ...order, face, at }]
  // A long drip on the named side of a roof hangs from that panel's eave.
  if (slope && face !== 'top' && part.kind === 'drip') {
    variants.push({ ...order, face: 'top', at: [at[0], 0] })
    return variants
  }
  const halfSpan = (width - memberSize[0]) / 2
  const spanX = Math.abs(Math.cos(angle)) * halfSpan
  const spanY = Math.abs(Math.sin(angle)) * halfSpan
  const flatTop = face === 'top' && !slope
  const bound = Math.max(0, frame.width / 2 - spanX - (flatTop ? memberSize[0] / 2 : 0))
  const x = clamp(at[0], -bound, bound)
  const lower = (flatTop ? -frame.length / 2 + memberSize[2] / 2 : 0) + spanY
  let upper = (flatTop ? frame.length / 2 - memberSize[2] / 2 : frame.length) - spanY
  if ((face === 'front' || face === 'back') && partOf(parent)?.kind === 'gable') {
    const widthUsed = Math.min(1, (Math.abs(x) + spanX) * 2 / frame.width)
    upper -= (frame.length - eaveHeight(parent)) * widthUsed
  }
  if (lower <= upper) {
    const fitted: Vec2 = [x, clamp(at[1], lower, upper)]
    if (fitted[0] !== at[0] || fitted[1] !== at[1]) variants.push({ ...order, face, at: fitted })
    if (face !== 'top') {
      const hangs = part.kind === 'drip'
      if (hangs && fitted[1] >= memberSize[1] + spanY) {
        variants.push({ ...order, face, at: fitted, hangFromEdge: true })
      }
      for (const drop of CORRECTIONS.edgeDrop) {
        const y = fitted[1] - drop
        if (y < lower) break
        variants.push({ ...order, face, at: [x, y], ...(hangs && y >= memberSize[1] + spanY ? { hangFromEdge: true } : {}) })
      }
    }
  }
  return variants
}

export function nearest(
  order: Placement,
  pieces: ReadonlyMap<string, Piece>,
  disabledRule?: number,
  limit?: { pos: Vec3; limit: number },
): Patch | undefined {
  const part = getPart(order.part)
  const parent = pieces.get(order.on)
  // Advice only needs directly valid patches. Running a full tower search
  // inside each probe repeats the same collision checks hundreds of times.
  const old = place(order, pieces, disabledRule, true)
  if (!part || !('why' in old)
      || old.why === 'wrong_roof' || old.why === 'no_parent' || old.why === 'no_such_part') return undefined
  if (!order.previousFit && parent && part.kind === 'door'
      && eaveHeight(parent) * RULES[11].openingHeight < CORRECTIONS.doorMinimumHeight - EPS) return undefined
  const face = order.face ?? (parent && part.wallMounted ? 'front' : 'top')
  const frame = parent && frameOf(parent, face)
  const base = order.at ?? [0, parent && isSlope(parent) && face === 'top' ? parent.size[1] / 2 : 0]
  const candidates: Patch[] = []
  const putAt = (at: Vec2) => candidates.push({ at })
  const principalTurn = normTurn(order.turn ?? 0)
  if (!limit && principalTurn) candidates.push({ turn: 0 })
  if (!limit && order.on === 'board' && face !== 'top') candidates.push({ face: 'top' })
  if (!limit && old.why === 'too_big') {
    const [min, max] = RULES[11][part.family]
    const oldSize = pieceDimensions(part, order.size)
    const ideal = oldSize.map((value, i) => clamp(value, part.size[i]! * min, part.size[i]! * max)) as Vec3
    if (parent && part.family === 'opening') ideal[1] = Math.min(ideal[1], eaveHeight(parent) * RULES[11].openingHeight)
    candidates.push({ size: ideal }, { size: 1 })
  }
  if (frame && parent) {
    const size = pieceDimensions(part, order.size)
    const opening = part.family === 'opening'
    const roof = face === 'top' && isSlope(parent)
    const flat = face === 'top' && !roof
    const margin = opening ? RULES[6].edge : 0
    const foot = opening || flat ? size[0] / 2 : 0
    const half = Math.max(0, frame.width / 2 - margin - foot)
    const low = flat ? -Math.max(0, (frame.length - size[2]) / 2) : opening && part.kind !== 'door' ? margin : 0
    const high = flat ? -low : part.kind === 'door' ? RULES[6].doorSill : frame.length - (opening ? margin + size[1] : 0)
    const at: Vec2 = [clamp(base[0], -half, half), clamp(base[1], low, Math.max(low, high))]
    putAt(at)
    if (!limit && principalTurn) candidates.push({ at, turn: 0 })
    if (roof) putAt([at[0], frame.length])
  } else if (old.why === 'off_board') {
    const mag = Math.hypot(...base)
    if (mag > 0) {
      const unit: Vec2 = [base[0] / mag, base[1] / mag]
      const atRadius = (r: number): Vec2 => [unit[0] * r, unit[1] * r]
      for (let r = Math.min(mag, BOARD_RADIUS_CM) - 0.25; r >= 0; r -= 0.5) putAt(atRadius(r))
    }
  }
  for (const range of [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 9, 12]) {
    if (limit && range > limit.limit) break
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as Vec2[]) {
      putAt([base[0] + range * x, base[1] + range * y])
    }
  }
  let result: Patch | undefined
  let distance = Infinity
  const target = limit?.pos ?? project(order, pieces, disabledRule)
  for (const patch of candidates) {
    const found = place({ ...order, ...patch }, pieces, disabledRule, true)
    if ('why' in found) continue
    const delta = target ? length(sub(found.pos, target)) : 0
    if ((!limit || delta <= limit.limit + EPS) && delta < distance) {
      distance = delta
      result = patch
      if (delta <= EPS) break
    }
  }
  return result
}
