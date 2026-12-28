import * as THREE from 'three'
import type { Vec3 } from '../../rules/types.ts'

type Cell = { index: number; sum: Vec3; count: number; foot: boolean }
type Grid = { corners: number[]; cells: Cell[]; clusters: Uint32Array }

function cluster(geometry: THREE.BufferGeometry, min: Vec3, span: Vec3, divisions: Vec3): Grid {
  const positions = geometry.getAttribute('position')
  const byKey = new Map<number, Cell>()
  const clusters = new Uint32Array(positions.count)
  const cells: Cell[] = []
  const point = new THREE.Vector3()

  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i)
    const x = Math.round((point.x - min[0]) * divisions[0] / span[0])
    const y = Math.round((point.y - min[1]) * divisions[1] / span[1])
    const z = Math.round((point.z - min[2]) * divisions[2] / span[2])
    const key = (z * (divisions[1] + 1) + y) * (divisions[0] + 1) + x
    let cell = byKey.get(key)
    if (!cell) {
      cell = { index: cells.length, sum: [0, 0, 0], count: 0, foot: false }
      cells.push(cell)
      byKey.set(key, cell)
    }
    clusters[i] = cell.index
    cell.sum[0] += point.x
    cell.sum[1] += point.y
    cell.sum[2] += point.z
    cell.count++
    cell.foot ||= point.y === min[1]
  }

  const original = geometry.index
  const sourceCount = original?.count ?? positions.count
  const corners: number[] = []
  const seen = new Set<number>()
  for (let i = 0; i < sourceCount; i += 3) {
    const a = original ? original.getX(i) : i
    const b = original ? original.getX(i + 1) : i + 1
    const c = original ? original.getX(i + 2) : i + 2
    const ca = clusters[a] ?? 0
    const cb = clusters[b] ?? 0
    const cc = clusters[c] ?? 0
    if (ca === cb || ca === cc || cb === cc) continue
    // Rotate so the lowest cell comes first. Opposite windings stay separate.
    const n = cells.length
    const key = ca < cb && ca < cc ? (ca * n + cb) * n + cc
      : cb < cc ? (cb * n + cc) * n + ca
      : (cc * n + ca) * n + cb
    if (seen.has(key)) continue
    seen.add(key)
    corners.push(a, b, c)
  }
  return { corners, cells, clusters }
}

// Dense houses keep each kind's authored silhouette and colors. Coalesce
// nearby vertices into a regular grid, then keep one triangle per winding.
export function reduceGeometry(geometry: THREE.BufferGeometry, triangles: number, size: Vec3) {
  return reduction(geometry, triangles, size).geometry
}

// Any budget in [low, high] takes the same branches through the grid search.
export function reduction(geometry: THREE.BufferGeometry, triangles: number, size: Vec3) {
  let low = 0, high = Infinity
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  if (!bounds) return { geometry: geometry.clone(), low, high }
  const min = bounds.min.toArray()
  const extent = bounds.getSize(new THREE.Vector3())
  const span: Vec3 = [extent.x || 1, extent.y || 1, extent.z || 1]
  const world: Vec3 = [extent.x * size[0], extent.y * size[1], extent.z * size[2]]
  const longest = Math.max(...world, .001)
  const detail = (axis: number, resolution: number) => Math.max(1, Math.round(resolution * Math.sqrt(axis / longest)))
  let first = 1
  let last = 32
  let best: Grid | undefined
  while (first <= last) {
    const resolution = (first + last) >> 1
    const grid = cluster(geometry, min, span, [detail(world[0], resolution), detail(world[1], resolution), detail(world[2], resolution)])
    if (grid.corners.length <= triangles * 3) {
      low = Math.max(low, grid.corners.length / 3)
      if (grid.corners.length) best = grid
      first = resolution + 1
    } else {
      high = Math.min(high, grid.corners.length / 3 - 1)
      last = resolution - 1
    }
  }

  const result = geometry.clone()
  if (!best) return { geometry: result, low, high }
  const position = result.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const cell = best.cells[best.clusters[i] ?? 0]
    if (!cell) continue
    const { sum, count } = cell
    const y = cell.foot ? min[1] : sum[1] / count
    position.setXYZ(i, sum[0] / count, y, sum[2] / count)
  }
  result.setIndex(best.corners)
  result.computeBoundingBox()
  result.computeBoundingSphere()
  return { geometry: result, low, high }
}
