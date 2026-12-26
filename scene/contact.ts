import * as THREE from 'three'
import { BOARD_RADIUS_CM, getPart } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'
import { BOARD_TOP_RADIUS, BOARD_TOP_Y } from './stage.ts'

const size = 256
const pixelsPerCm = size / (2 * BOARD_RADIUS_CM)

/** Paint soft contact under feet in board coordinates, on the same contour as the snow. */
export function createContact(board: THREE.Group, surface: THREE.BufferGeometry) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshBasicMaterial({
    map, depthWrite: false, transparent: true, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  })
  const imprint = new THREE.Group()
  // Continue the same contact map onto the strip of bare wood beyond the snow.
  const rim = new THREE.RingGeometry(26.66, BOARD_TOP_RADIUS, 96).rotateX(-Math.PI / 2)
  const xy = rim.getAttribute('uv')
  const point = rim.getAttribute('position')
  const diameter = 2 * BOARD_RADIUS_CM
  for (let i = 0; i < xy.count; i++) {
    xy.setXY(i, .5 + point.getX(i) / diameter, .5 - point.getZ(i) / diameter)
  }
  const rimImprint = new THREE.Mesh(rim, material)
  rimImprint.position.y = BOARD_TOP_Y + .001
  const snowImprint = new THREE.Mesh(surface, material)
  snowImprint.renderOrder = rimImprint.renderOrder = 1
  imprint.add(snowImprint, rimImprint)
  imprint.visible = false
  board.add(imprint)
  const q = new THREE.Quaternion()
  const axis = new THREE.Vector3()

  return {
    redraw(pieces: Iterable<Piece>) {
      ctx.clearRect(0, 0, size, size)
      imprint.visible = false
      for (const piece of pieces) {
        const [x, y, z] = piece.pos
        if (y > 5) continue
        const part = getPart(piece.part)
        if (part?.kind === 'snow') continue
        const [width, , depth] = piece.size
        q.fromArray(piece.quat)
        axis.set(1, 0, 0).applyQuaternion(q)
        const alpha = (part?.family === 'structure' ? .50 : .38) * Math.exp(-Math.max(0, y) * .56)
        ctx.save()
        ctx.translate(size * .5 + x * pixelsPerCm, size * .5 + z * pixelsPerCm)
        ctx.rotate(Math.atan2(axis.z, axis.x))
        ctx.scale((width * .63 + .42) * pixelsPerCm, (depth * .69 + .42) * pixelsPerCm)
        const stain = ctx.createRadialGradient(0, 0, .23, 0, 0, 1)
        stain.addColorStop(0, `rgba(70,41,44,${alpha})`)
        stain.addColorStop(.55, `rgba(79,51,56,${alpha * .63})`)
        stain.addColorStop(1, 'rgba(98,76,83,0)')
        ctx.fillStyle = stain
        ctx.fillRect(-1, -1, 2, 2)
        ctx.restore()
        imprint.visible = true
      }
      map.needsUpdate = true
    },
    dispose() {
      imprint.removeFromParent()
      rim.dispose()
      material.dispose()
      map.dispose()
    },
    textureBytes: Math.ceil(size ** 2 * 4 * 4 / 3),
  }
}
