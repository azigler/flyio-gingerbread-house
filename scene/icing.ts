import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Part } from '../rules/parts.ts'

type Point = [number, number, number]

function piped(points: Point[], radius: number, rings: number, seed: number, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), closed)
  const sides = 7
  const geometry = new THREE.TubeGeometry(curve, rings, radius, sides, closed)
  const vertices = geometry.getAttribute('position')
  const colors = new Float32Array(vertices.count * 3)
  const center = new THREE.Vector3()
  const offset = new THREE.Vector3()
  const white = new THREE.Color('#fffdf7')
  const color = new THREE.Color()
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings
    curve.getPointAt(t, center)
    const piping = 1 + .105 * Math.sin(t * 2 * Math.PI * 5 + seed) + .055 * Math.sin(t * 2 * Math.PI * 8 + seed)
    const cap = closed ? 1 : Math.sin(Math.PI * Math.min(1, Math.min(ring, rings - ring) * .5) * .5)
    const swell = closed ? 1 : 1 + .21 * Math.exp(-32 * t) - .11 * Math.exp(20 * (t - 1))
    for (let side = 0; side <= sides; side++) {
      const i = ring * (sides + 1) + side
      offset.fromBufferAttribute(vertices, i).sub(center)
      const tint = .92 + .08 * THREE.MathUtils.smoothstep(offset.y / radius, -.65, .5)
      color.copy(white).multiplyScalar(tint).toArray(colors, i * 3)
      offset.multiplyScalar(piping * cap * swell).add(center)
      vertices.setXYZ(i, offset.x, offset.y, offset.z)
    }
  }
  // The tube's normals follow the pipe, including across its UV seam.
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

function rail(start: Point, end: Point, seed: number): Point[] {
  return Array.from({ length: 8 }, (_, i) => {
    const t = i / 7
    const shift = Math.sin(Math.PI * t)
    return [
      THREE.MathUtils.lerp(start[0], end[0], t) + .12 * shift * Math.sin(i * 2.8 + seed),
      THREE.MathUtils.lerp(start[1], end[1], t) + .14 * shift * Math.sin(i * 2.2 + seed),
      THREE.MathUtils.lerp(start[2], end[2], t) + .10 * shift * Math.cos(i * 1.9 + seed),
    ]
  })
}

function roofPipes({ min, max }: THREE.Box3) {
  const pipes: THREE.BufferGeometry[] = []
  const top = max.z - .13
  pipes.push(
    piped(rail([min.x - .30, min.y - .04, top], [max.x + .30, min.y - .04, top], 3), .46, 14, 3),
    piped(rail([min.x - .32, max.y, top], [max.x + .32, max.y, top], 7), .57, 14, 7),
  )
  for (const x of [min.x, max.x]) {
    pipes.push(piped(rail([x, min.y - .25, top], [x, max.y + .25, top], 12 + x), .45, 13, x))
    const y = THREE.MathUtils.lerp(min.y, max.y, x < 0 ? .43 : .64)
    const out = Math.sign(x)
    pipes.push(piped([
      [x, y, top + .03], [x + out * .10, y - .16, top - .24], [x + out * .06, y - .32, top - .61],
    ], .25, 6, x + 4))
  }
  for (const [i, f] of [.13, .36, .64, .83].entries()) {
    const x = THREE.MathUtils.lerp(min.x, max.x, f)
    const drop = [.69, 1.15, .57, .88][i]!
    pipes.push(piped([
      [x, min.y, top + .02],
      [x + .05, min.y - .36 * drop, top - .34 * drop],
      [x - .12, min.y - .83 * drop, top - .77 * drop],
    ], .27 + .04 * (i % 2), 7, i + 4))
  }
  return pipes
}

function cornerPipes(geometry: THREE.BufferGeometry, bounds: THREE.Box3, part: Part) {
  const [width, height] = part.size
  const { min, max } = bounds
  const positions = geometry.getAttribute('position')
  return [min.x, max.x].map(edge => {
    // The top of the outer edge is the corner shoulder on a gable or stepped wall.
    let shoulder = min.y
    for (let i = 0; i < positions.count; i++) {
      if (Math.abs(positions.getX(i) * width - edge) < .025 * width) {
        shoulder = Math.max(shoulder, positions.getY(i) * height)
      }
    }
    const x = edge - .12 * Math.sign(edge)
    const z = max.z - .12
    return piped(rail([x, min.y + .05, z], [x, shoulder + .13, z], edge), .36, 15, edge + 5)
  })
}

function conePipes({ min, max }: THREE.Box3) {
  const rx = (max.x - min.x) / 2 - .08
  const rz = (max.z - min.z) / 2 - .08
  const cx = (max.x + min.x) / 2
  const cz = (max.z + min.z) / 2
  const ring: Point[] = Array.from({ length: 24 }, (_, i) => {
    const angle = i * 2 * Math.PI / 24
    return [cx + rx * Math.cos(angle), min.y + .12 + .07 * Math.sin(angle * 5), cz + rz * Math.sin(angle)]
  })
  return [piped(ring, .38, 28, 4, true)]
}

/** Pipe in centimetres at the catalogue size, then let the rules' instance transform carry the finish. */
export function icingGeometry(part: Part, geometry: THREE.BufferGeometry) {
  const { kind, size } = part
  if (kind !== 'roof' && kind !== 'wall' && kind !== 'gable' && kind !== 'cone') return undefined
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!.clone()
  const scale = new THREE.Vector3(...size)
  bounds.min.multiply(scale)
  bounds.max.multiply(scale)
  const pipes = kind === 'roof' ? roofPipes(bounds)
    : kind === 'cone' ? conePipes(bounds)
    : cornerPipes(geometry, bounds, part)
  const piping = mergeGeometries(pipes)
  for (const pipe of pipes) pipe.dispose()
  return piping.scale(1 / size[0], 1 / size[1], 1 / size[2])
}
