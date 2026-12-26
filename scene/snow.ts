import * as THREE from 'three'
import { BOARD_RADIUS_CM, getPart } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'
import { randomStream } from './room.ts'

const diameter = 2 * BOARD_RADIUS_CM
const sectors = 72
const rings = 21
const mapSize = 256
const bankHeight = .48

function surface() {
  const geometry = new THREE.BufferGeometry()
  const coords = [0, 0, 0]
  const uvs = [.5, .5]
  const indices: number[] = []
  for (let ring = 1; ring <= rings; ring++) {
    for (let slice = 0; slice < sectors; slice++) {
      const angle = slice * Math.PI * 2 / sectors
      const edge = 27.52 + .34 * Math.sin(5 * angle + 1.1)
        + .21 * Math.sin(11 * angle - .7) + .14 * Math.sin(19 * angle + 2)
      const lip = ring === rings ? 0 : ring === rings - 1 ? .42 : .96
      const radius = (edge - lip) * Math.min(1, ring / (rings - 2))
      const x = radius * Math.cos(angle)
      const z = radius * Math.sin(angle)
      coords.push(x, ring === rings ? -.03 : ring === rings - 1 ? -.012 : 0, z)
      uvs.push(.5 + x / diameter, .5 - z / diameter)
      const here = 1 + (ring - 1) * sectors + slice
      const next = 1 + (ring - 1) * sectors + (slice + 1) % sectors
      if (ring === 1) indices.push(0, next, here)
      else indices.push(here - sectors, next, here, here - sectors, next - sectors, next)
    }
  }
  const positions = new THREE.Float32BufferAttribute(coords, 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return { geometry, positions, base: new Float32Array(coords) }
}

function mapCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = mapSize
  const ctx = canvas.getContext('2d')!
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return { ctx, map }
}

function powderMap() {
  const { ctx, map } = mapCanvas()
  map.anisotropy = 4
  const rng = randomStream(8826)
  const grain = ctx.createImageData(mapSize, mapSize)
  for (let y = 0; y < mapSize; y++) {
    for (let x = 0; x < mapSize; x++) {
      const drift = Math.sin(x * .098 + y * .21) * Math.sin(y * .17) * 4
        + Math.cos(x * .33 - y * .39) * Math.sin(x * .26 + y * .33) * 3
      const shade = drift + (rng() - .58) * 11 + (rng() > .96 ? 6 : 0)
      const i = 4 * (y * mapSize + x)
      grain.data[i] = 241 + shade
      grain.data[i + 1] = 244 + shade
      grain.data[i + 2] = 249 + shade
      grain.data[i + 3] = 255
    }
  }
  ctx.putImageData(grain, 0, 0)
  return map
}

function projection(piece: Piece) {
  const q = new THREE.Quaternion().fromArray(piece.quat)
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q)
  const angle = Math.atan2(normal.z, normal.x)
  return { x: piece.pos[0], z: piece.pos[2], dx: Math.cos(angle), dz: Math.sin(angle), angle }
}

function spill(ctx: CanvasRenderingContext2D, pieces: Piece[]) {
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, mapSize, mapSize)
  ctx.globalCompositeOperation = 'lighter'
  const pixels = mapSize / diameter
  for (const piece of pieces) {
    if (getPart(piece.part)?.kind !== 'window') continue
    const { x, z, angle } = projection(piece)
    const height = Math.max(0, piece.pos[1] + .5 * piece.size[1])
    const reach = Math.min(9, 3.0 + .32 * height)
    const width = Math.min(8, .42 * piece.size[0] + .13 * height + .45)
    const intensity = Math.max(.10, .77 - .026 * height)
    ctx.save()
    ctx.translate((x + BOARD_RADIUS_CM) * pixels, (z + BOARD_RADIUS_CM) * pixels)
    ctx.rotate(angle)
    ctx.translate((.58 * reach + .32 * piece.size[2]) * pixels, 0)
    ctx.scale(.62 * reach * pixels, width * pixels)
    const halo = ctx.createRadialGradient(-.3, 0, 0, 0, 0, 1)
    halo.addColorStop(0, `rgba(255,177,89,${intensity})`)
    halo.addColorStop(.40, `rgba(246,140,67,${intensity * .59})`)
    halo.addColorStop(1, 'rgba(237,116,57,0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(0, 0, 1, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

/** A board-local cover. Its main surface meets the rules' zero-height feet. */
export function createSnow(board: THREE.Group) {
  const { geometry, positions, base } = surface()
  const diffuse = powderMap()
  const light = mapCanvas()
  const material = new THREE.MeshStandardMaterial({
    map: diffuse, bumpMap: diffuse, bumpScale: .065, roughness: .90, emissive: 0xffffff, emissiveMap: light.map, emissiveIntensity: .56,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.receiveShadow = true
  board.add(mesh)

  const banks = new Float32Array(positions.count)
  const relief = new Float32Array(positions.count)
  const margin = 1.45
  const bankReach = 2.65

  function blendBank(piece: Piece, protect: boolean) {
    const { x, z, dx, dz } = projection(piece)
    const wide = piece.size[0] * .5
    const deep = piece.size[2] * .5
    const border = protect ? margin * 2 : bankReach
    const limit = Math.hypot(wide, deep) + border
    // The two rim rings form a fixed soft edge against the board.
    for (let vertex = 0; vertex <= (rings - 2) * sectors; vertex++) {
      const slot = 3 * vertex
      const px = base[slot]! - x
      const pz = base[slot + 2]! - z
      if (Math.abs(px) > limit || Math.abs(pz) > limit || (protect && !banks[vertex])) continue
      const lengthwise = Math.max(0, Math.abs(px * dz - pz * dx) - wide)
      const outward = Math.max(0, Math.abs(px * dx + pz * dz) - deep)
      const distance = Math.hypot(lengthwise, outward)
      if (protect) {
        relief[vertex] = Math.min(relief[vertex]!, THREE.MathUtils.smoothstep(distance, margin, border))
      } else {
        const wobble = .88 + .12 * Math.sin(base[slot]! * 3.1 + base[slot + 2]! * 2.4)
        const top = bankHeight * wobble * (1 - THREE.MathUtils.smoothstep(distance, 0, border))
        banks[vertex] = Math.max(banks[vertex]!, top)
      }
    }
  }

  function refresh(pieces: Iterable<Piece>) {
    const settled = [...pieces]
    const feet = settled.filter(piece => piece.on === 'board')
    const isWall = (piece: Piece) => {
      const kind = getPart(piece.part)?.kind
      return kind === 'wall' || kind === 'gable' || kind === 'tower'
    }
    banks.fill(0)
    relief.fill(1)
    for (const piece of feet) if (isWall(piece)) blendBank(piece, false)
    for (const piece of settled) {
      if (piece.pos[1] < .2 && !isWall(piece)) blendBank(piece, true)
    }
    for (let i = 0; i < positions.count; i++) positions.setY(i, base[3 * i + 1]! + banks[i]! * relief[i]!)
    positions.needsUpdate = true
    geometry.computeVertexNormals()
    spill(light.ctx, settled)
    light.map.needsUpdate = true
  }

  spill(light.ctx, [])
  light.map.needsUpdate = true
  return {
    geometry, refresh,
    textureBytes: Math.ceil(2 * mapSize ** 2 * 4 * 4 / 3),
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
      diffuse.dispose()
      light.map.dispose()
    },
  }
}
