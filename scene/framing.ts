import { Quaternion, Vector3 } from 'three'
import { getPart } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'
import type { PartMesh } from './parts/geometry.ts'

export interface CameraPose {
  aim: number
  distance: number
}

interface Footprint {
  y: number
  radius: number
  frontDepth: number
}

interface HouseBounds {
  structure: Footprint[]
  all: Footprint[]
}

export const cameraElevation = { sine: .32, cosine: Math.sqrt(1 - .32 ** 2) }
export const frontAngle = -.31
const frontSin = Math.sin(frontAngle)
const frontCos = Math.cos(frontAngle)

export function houseBounds(
  pieces: Iterable<Piece>,
  definitionFor: (piece: Piece) => readonly PartMesh[],
): HouseBounds {
  const structure: Footprint[] = []
  const all: Footprint[] = []
  const corner = new Vector3()
  const position = new Vector3()
  const scale = new Vector3()
  const rotation = new Quaternion()
  for (const piece of pieces) {
    const structural = getPart(piece.part)?.family === 'structure'
    position.fromArray(piece.pos)
    scale.fromArray(piece.size)
    rotation.fromArray(piece.quat)
    for (const { geometry } of definitionFor(piece)) {
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      const box = geometry.boundingBox
      if (!box || box.isEmpty()) continue
      const { min, max } = box
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            corner.set(x, y, z).multiply(scale).applyQuaternion(rotation).add(position)
            const point = {
              y: corner.y,
              radius: Math.hypot(corner.x, corner.z),
              frontDepth: corner.z * frontCos - corner.x * frontSin,
            }
            all.push(point)
            if (structural) structure.push(point)
          }
        }
      }
    }
  }
  return { structure, all }
}

function distanceLimit(points: readonly Footprint[], horizontal: number, vertical: number) {
  const { sine, cosine } = cameraElevation
  // At any yaw a corner describes a circle about the turntable axis. Each
  // frustum plane needs the maximum of a linear expression over that circle.
  const planes = [
    { height: sine + cosine / vertical, radius: Math.abs(cosine - sine / vertical), offset: 0 },
    { height: sine - cosine / vertical, radius: Math.abs(cosine + sine / vertical), offset: 0 },
    { height: sine, radius: Math.hypot(cosine, 1 / horizontal), offset: 0 },
    { height: sine, radius: cosine, offset: .75 },
  ]
  const limits = planes.map(({ height, radius, offset }) => {
    let distance = -Infinity
    for (const point of points) distance = Math.max(distance, height * point.y + radius * point.radius)
    return { height, distance: distance + offset }
  })
  return (aim: number) => {
    let distance = 0
    for (const limit of limits) distance = Math.max(distance, limit.distance - limit.height * aim)
    return distance
  }
}

export function fitHouse(bounds: HouseBounds, aspect: number, halfFovTangent: number, empty: CameraPose) {
  const halfWidth = halfFovTangent * aspect
  // The resting frame keeps extra margin that a brief close-up can use.
  const restingDistance = distanceLimit(bounds.all, halfWidth * .95, halfFovTangent * .95)
  const safeDistance = distanceLimit(bounds.all, halfWidth * .98, halfFovTangent * .98)
  if (!bounds.structure.length) {
    const home = { aim: empty.aim, distance: Math.max(empty.distance, restingDistance(empty.aim)) }
    return { home, safeDistance }
  }

  // Balance the top and bottom of the house in its front view. The separate
  // full-turn envelope still keeps all the pieces inside the frame at any yaw.
  const { sine, cosine } = cameraElevation
  const vertical = halfFovTangent * .66
  const topSlope = sine + cosine / vertical
  const bottomSlope = sine - cosine / vertical
  const sideSlope = Math.hypot(cosine, 1 / (halfWidth * .90))
  let top = -Infinity
  let bottom = -Infinity
  let side = -Infinity
  for (const point of bounds.structure) {
    top = Math.max(top, topSlope * point.y + (cosine - sine / vertical) * point.frontDepth)
    bottom = Math.max(bottom, bottomSlope * point.y + (cosine + sine / vertical) * point.frontDepth)
    side = Math.max(side, sine * point.y + sideSlope * point.radius)
  }
  const aim = (top - bottom) / (topSlope - bottomSlope)
  const distance = Math.max(top - topSlope * aim, side - sine * aim, restingDistance(aim))
  const home = { aim, distance }
  return { home, safeDistance }
}
