import * as THREE from 'three'
import { box, merged, pigmented, plate, random, rounded } from './geometry.ts'

type Point = [number, number]

export function roofBase(color: string, top: number) {
  return pigmented(box(0, 0.5, (top - 0.5) / 2, 1, 1, top + 0.5), color, 0.12, true)
}

// In panel coordinates +y is uphill and +z is out of the roof. A tile
// feathers into the roof above, with a thicker, toasted lip downslope.
function laidTile(
  outline: readonly Point[], center: Point, halfSize: Point,
  angle: number, lift: number, shade: string, base: number,
) {
  const positions: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const count = outline.length
  const cosine = Math.cos(angle)
  const sine = Math.sin(angle)
  const color = new THREE.Color(shade).multiplyScalar(.96 + .09 * Math.sin(center[0] * 67 + center[1] * 39))

  function vertex(x: number, y: number, z: number, light: number) {
    const dx = x * halfSize[0]
    const dy = y * halfSize[1]
    const px = THREE.MathUtils.clamp(center[0] + dx * cosine - dy * sine, -.5, .5)
    const py = THREE.MathUtils.clamp(center[1] + dx * sine + dy * cosine, 0, 1)
    positions.push(px, py, z)
    uvs.push(px + .5, py)
    colors.push(color.r * light, color.g * light, color.b * light)
  }

  for (const [x, y] of outline) vertex(x, y, base, .67 + .16 * (y + 1) / 2)
  for (const [x, y] of outline) {
    const uphill = (y + 1) / 2
    const height = base + lift * (1 - .8 * uphill)
    vertex(x * .81, y * .86, height, .88 + .1 * uphill)
  }
  vertex(0, -.08, base + .71 * lift, 1.07)

  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count
    indices.push(i, next, count + i, next, count + next, count + i, count + i, count + next, 2 * count)
  }

  return roofSurface(positions, uvs, colors, indices)
}

function roofSurface(positions: number[], uvs: number[], colors: number[], indices: number[]) {
  const geometry = new THREE.BufferGeometry().setIndex(indices)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

export function gingerShingles() {
  const shingles = [
    pigmented(plate(rounded(-.489, .01, .978, .98, .01), .7, -.15, .01, .065), '#883d22', .08, true),
  ]
  const palette = ['#be794c', '#c18256', '#c59065', '#b77a51', '#c99c75', '#c79069', '#bb8050']
  const outline: Point[] = [
    [-.84, -.91], [-.36, -1], [.51, -.96], [.91, -.79], [1, -.48],
    [.94, .80], [.73, 1], [-.82, .96], [-.96, .76], [-1, -.64],
  ]
  const next = random(88)
  for (let row = 0; row < 7; row++) {
    for (let column = 0; column <= 7; column++) {
      const x = -.5 + (column + (row % 2 ? 0 : .5)) / 7 + (next() - .5) * .014
      const y = .066 + .142 * row + (next() - .5) * .018
      if (x > .57) continue
      const width = .073 + next() * .01
      const height = .086 + next() * .014
      const angle = (next() - .5) * .16
      const lift = .24 + next() * .085
      const shade = palette[Math.floor(next() * palette.length)]!
      shingles.push(laidTile(outline, [x, y], [width, height], angle, lift, shade, .202))
    }
  }
  return merged(shingles)
}

export function almondSlices() {
  const slices = [roofBase('#9f6540', .19)]
  const palette = ['#f6dcac', '#e8c18c', '#f0d1a2', '#f5e1b9', '#d8aa72']
  const outline: Point[] = Array.from({ length: 12 }, (_, i) => {
    const theta = i / 12 * Math.PI * 2
    const y = Math.sin(theta)
    return [
      Math.cos(theta) * (1 - .20 * Math.abs(y)) + .14 * y ** 2,
      y * (y < 0 ? 1 : .94),
    ]
  })
  const next = random(141)
  for (let row = 0; row < 5; row++) {
    for (let column = 0; column <= 8; column++) {
      const x = -.5 + (column + (row % 2 ? 0 : .5)) / 8 + (next() - .5) * .024
      const y = .115 + .192 * row + (next() - .5) * .034
      if (x > .56) continue
      const width = .066 + next() * .016
      const height = .108 + next() * .025
      const angle = (next() - .5) * .42 - .045
      const lift = .22 + next() * .09
      const shade = palette[Math.floor(next() * palette.length)]!
      slices.push(laidTile(outline, [x, y], [width, height], angle, lift, shade, .192))
    }
  }
  return merged(slices)
}

export function wheatThatch() {
  const layers = [roofBase('#9c602e', .19)]
  const straw = ['#c58e48', '#ecbc77', '#ba7c3d', '#d29851', '#e1ab63', '#b37d45', '#edc08b']
  const next = random(182)
  const positions: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const color = new THREE.Color()
  const knots = [0, .17, .53, 1]

  for (let course = 0; course < 3; course++) {
    for (let strand = 0; strand < 58; strand++) {
      const x = (strand + .5) / 58 - .5 + (next() - .5) * .012
      const fan = (next() - .5) * .058
      const curl = (next() - .5) * .037
      const foot = course * .309 + (next() - .5) * .113
      const length = .37 + next() * .115
      const half = .006 + next() * .008
      const height = .17 + next() * .15
      color.set(straw[Math.floor(next() * straw.length)]!)
      const start = positions.length / 3
      for (const [ring, t] of knots.entries()) {
        const cx = x + fan * t + curl * Math.sin(t * Math.PI)
        const y = THREE.MathUtils.clamp(foot + t * length, 0, 1)
        const width = half * (ring === 0 ? .38 : ring === 3 ? .30 : 1)
        // Curl the cut end into the base so it reads as straw rather than an open strip.
        const z = ring === 0 ? .185 : .19 + height * (1 - t)
        for (const side of [-1, 0, 1]) {
          const px = THREE.MathUtils.clamp(cx + side * width, -.5, .5)
          positions.push(px, y, z - Math.abs(side) * .085 * (1 - t))
          uvs.push(px + .5, y)
          const tint = side === 0 ? 1 : .66 + t * .12
          colors.push(color.r * tint, color.g * tint, color.b * tint)
        }
        if (ring === 0) continue
        const i = start + ring * 3
        for (const side of [0, 1]) {
          const left = i + side - 3
          indices.push(left, left + 1, left + 3, left + 1, left + 4, left + 3)
        }
      }
    }
  }

  layers.push(roofSurface(positions, uvs, colors, indices))
  return merged(layers)
}
