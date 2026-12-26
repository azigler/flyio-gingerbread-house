import * as THREE from 'three'
import {
  type PartTools, blob, merged, pigmented, piping,
} from './geometry.ts'

const ivory = '#f9e9d4'
const darkChocolate = '#562c23'

type Profile = [radius: number, height: number][]

function lathe(profile: Profile, sides: number) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides)
}

// Duplicate the edges of each dark stripe so its color stays crisp when small.
// The colored sectors continue from the swirl down the edge of the disk.
function peppermint() {
  const rings = [
    { radius: 0, y: 0, turn: 0, normal: [0, -1] },
    { radius: 0.45, y: 0, turn: -0.19, normal: [0.55, -0.85] },
    { radius: 0.50, y: 0.22, turn: -0.13, normal: [1, 0] },
    { radius: 0.49, y: 0.78, turn: 0.02, normal: [1, 0] },
    { radius: 0.44, y: 0.99, turn: 0.20, normal: [0.35, 0.94] },
    { radius: 0.22, y: 1, turn: 0.53, normal: [0, 1] },
    { radius: 0, y: 1, turn: 1.16, normal: [0, 1] },
  ]
  const sides = 20
  const positions: number[] = []
  const normals: number[] = []
  const uv: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const color = new THREE.Color()

  for (let sector = 0; sector < sides; sector++) {
    const stripe = sector % 4 === 0
    const start = positions.length / 3
    for (const [index, ring] of rings.entries()) {
      color.set(stripe ? (index < 3 ? '#a12638' : '#d63b46') : (index < 3 ? '#eed0ad' : '#fff3dc'))
      for (let edge = 0; edge < 2; edge++) {
        const theta = (sector + edge) / sides * Math.PI * 2 + ring.turn
        const x = Math.sin(theta)
        const z = Math.cos(theta)
        positions.push(ring.radius * x, ring.y, ring.radius * z)
        normals.push(ring.normal[0]! * x, ring.normal[1]!, ring.normal[0]! * z)
        uv.push((sector + edge) / sides, index / (rings.length - 1))
        colors.push(color.r, color.g, color.b)
      }

      if (index === 0) continue
      const a = start + (index - 1) * 2
      if (rings[index - 1]!.radius > 0) indices.push(a, a + 1, a + 2)
      if (ring.radius > 0) indices.push(a + 1, a + 3, a + 2)
    }
  }

  return new THREE.BufferGeometry().setIndex(indices)
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
}

function chocolatePebbles() {
  const stones = [
    { x: -0.22, z: -0.34, wide: 0.24, tall: 0.78, deep: 0.14, tone: '#704133' },
    { x: 0.20, z: -0.19, wide: 0.27, tall: 0.96, deep: 0.16, tone: '#4c2923' },
    { x: -0.17, z: -0.01, wide: 0.29, tall: 0.83, deep: 0.16, tone: '#65392f' },
    { x: 0.21, z: 0.15, wide: 0.23, tall: 0.78, deep: 0.14, tone: '#885439' },
    { x: -0.15, z: 0.30, wide: 0.28, tall: 0.9, deep: 0.17, tone: '#552b26' },
    { x: 0.25, z: 0.39, wide: 0.20, tall: 0.63, deep: 0.095, tone: '#733f30' },
  ]
  return merged(stones.map(({ x, z, wide, tall, deep, tone }, index) => {
    const stone = new THREE.SphereGeometry(1, 6, 3)
      .scale(wide, tall / 2, deep).rotateY(0.17 * (index % 3 - 1)).translate(x, tall / 2, z)
    return pigmented(stone, (_x, y) => y < tall * 0.23 ? darkChocolate : tone, 0.12)
  }))
}

function pipedShells() {
  const shells: THREE.BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const shell = new THREE.SphereGeometry(1, 8, 4)
    const position = shell.getAttribute('position')
    for (let j = 0; j < position.count; j++) {
      const x = position.getX(j)
      const y = position.getY(j)
      const z = position.getZ(j)
      const ridge = 0.90 + 0.10 * Math.cos(Math.atan2(z, x) * 4)
      const swell = ridge * (0.70 + 0.30 * y)
      position.setXYZ(j, -0.39 + i * 0.193 + x * 0.113 * swell - 0.038 * y,
        0.44 + y * (0.44 - 0.018 * (i % 3)), z * 0.48 * swell)
    }
    shell.computeVertexNormals()
    shells.push(pigmented(shell, (_x, y) => y < 0.44 ? '#dfc2a4' : ivory, 0.10))
  }
  return merged(shells)
}

function longDrips() {
  const drops = [
    { x: -0.33, end: 0.04, wide: 0.106 },
    { x: -0.08, end: 0.19, wide: 0.095 },
    { x: 0.15, end: 0.39, wide: 0.075 },
    { x: 0.33, end: 0.27, wide: 0.085 },
  ]
  return merged([
    pigmented(piping([
      [-0.44, 0.89, 0], [-0.24, 0.92, 0], [0.03, 0.88, 0], [0.23, 0.91, 0], [0.44, 0.94, 0],
    ], 0.065, 0.01, 6.2, 8, 5), ivory, 0.08),
    ...drops.map(({ x, end, wide }) => {
      const drip = lathe([[0, 0], [wide * 0.42, 0.15], [wide * 0.69, 0.56], [wide, 0.92], [0, 1]], 6)
        .scale(1, 0.96 - end, 3.7).translate(x, end, 0.025)
      return pigmented(drip, (_x, y) => y < 0.24 ? '#fff5e5' : ivory, 0.07)
    }),
  ])
}

export function applyGroup1({ register, candy, icing }: PartTools) {
  register('chocolate pebbles', { geometry: chocolatePebbles(), material: icing })
  register('peppermint', { geometry: peppermint(), material: candy })
  register('piped shells', { geometry: pipedShells(), material: icing })
  register('long drips', { geometry: longDrips(), material: icing })
}

function deepSnow() {
  const snow = lathe([[0, 0], [0.40, 0], [0.50, 0.25], [0.46, 0.65], [0.33, 0.93], [0.14, 0.99], [0, 0.96]], 22)
  const position = snow.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const theta = Math.atan2(z, x)
    const ripple = 0.90 + 0.061 * Math.sin(theta * 5 + 0.34) + 0.039 * Math.cos(theta * 7)
    const smallBank = 0.21 * Math.sin(theta * 3 + 0.8) + 0.07 * Math.cos(theta * 9)
    const radius = Math.hypot(x, z)
    position.setXYZ(i, x * ripple + 0.025 * y, y * (1 + smallBank * radius), z * ripple - 0.044 * y)
  }
  snow.computeVertexNormals()
  return pigmented(snow, (_x, y) => y > 0.86 ? '#fff4ec' : y > 0.38 ? '#ecf0ec' : '#d0dfdc', 0.035)
}

export function applyGroup2({ register, candy, icing }: PartTools) {
  register('deep snow', { geometry: deepSnow(), material: icing })
  register('sugar pearls', {
    geometry: pigmented(blob(0, 0.5, 0, 0.49, 0.5, 0.49, 12),
      (x, y) => y > 0.57 ? '#fff4e6' : x < 0 ? '#e8d4df' : '#dddbe2', 0.04),
    material: candy,
  })
}
