import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { openHouse } from '../rules/index.ts'
import type { Piece } from '../rules/types.ts'
import { createPiping, isTowerIcing, redIcing } from './icing.ts'
import { triangleCount } from './parts/batches.ts'

function part(id: string, name: string, pos: Piece['pos'], size: Piece['size'], turn = 0): Piece {
  return {
    id, part: name, on: 'board', side: 'front', face: 'top', pos, size,
    quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn).toArray(),
  }
}

test('both strands close on a rotated tower and follow the biscuit all the way to each joint', () => {
  const board = new THREE.Group()
  const material = new THREE.MeshBasicMaterial()
  const piping = createPiping(board, material, () => undefined)
  const mesh = board.children[0] as THREE.Mesh<THREE.BufferGeometry>
  try {
    for (const diameter of [4, 10, 16]) {
      const h = openHouse()
      h.apply([
        { op: 'add', id: 'tower', part: 'round tower', on: 'board', at: [2, 4], turn: 7, size: [diameter, 22, diameter] },
        { op: 'row', id: 'band', part: 'red icing', on: 'tower', face: 'front',
          along: [[-diameter / 2, 8], [diameter / 2, 8]], count: 3 },
      ], 1)
      const pieces = new Map(h.state().pieces.map(piece => [piece.id, piece]))
      const strips = [...pieces.values()].filter(piece => isTowerIcing(piece, pieces))
      assert(strips.length >= 3)
      piping.refresh(pieces)
      assert(mesh.visible)
      const { geometry } = mesh
      assert(triangleCount(geometry) <= 168 * strips.length)
      const positions = geometry.getAttribute('position')
      const uv = geometry.getAttribute('uv')
      const starts: THREE.Vector3[] = []
      const ends: THREE.Vector3[] = []
      for (let i = 0; i < positions.count; i++) {
        const vertex = new THREE.Vector3().fromBufferAttribute(positions, i)
        const r = Math.hypot(vertex.x - 2, vertex.z + 4)
        assert(r > diameter * .41 - .03 && r < diameter * .43 + .24, 'no projecting hooks')
        if (uv.getX(i) === 0) starts.push(vertex)
        if (uv.getX(i) === 1) ends.push(vertex)
      }
      assert(ends.length >= 4 * strips.length)
      for (const end of ends) assert(starts.some(start => end.distanceTo(start) < .00001), 'matching ends')

      // Look from outside to catch breaks, inverted faces and missing colors.
      const colors = geometry.getAttribute('color')
      for (let i = 0; i < 180; i++) {
        const angle = (i + .25) * Math.PI / 90
        const outward = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
        for (const [height, white] of [[.34, false], [.727, true]] as const) {
          const eye = new THREE.Vector3(2, 8 + height * strips[0]!.size[1], -4).addScaledVector(outward, diameter)
          const [hit] = new THREE.Raycaster(eye, outward.clone().negate()).intersectObject(mesh)
          assert(hit?.face, 'visible from all directions')
          assert.equal(colors.getY(hit.face.a) > .5, white)
        }
      }
      pieces.delete(strips[0]!.id)
      piping.refresh(pieces)
      assert.equal(triangleCount(mesh.geometry), triangleCount(geometry) * (strips.length - 1) / strips.length)
    }
  } finally {
    piping.dispose()
    material.dispose()
  }
})

test('both colors run the full length against a wall or a roof', () => {
  for (const face of [undefined, 'top'] as const) {
    const geometry = redIcing(face)
    const points = geometry.getAttribute('position')
    const colors = geometry.getAttribute('color')
    assert(triangleCount(geometry) <= 168)
    for (const white of [true, false]) {
      const bounds = new THREE.Box3()
      for (let i = 0; i < points.count; i++) {
        if ((colors.getY(i) > .5) !== white) continue
        bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(points, i))
      }
      assert.equal(bounds.min.x, -.5)
      assert.equal(bounds.max.x, .5)
      const normal = face ? 'y' : 'z'
      const surface = face ? 0 : -.5
      assert(bounds.min[normal] <= surface)
      assert(bounds.max[normal] > surface + (white ? .1 : .2))
      assert(bounds.max[normal] < surface + (white ? .15 : .25))
    }
    geometry.dispose()
  }
})

