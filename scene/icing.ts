import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { getPart, type Part } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'
import { towerProfile, towerSides } from './parts/structures.ts'

type Point = [number, number, number]

export function isTowerIcing(piece: Piece, pieces: ReadonlyMap<string, Piece>) {
  return piece.part === 'red icing' && piece.face !== 'top' && pieces.get(piece.on)?.part === 'round tower'
}

// Follow the actual biscuit, including the sloping collar and the flats between lathe vertices.
function towerRadius(height: number, angle: number) {
  const upper = towerProfile.findIndex(([, y]) => height <= y)
  const [r, y] = towerProfile[upper < 0 ? towerProfile.length - 1 : upper]!
  const [lowerR, lowerY] = towerProfile[upper - 1] ?? [r, y]
  const radius = upper > 0 ? THREE.MathUtils.lerp(lowerR, r, (height - lowerY) / (y - lowerY)) : r
  const step = Math.PI * 2 / towerSides
  const fromMiddle = angle - step * (Math.floor(angle / step) + .5)
  return radius * Math.cos(step / 2) / Math.cos(fromMiddle)
}

/** The back of a strip sits at z = -.5. Adjacent tangent backs meet at their
 * corners, so project those full-width backs radially before adding thickness.
 * Projecting the raised fronts instead would leave a gap at every join. */
export function redIcing(seat?: 'top' | { piece: Piece; tower: Piece }) {
  const arc = seat === 'top' ? undefined : seat
  const positions: number[] = []
  const colors: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  const point = new THREE.Vector3()
  const toBoard = new THREE.Matrix4()
  const toTower = new THREE.Matrix4()
  if (arc) {
    const { piece, tower } = arc
    toBoard.compose(new THREE.Vector3(...tower.pos), new THREE.Quaternion(...tower.quat), new THREE.Vector3(1, 1, 1))
    toTower.compose(new THREE.Vector3(...piece.pos), new THREE.Quaternion(...piece.quat), new THREE.Vector3(...piece.size))
      .premultiply(toBoard.clone().invert())
  }
  // Only the exposed half of each bead needs faces. Share the material and draw call.
  const steps = 12
  for (const [height, radius, pigment] of [[.34, .23, '#dc2636'], [.727, .135, '#fffdf7']] as const) {
    const start = positions.length / 3
    const color = new THREE.Color(pigment)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const mid = height + .085 * Math.cos(4 * Math.PI * t)
      for (let side = 0; side <= 3; side++) {
        const phase = side * Math.PI / 3
        const lift = radius * 1.25 * Math.sin(phase) - .025
        point.set(t - .5, mid - radius * Math.cos(phase), -.5)
        if (arc) {
          const { piece, tower } = arc
          point.applyMatrix4(toTower)
          const angle = Math.atan2(point.x, point.z)
          const r = tower.size[0] * towerRadius(point.y / tower.size[1], angle) + lift * piece.size[2]
          point.set(r * Math.sin(angle), point.y, r * Math.cos(angle)).applyMatrix4(toBoard)
        } else point.z += lift
        positions.push(point.x, point.y, point.z)
        colors.push(color.r, color.g, color.b)
        uv.push(t, side / 3)
        if (i && side) {
          const v = positions.length / 3 - 1
          indices.push(v - 5, v - 1, v, v - 5, v, v - 4)
        }
      }
    }
    const end = start + steps * 4
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3,
      end, end + 2, end + 1, end, end + 3, end + 2)
  }
  const geometry = new THREE.BufferGeometry().setIndex(indices)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  // On a roof +y is the surface normal and the origin is on the tiles.
  if (seat === 'top') geometry.rotateX(-Math.PI / 2).translate(0, .5, .5)
  return geometry
}

