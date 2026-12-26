import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export interface PartMesh {
  geometry: THREE.BufferGeometry
  material: THREE.Material
}

type Outline = [number, number][]
type Point = [number, number, number]
export type Pigment = string | ((x: number, y: number, z: number, uv: number) => string)

export interface PartTools {
  register(name: string, ...meshes: PartMesh[]): void
  icing: THREE.MeshStandardMaterial
  candy: THREE.MeshStandardMaterial
  biscuit: THREE.MeshStandardMaterial
  pane: THREE.MeshStandardMaterial
  glow: THREE.MeshStandardMaterial
}

export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function box(x: number, y: number, z: number, width: number, height: number, depth: number) {
  return new THREE.BoxGeometry(width, height, depth).translate(x, y, z)
}

export function outline(points: Outline) {
  const shape = new THREE.Shape()
  const [start, ...rest] = points
  if (!start) return shape
  shape.moveTo(...start)
  for (const point of rest) shape.lineTo(...point)
  shape.closePath()
  return shape
}

export function rounded(x: number, y: number, width: number, height: number, radius: number) {
  const x2 = x + width
  const y2 = y + height
  const shape = new THREE.Shape()
  shape.moveTo(x + radius, y).lineTo(x2 - radius, y)
  shape.quadraticCurveTo(x2, y, x2, y + radius).lineTo(x2, y2 - radius)
  shape.quadraticCurveTo(x2, y2, x2 - radius, y2).lineTo(x + radius, y2)
  shape.quadraticCurveTo(x, y2, x, y2 - radius).lineTo(x, y + radius)
  shape.quadraticCurveTo(x, y, x + radius, y).closePath()
  return shape
}

export function arched(width: number, low: number, high: number) {
  const left = -width / 2
  const right = width / 2
  const shoulder = high - (high - low) * 0.27
  return new THREE.Shape().moveTo(left, low).lineTo(right, low).lineTo(right, shoulder)
    .bezierCurveTo(right, high, left, high, left, shoulder)
    .lineTo(left, low).closePath()
}

export function plate(shape: THREE.Shape, depth: number, centerZ: number, edge = 0.01, rim = 0.04, bevelSegments = 2, curveSegments = 4) {
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - rim * 2, bevelEnabled: true, bevelSize: edge, bevelThickness: rim,
    bevelSegments, curveSegments, steps: 1,
  }).translate(0, 0, centerZ - depth / 2 + rim)
}

export function pigmented(geometry: THREE.BufferGeometry, pigment: Pigment, variation = 0, planarUv = false) {
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const colors = new Float32Array(position.count * 3)
  const color = new THREE.Color()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const resolved = typeof pigment === 'string' ? pigment : pigment(x, y, z, uv.getX(i))
    const grain = Math.sin(x * 38 + z * 24 + y * 56) * Math.cos(z * 18 - y * 29 + x * 34)
    color.set(resolved).multiplyScalar(1 + variation * grain).toArray(colors, i * 3)
    if (planarUv) uv.setXY(i, THREE.MathUtils.clamp(x + 0.5, 0, 1), THREE.MathUtils.clamp(y, 0, 1))
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

export function merged(geometries: THREE.BufferGeometry[]) {
  const faces = geometries.map(geometry => geometry.index ? geometry.toNonIndexed() : geometry)
  const result = mergeGeometries(faces)
  for (const face of new Set([...faces, ...geometries])) face.dispose()
  return result
}

export function piping(points: Point[], radius: number, z: number, zStretch: number, segments = 22, sides = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)))
  const geometry = new THREE.TubeGeometry(curve, segments, radius, sides, false)
  const position = geometry.getAttribute('position')
  for (let ring = 0; ring <= segments; ring++) {
    const t = ring / segments
    const center = curve.getPointAt(t)
    const fullness = 1 + 0.10 * Math.sin(t * 52) + 0.06 * Math.cos(t * 81)
    const tip = Math.min(1, 0.48 + (1 - t) * 12)
    for (let j = 0; j <= sides; j++) {
      const i = ring * (sides + 1) + j
      position.setXYZ(i,
        center.x + (position.getX(i) - center.x) * fullness * tip,
        center.y + (position.getY(i) - center.y) * fullness * tip,
        center.z + (position.getZ(i) - center.z) * fullness * tip)
    }
  }
  return geometry.scale(1, 1, zStretch).translate(0, 0, z)
}

export function blob(x: number, y: number, z: number, sx: number, sy: number, sz: number, segments = 8) {
  return new THREE.SphereGeometry(1, segments, 4).scale(sx, sy, sz).translate(x, y, z)
}