test('a wall corner has one continuous bead with its feet in the snow and both walls in contact', () => {
  const board = new THREE.Group()
  const material = new THREE.MeshBasicMaterial()
  const piping = createPiping(board, material, () => undefined)
  const left = part('front', 'gable wall', [0, 0, 8], [20, 21, 1])
  const right = part('right', 'plain wall', [10, 0, 0], [16, 12, 1], Math.PI / 2)
  const mesh = board.children[0] as THREE.Mesh<THREE.BufferGeometry>

  try {
    piping.refresh(new Map([[left.id, left]]))
    assert.equal(mesh.visible, false, 'one exposed edge has no joint')
    piping.refresh(new Map([[left.id, left], [right.id, right]]))
    assert.equal(mesh.visible, true)

    const vertices = mesh.geometry.getAttribute('position')
    const section = (height: number) => Array.from({ length: vertices.count }, (_, i) => i)
      .filter(i => Math.abs(vertices.getY(i) - height) < 1)
    for (const height of [.6, 3, 6, 9, 11.6]) {
      const ring = section(height)
      assert(ring.some(i => vertices.getX(i) < 10 && Math.abs(vertices.getZ(i) - 8) < .5),
        'the bead reaches the front biscuit')
      assert(ring.some(i => vertices.getZ(i) < 8 && Math.abs(vertices.getX(i) - 10) < .5),
        'the bead reaches the side biscuit')
    }
    mesh.geometry.computeBoundingBox()
    const bounds = mesh.geometry.boundingBox!
    assert(bounds.min.y < 0, 'the snow covers the foot')
    assert(bounds.max.y > 12, 'the bead reaches the eave')
  } finally {
    piping.dispose()
    material.dispose()
  }
})

test('an accepted thick or reverse-facing side wall shares the same kind of seam', () => {
  const board = new THREE.Group()
  const material = new THREE.MeshBasicMaterial()
  const piping = createPiping(board, material, () => undefined)
  const mesh = board.children[0] as THREE.Mesh<THREE.BufferGeometry>

  try {
    for (const [turn, depth] of [[270, 3.9], [90, 1]] as const) {
      const house = openHouse()
      house.apply([
        { op: 'add', id: 'front', part: 'plain wall', on: 'board', at: [0, -8], size: [20, 12, 1] },
        { op: 'add', id: 'side', part: 'pretzel logs', on: 'board', at: [10, 0], turn, size: [16, 12, depth] },
      ], 1)
      const pieces = house.state().pieces
      assert.equal(pieces.length, 2)
      const side = pieces.find(piece => piece.id === 'side')
      assert(side)
      if (depth > 3) assert(side.pos[0] < 9.35, 'the rules inset the thick wall')

      piping.refresh(new Map(pieces.map(piece => [piece.id, piece])))
      assert.equal(mesh.visible, true, 'the biscuit footprints meet')
      const vertices = mesh.geometry.getAttribute('position')
      assert.equal(vertices.count, 15 * 9, 'one bead')
      const mid = Array.from({ length: vertices.count }, (_, i) => i).filter(i => Math.abs(vertices.getY(i) - 6) < 1)
      assert(mid.some(i => vertices.getX(i) < 10 && Math.abs(vertices.getZ(i) - 8) < .5))
      assert(mid.some(i => vertices.getZ(i) < 8 && Math.abs(vertices.getX(i) - side.pos[0]) < depth / 2))
    }
  } finally {
    piping.dispose()
    material.dispose()
  }
})

test('a long roof retains the narrow round section of the eave', () => {
  const board = new THREE.Group()
  const material = new THREE.MeshBasicMaterial()
  const body = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0)
  const piping = createPiping(board, material, () => body)
  const mesh = board.children[0] as THREE.Mesh<THREE.BufferGeometry>

  function bounds(width: number) {
    const roof = part('roof', 'ginger shingles', [0, 0, 0], [width, 10, 1])
    piping.refresh(new Map([[roof.id, roof]]))
    mesh.geometry.computeBoundingBox()
    return mesh.geometry.boundingBox!.getSize(new THREE.Vector3())
  }

  try {
    const narrow = bounds(20)
    const wide = bounds(43)
    assert(wide.x > narrow.x * 2)
    assert(Math.abs(wide.z - narrow.z) < .05)
    assert(narrow.z > .65 && narrow.z < 2)
  } finally {
    piping.dispose()
    body.dispose()
    material.dispose()
  }
})
