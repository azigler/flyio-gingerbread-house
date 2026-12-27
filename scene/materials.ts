import * as THREE from 'three'
import { getPart } from '../rules/parts.ts'
import { icingGeometry, redIcing } from './icing.ts'
import { longDrips } from './parts/sweets.ts'
import type { createParts, PartMesh } from './parts.ts'
import { randomStream } from './room.ts'

const crumbSize = 256
const bakedWalls = new Set(['plain wall', 'gable wall', 'stepped front'])

function surface() {
  const canvas = document.createElement('canvas')
  canvas.width = crumbSize
  canvas.height = crumbSize
  return canvas.getContext('2d')!
}

function map(ctx: CanvasRenderingContext2D, colorSpace: THREE.ColorSpace) {
  const texture = new THREE.CanvasTexture(ctx.canvas)
  texture.colorSpace = colorSpace
  return texture
}

function pores() {
  const rng = randomStream(7286)
  return Array.from({ length: 1100 }, (_, i) => {
    const bubble = i < 38
    return {
      x: rng() * crumbSize, y: rng() * crumbSize, angle: rng() * Math.PI,
      radius: bubble ? 2.1 + 2.8 * rng() : .48 + 1.45 * rng() ** 2,
      weight: .39 + .57 * rng(),
      bubble,
    }
  })
}

function stipple(ctx: CanvasRenderingContext2D, crumbs: ReturnType<typeof pores>, heightMap = false) {
  for (const { x, y, angle, radius, weight, bubble } of crumbs) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale(1, .72 + .18 * Math.cos(angle * 3))
    const profile = ctx.createRadialGradient(-radius * .16, -radius * .20, 0, 0, 0, radius)
    if (heightMap) {
      profile.addColorStop(0, bubble ? '#c8c8c8' : '#434343')
      profile.addColorStop(.57, bubble ? '#a4a4a4' : '#575757')
      profile.addColorStop(1, '#80808000')
    } else {
      profile.addColorStop(0, bubble ? '#ffc4879a' : '#4f2a17b8')
      profile.addColorStop(bubble ? .55 : .36, bubble ? '#f0a16b40' : '#6b371e9c')
      profile.addColorStop(.82, bubble ? '#59291562' : '#ffe5ae6c')
      profile.addColorStop(1, '#d49b6200')
    }
    ctx.globalAlpha = weight
    ctx.fillStyle = profile
    ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius)
    ctx.restore()
  }
}

function crumbBump(crumbs: ReturnType<typeof pores>) {
  const ctx = surface()
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, crumbSize, crumbSize)
  stipple(ctx, crumbs, true)
  return map(ctx, THREE.NoColorSpace)
}

/** Find the distance to the baked edge from the actual silhouette in the new front UVs. */
function crustDistance(geometry: THREE.BufferGeometry) {
  const ctx = surface()
  const uv = geometry.getAttribute('uv')
  const index = geometry.getIndex()
  const pointCount = index?.count ?? uv.count
  const x = (i: number) => uv.getX(index?.getX(i) ?? i) * crumbSize
  const y = (i: number) => (1 - uv.getY(index?.getX(i) ?? i)) * crumbSize
  ctx.beginPath()
  for (let i = 0; i < pointCount; i += 3) {
    const ax = x(i), ay = y(i), bx = x(i + 1), by = y(i + 1), cx = x(i + 2), cy = y(i + 2)
    // Every projected face winds the same way, so overlapping faces fill the silhouette.
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(area) < .001) continue
    ctx.moveTo(ax, ay)
    ctx.lineTo(area > 0 ? bx : cx, area > 0 ? by : cy)
    ctx.lineTo(area > 0 ? cx : bx, area > 0 ? cy : by)
    ctx.closePath()
  }
  ctx.fill()
  const mask = ctx.getImageData(0, 0, crumbSize, crumbSize).data
  const d = new Float32Array(crumbSize ** 2)
  for (let i = 0; i < d.length; i++) {
    const col = i % crumbSize
    const row = Math.floor(i / crumbSize)
    d[i] = col === 0 || row === 0 || col === crumbSize - 1 || row === crumbSize - 1 || mask[i * 4 + 3]! < 128 ? 0 : crumbSize
  }
  // A two-pass chamfer distance keeps the darker edge narrow at the gable slants.
  for (const sign of [1, -1]) {
    const offsets = [-sign, -crumbSize * sign, (-crumbSize - 1) * sign, (-crumbSize + 1) * sign]
    for (let row = 1; row < crumbSize - 1; row++) {
      for (let col = 1; col < crumbSize - 1; col++) {
        const i = sign > 0 ? row * crumbSize + col : d.length - 1 - row * crumbSize - col
        d[i] = Math.min(d[i]!, d[i + offsets[0]!]! + 1, d[i + offsets[1]!]! + 1,
          d[i + offsets[2]!]! + Math.SQRT2, d[i + offsets[3]!]! + Math.SQRT2)
      }
    }
  }
  return d
}