function piped(points: Point[], radius: number, rings: number, seed: number, closed = false) {
  const sides = 8
  const path = points.map(point => new THREE.Vector3(...point))
  // Keep the caps short in centimetres even on a long eave.
  const curve = new class extends THREE.CatmullRomCurve3 {
    override getUtoTmapping(u: number, distance?: number) {
      if (closed || distance !== undefined) return super.getUtoTmapping(u, distance)
      const cap = Math.min(.20, radius * .7 / this.getLength())
      const ring = u * rings
      if (ring < 1) return super.getUtoTmapping(ring * cap)
      if (ring > rings - 1) return super.getUtoTmapping(1 - (rings - ring) * cap)
      return super.getUtoTmapping(cap + (1 - 2 * cap) * (ring - 1) / (rings - 2))
    }
  }(path, closed)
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
    const piping = 1 + .09 * Math.sin(t * 2 * Math.PI * 4 + seed) + .045 * Math.sin(t * 2 * Math.PI * 7 + seed)
    const cap = closed ? 1 : Math.min(1, ring, rings - ring)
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

function roofPipes({ min, max }: THREE.Box3, compactRings?: number) {
  const top = max.z * .55
  const apron = min.y + .07
  const crest = max.y - .07
  const left = min.x + .07
  const right = max.x - .07
  const pipes = [
    piped(rail([left - .22, apron, top], [right + .22, apron, top], 3), .44, compactRings ?? 16, 3),
    piped(rail([left - .25, crest, top], [right + .25, crest, top], 7), .53, compactRings ?? 16, 7),
    ...[left, right].map(x => piped(rail([x, apron - .25, top], [x, crest + .25, top], 12 + x),
      .43, compactRings ?? 14, x)),
  ]
  if (compactRings !== undefined) return pipes
  for (const [i, f] of [.13, .36, .64, .83].entries()) {
    const x = THREE.MathUtils.lerp(left, right, f)
    const drop = [.69, 1.15, .57, .88][i]!
    pipes.push(piped([
      [x, apron + .04, top + .02],
      [x + .05, apron - .36 * drop, top - .34 * drop],
      [x - .12, apron - .83 * drop, top - .77 * drop],
    ], .24 + .04 * (i % 2), 6, i + 4))
  }
  return pipes
}

type WallEnd = {
  foot: THREE.Vector3
  edge: THREE.Vector3
  halfDepth: number
  top: number
}

function wallEnds(piece: Piece, kind: 'gable' | 'wall'): WallEnd[] {
  const rotation = new THREE.Quaternion().fromArray(piece.quat)
  const foot = new THREE.Vector3().fromArray(piece.pos)
  const top = foot.y + piece.size[1] * (kind === 'gable' ? 4 / 7 : 1)
  return [-1, 1].map(side => {
    const edge = new THREE.Vector3(side, 0, 0).applyQuaternion(rotation)
    return { foot: foot.clone().addScaledVector(edge, piece.size[0] / 2), edge, top, halfDepth: piece.size[2] / 2 }
  })
}

function meetAtCorner(a: WallEnd, b: WallEnd) {
  if (Math.abs(a.edge.dot(b.edge)) > .1) return false
  const offset = b.foot.clone().sub(a.foot)
  // Thick walls can move inward to keep their facade in place. Their biscuit
  // ends still meet even when their center-line endpoints no longer coincide.
  const bevelAllowance = .15
  return Math.abs(offset.dot(a.edge)) <= b.halfDepth + bevelAllowance
    && Math.abs(offset.dot(b.edge)) <= a.halfDepth + bevelAllowance
}

function cornerFoot(a: WallEnd, b: WallEnd, radius: number) {
  // Each end points out of the biscuit. Use that direction to find its
  // exposed edge even when the neighbouring wall faces the other way.
  const alongA = Math.min(a.foot.dot(a.edge) + .42 * radius, b.foot.dot(a.edge) + b.halfDepth - .48 * radius)
  const alongB = Math.min(b.foot.dot(b.edge) + .42 * radius, a.foot.dot(b.edge) + a.halfDepth - .48 * radius)
  const cosine = a.edge.dot(b.edge)
  const foot = a.edge.clone().multiplyScalar(alongA - cosine * alongB)
    .addScaledVector(b.edge, alongB - cosine * alongA)
    .divideScalar(1 - cosine * cosine)
  foot.y = Math.max(a.foot.y, b.foot.y)
  return foot
}

function wallCorners(ends: WallEnd[], rings: number) {
  const corners: THREE.BufferGeometry[] = []
  for (let i = 0; i < ends.length; i++) {
    const a = ends[i]!
    const neighbour = ends.findIndex((b, index) => index > i && meetAtCorner(a, b))
    if (neighbour < 0) continue
    const [b] = ends.splice(neighbour, 1)
    if (!b) continue
    const radius = THREE.MathUtils.clamp(.22 + .65 * Math.max(a.halfDepth, b.halfDepth), .54, .95)
    const foot = cornerFoot(a, b, radius)
    const top = Math.min(a.top, b.top) + .22
    const seed = foot.x * 3.13 + foot.z * 4.71
    corners.push(piped(rail([foot.x, foot.y - .30, foot.z], [foot.x, top, foot.z], seed),
      radius, rings, seed))
  }
  return corners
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

function boundsInCm(geometry: THREE.BufferGeometry, dimensions: Piece['size']) {
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!.clone()
  const scale = new THREE.Vector3(...dimensions)
  bounds.min.multiply(scale)
  bounds.max.multiply(scale)
  return bounds
}

function joinPipes(pipes: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(pipes)
  for (const pipe of pipes) pipe.dispose()
  return geometry
}

/** Preview trim follows a falling roof or cone. Finished seams use the landed walls. */
export function icingGeometry(part: Part, geometry: THREE.BufferGeometry) {
  if (part.kind !== 'roof' && part.kind !== 'cone') return undefined
  const bounds = boundsInCm(geometry, part.size)
  const pipes = part.kind === 'roof' ? roofPipes(bounds) : conePipes(bounds)
  return joinPipes(pipes).scale(1 / part.size[0], 1 / part.size[1], 1 / part.size[2])
}

/** Board-local piping keeps its round section regardless of each part's width and pitch. */
export function createPiping(
  board: THREE.Group, material: THREE.Material, roofBody: (name: string) => THREE.BufferGeometry | undefined,
) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
  mesh.receiveShadow = true
  mesh.visible = false
  board.add(mesh)
  let structure: Piece[] = []

  return {
    refresh(pieces: ReadonlyMap<string, Piece>) {
      const nextStructure = [...pieces.values()].filter(piece => {
        const kind = getPart(piece.part)?.kind
        return kind === 'roof' || kind === 'wall' || kind === 'gable' || kind === 'tower' || isTowerIcing(piece, pieces)
      })
      if (nextStructure.length === structure.length && nextStructure.every((piece, i) => piece === structure[i])) return
      structure = nextStructure
      const ends: WallEnd[] = []
      const roofs: Piece[] = []
      for (const piece of structure) {
        const kind = getPart(piece.part)?.kind
        if (kind === 'wall' || kind === 'gable') {
          if (piece.on === 'board') ends.push(...wallEnds(piece, kind))
        }
        if (kind === 'roof') {
          const parent = pieces.get(piece.on)
          if (!parent || getPart(parent.part)?.kind !== 'roof') roofs.push(piece)
        }
      }

      // Each ring interval is sixteen triangles. Simplify piping in a very
      // large build before doubling geometry through another shadow pass.
      const rails = roofs.length * 4 + ends.length / 2
      const compactRings = roofs.length > 6 || ends.length > 32
        ? THREE.MathUtils.clamp(Math.floor(9000 / (16 * rails)), 3, 10) : undefined
      const pipes = wallCorners(ends, compactRings ?? 14)
      for (const piece of structure) {
        if (isTowerIcing(piece, pieces)) pipes.push(redIcing({ piece, tower: pieces.get(piece.on)! }))
      }
      for (const piece of roofs) {
        const body = roofBody(piece.part)
        if (!body) continue
        const rotation = new THREE.Quaternion().fromArray(piece.quat)
        const pose = new THREE.Matrix4().compose(
          new THREE.Vector3().fromArray(piece.pos), rotation, new THREE.Vector3(1, 1, 1))
        for (const pipe of roofPipes(boundsInCm(body, piece.size), compactRings)) {
          pipes.push(pipe.applyMatrix4(pose))
        }
      }
      mesh.visible = pipes.length > 0
      mesh.geometry.dispose()
      mesh.geometry = mesh.visible ? joinPipes(pipes) : new THREE.BufferGeometry()
    },
    dispose() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
    },
  }
}
