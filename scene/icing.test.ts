import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import type { Piece } from '../rules/types.ts'
import { createPiping } from './icing.ts'

function part(id: string, name: string, pos: Piece['pos'], size: Piece['size'], turn = 0): Piece {
  return {
    id, part: name, on: 'board', side: 'front', face: 'top', pos, size,
    quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn).toArray(),
  }
}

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
