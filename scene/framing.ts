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
}

interface HouseBounds {
  structure: Footprint[]
  all: Footprint[]
}

export const cameraElevation = { sine: .32, cosine: Math.sqrt(1 - .32 ** 2) }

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
            const point = { y: corner.y, radius: Math.hypot(corner.x, corner.z) }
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
  const safeDistance = distanceLimit(bounds.all, halfWidth * .95, halfFovTangent * .95)
  if (!bounds.structure.length) {
    const home = { aim: empty.aim, distance: Math.max(empty.distance, safeDistance(empty.aim)) }
    return { home, safeDistance }
  }

  let bottom = Infinity
  let top = -Infinity
  for (const point of bounds.structure) {
    bottom = Math.min(bottom, point.y)
    top = Math.max(top, point.y)
  }
  const aim = (top + bottom) / 2
  const houseDistance = distanceLimit(bounds.structure, halfWidth * .85, halfFovTangent * .66)
  const home = { aim, distance: Math.max(houseDistance(aim), safeDistance(aim)) }
  return { home, safeDistance }
}