function biscuit(geometry: THREE.BufferGeometry, crumbs: ReturnType<typeof pores>) {
  const ctx = surface()
  const distance = crustDistance(geometry)
  const color = ctx.createImageData(crumbSize, crumbSize)
  const rng = randomStream(723)
  for (let y = 0; y < crumbSize; y++) {
    for (let x = 0; x < crumbSize; x++) {
      const texel = y * crumbSize + x
      const d = distance[texel]!
      const toast = Math.exp(-d / 21) + .28 * Math.exp(-d / 4)
      const mottling = 13 * Math.sin(x * .043 + y * .051) * Math.cos(y * .062 - x * .079)
        + 8 * Math.cos(x * .096 - y * .124) * Math.sin(y * .055 + x * .074)
        + 4 * Math.sin(x * .25 + y * .18) + 15 * (rng() - .5)
      const i = texel * 4
      color.data[i] = 198 - 65 * toast + mottling
      color.data[i + 1] = 117 - 57 * toast + .88 * mottling
      color.data[i + 2] = 65 - 35 * toast + .65 * mottling
      color.data[i + 3] = 255
    }
  }
  ctx.putImageData(color, 0, 0)
  stipple(ctx, crumbs)
  return map(ctx, THREE.SRGBColorSpace)
}

function frontUV(source: THREE.BufferGeometry) {
  const geometry = source.clone()
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const positions = geometry.getAttribute('position')
  const uv = new Float32Array(2 * positions.count)
  for (let i = 0; i < positions.count; i++) {
    uv[i * 2] = (positions.getX(i) - min.x) / (max.x - min.x)
    uv[i * 2 + 1] = (positions.getY(i) - min.y) / (max.y - min.y)
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return geometry
}

export function finishPastry(base: ReturnType<typeof createParts>) {
  const whiteIcing = new THREE.MeshStandardMaterial({
    name: 'Royal icing', vertexColors: true, roughness: .48,
    emissive: '#fef0db', emissiveIntensity: .105,
  })
  const dripOnRoof = [{ geometry: longDrips(true), material: whiteIcing }]
  const redOnTop = [{ geometry: redIcing('top'), material: whiteIcing }]
  const geometry = new Set<THREE.BufferGeometry>([...dripOnRoof, ...redOnTop].map(mesh => mesh.geometry))
  const materials = new Set<THREE.Material>([whiteIcing])
  const textures = new Set<THREE.Texture>()
  const iced = new Map<string, readonly PartMesh[]>()
  const uniced = new Map<string, readonly PartMesh[]>()
  const crumbs = pores()
  const bump = crumbBump(crumbs)
  textures.add(bump)

  for (const name of base.keys) {
    const part = getPart(name)
    const definition = base.prototype(name)
    const body = definition[0]
    if (!part || !body) continue
    let meshes = definition
    if (bakedWalls.has(name)) {
      const crust = frontUV(body.geometry)
      const color = biscuit(crust, crumbs)
      const crumb = new THREE.MeshStandardMaterial({ map: color, bumpMap: bump, bumpScale: .32, roughness: .87 })
      meshes = [{ geometry: crust, material: crumb }, ...definition.slice(1)]
      geometry.add(crust)
      materials.add(crumb)
      textures.add(color)
    }
    if (part.kind === 'window') {
      meshes = meshes.map(mesh => {
        if (!(mesh.material instanceof THREE.MeshStandardMaterial) || mesh.material.emissiveIntensity === 0
          || mesh.material.emissive.getHex() === 0) return mesh
        const pane = mesh.material.clone()
        pane.emissive.set('#ffbd71')
        pane.emissiveIntensity = .86
        materials.add(pane)
        return { ...mesh, material: pane }
      })
    }
    const pipes = icingGeometry(part, body.geometry)
    if (pipes) {
      geometry.add(pipes)
      // Replace the narrow stock strips on the shingles with the thicker border.
      if (name === 'ginger shingles') meshes = meshes.slice(0, 1)
      iced.set(name, [...meshes, { geometry: pipes, material: whiteIcing }])
    }
    uniced.set(name, meshes)
  }

  return {
    keys: base.keys,
    royalIcing: whiteIcing,
    update: base.update,
    dripOnRoof,
    redOnTop,
    prototype(name: string, pipe = true) {
      const canonical = getPart(name)?.name ?? name
      return (pipe ? iced.get(canonical) : undefined) ?? uniced.get(canonical) ?? base.prototype(name)
    },
    dispose() {
      for (const mesh of geometry) mesh.dispose()
      for (const material of materials) material.dispose()
      for (const texture of textures) texture.dispose()
      base.dispose()
    },
    textureBytes: base.textureBytes + Math.ceil(textures.size * crumbSize ** 2 * 4 * 4 / 3),
  }
}
