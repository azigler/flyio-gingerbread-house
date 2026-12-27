import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import type { Piece } from '../../rules/types.ts'
import { createPartBatches, triangleCount } from './batches.ts'

test('a full house gets simpler sweets and walls, and its waffle cones stay whole', () => {
  const material = new THREE.MeshBasicMaterial()
  const surfaces = [{ geometry: new THREE.ConeGeometry(.5, 1, 20, 8), material }]
  const whole = triangleCount(surfaces[0]!.geometry)
  function drawn(part: string) {
    const board = new THREE.Group()
    const piece: Piece = {
      id: 'one', part, on: 'board', side: 'front', face: 'top', pos: [0, 0, 0], size: [10, 10, 10], quat: [0, 0, 0, 1],
    }
    createPartBatches(board, () => surfaces, () => '#ffffff').update([piece], false, true)
    return triangleCount((board.children[0] as THREE.Mesh).geometry)
  }
  assert.equal(drawn('waffle cone'), whole)
  assert(drawn('lemon gumdrop') < whole, 'the test sees a part that gets simpler')
})
