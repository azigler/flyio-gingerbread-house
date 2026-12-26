import * as THREE from 'three'
import { getPart } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'

type Drift = {
  x: number
  z: number
  wide: number
  deep: number
  height: number
  dx: number
  dz: number
  tint: THREE.Color
}

export function isBoardSnow(piece: Piece) {
  return piece.on === 'board' && getPart(piece.part)?.kind === 'snow'
}

/** The board snow and these drifts share one surface, including their normals. */
export function boardDrifts(pieces: Iterable<Piece>, materialTint: (name?: string) => string) {
  const rotation = new THREE.Quaternion()
  const axis = new THREE.Vector3()
  const drifts: Drift[] = []
  const footprints = new Set<string>()
  for (const piece of pieces) {
    if (!isBoardSnow(piece)) continue
    const [x, , z] = piece.pos
    const [width, height, depth] = piece.size
    axis.set(1, 0, 0).applyQuaternion(rotation.fromArray(piece.quat))
    // Coincident soft pieces are legal. The first tint already wins ties.
    const footprint = [x, z, width, height, depth, axis.x, axis.z].join(',')
    if (footprints.has(footprint)) continue
    footprints.add(footprint)
    drifts.push({
      x, z, wide: width / 2, deep: depth / 2, height, dx: axis.x, dz: axis.z,
      tint: new THREE.Color(materialTint(piece.material)),
    })
  }

  return (x: number, z: number, tint: THREE.Color) => {
    let lift = 0
    tint.setRGB(1, 1, 1)
    for (const drift of drifts) {
      const dx = x - drift.x
      const dz = z - drift.z
      const u = (dx * drift.dx + dz * drift.dz) / drift.wide
      const v = (-dx * drift.dz + dz * drift.dx) / drift.deep
      if (Math.abs(u) > 1.08 || Math.abs(v) > 1.10) continue
      const distance = Math.hypot(u + .08 * v * v, v + .10 * Math.sin(u * 3))
      if (distance >= 1) continue
      const shoulder = 1 - THREE.MathUtils.smoothstep(distance, .14, 1)
      const swell = .86 + .11 * Math.sin(u * 4 + .8) * Math.cos(v * 3) + .06 * Math.sin(v * 7 - u * 2)
      const mound = drift.height * shoulder * swell
      if (mound > lift) {
        lift = mound
        tint.setRGB(1, 1, 1).lerp(drift.tint, shoulder)
      }
    }
    return lift
  }
}
