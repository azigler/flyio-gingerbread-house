import * as THREE from 'three'
import { type PartTools, box, merged, pigmented } from './geometry.ts'

type Point = [number, number, number]

const cream = '#f3ddbd'
const biscuitEdge = '#995130'

function disk(radius: number, depth: number, y: number, z: number, sides = 16) {
  return new THREE.CylinderGeometry(radius, radius, depth, sides)
    .rotateX(Math.PI / 2)
    .translate(0, y, z)
}

function brace(start: [number, number], end: [number, number], z: number, width: number, depth: number) {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  return box(0, 0, 0, Math.hypot(dx, dy), width, depth)
    .rotateZ(Math.atan2(dy, dx))
    .translate((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, z)
}

function roofBase(color: string, top: number) {
  return pigmented(box(0, 0.5, (top - 0.5) / 2, 1, 1, top + 0.5), color, 0.12, true)
}

function triangles(points: Point[]) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap(([x, y]) => [x + 0.5, y]), 2))
  geometry.computeVertexNormals()
  return geometry
}

function ridgeTile(x: number, y: number, width: number, height: number, base: number, top: number, color: string) {
  const ring = (inset: number, z: number): [Point, Point, Point, Point] => [
    [x - width / 2 + inset, y - height / 2 + inset, z],
    [x + width / 2 - inset, y - height / 2 + inset, z],
    [x + width / 2 - inset, y + height / 2 - inset, z],
    [x - width / 2 + inset, y + height / 2 - inset, z],
  ]
  const lower = ring(0, base)
  const upper = ring(0.017, top)
  const points = [upper[0], upper[1], upper[2], upper[0], upper[2], upper[3]]
  for (let side = 0; side < lower.length; side++) {
    const next = (side + 1) % lower.length
    points.push(lower[side]!, lower[next]!, upper[next]!, lower[side]!, upper[next]!, upper[side]!)
  }
  return pigmented(triangles(points), color, 0.06)
}

export function applyGroup1({ register, icing, candy, pane }: PartTools) {
  register('round window', {
    geometry: merged([
      pigmented(disk(0.5, 0.54, 0.5, -0.02), biscuitEdge, 0.10),
      pigmented(disk(0.442, 0.20, 0.5, 0.26), cream, 0.07),
      pigmented(brace([-.326, .484], [.326, .512], .477, .062, .055), cream),
      pigmented(brace([.012, .174], [-.015, .828], .478, .061, .055), cream),
    ]),
    material: icing,
  }, {
    geometry: pigmented(disk(0.338, 0.102, 0.5, 0.389), (_x, y) => y > 0.57 ? '#fed685' : '#e78b38'),
    material: pane,
  })

  const shutters = [
    pigmented(box(0, 0.51, -0.025, 0.54, 0.85, 0.64), '#81432c', 0.10),
    pigmented(box(0, 0.51, 0.292, 0.472, 0.73, 0.116), cream),
    pigmented(box(0, 0.126, 0.32, 0.534, 0.089, 0.29), cream),
    pigmented(brace([-.179, .499], [.177, .511], .488, .052, .052), cream),
    pigmented(brace([-.005, .203], [.008, .804], .486, .049, .052), cream),
  ]
  for (const side of [-1, 1]) {
    const shutter = [
      pigmented(box(0, 0.49, 0, 0.225, 0.725, 0.22), '#234d41', 0.13),
      pigmented(box(0, 0.159, 0.11, 0.204, 0.08, 0.075), '#467960'),
      pigmented(box(0, 0.819, 0.11, 0.204, 0.08, 0.075), '#467960'),
    ]
    for (const y of [0.277, 0.386, 0.495, 0.604, 0.713]) {
      shutter.push(pigmented(box(0, 0, 0, 0.177, 0.078, 0.05).rotateX(-0.32)
        .translate(0, y, 0.125), '#558368', 0.09))
    }
    shutters.push(...shutter.map(slat => slat.rotateY(side * -0.36).translate(side * 0.375, 0, 0.26)))
  }
  register('shuttered window', { geometry: merged(shutters), material: icing }, {
    geometry: pigmented(box(0, 0.51, 0.392, 0.365, 0.616, 0.112), '#f5a95a', 0.09),
    material: pane,
  })

  const chocolate = [roofBase('#3e201b', 0.19)]
  const cocoa = ['#633529', '#522a23', '#5b2c25', '#65382d', '#4d261e']
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) {
      const color = cocoa[(row * 2 + column * 3) % cocoa.length]
      chocolate.push(ridgeTile((column - 1.5) * 0.25, (row + 0.5) * 0.25, 0.226, 0.228,
        0.19, 0.44 + 0.02 * ((row + column) % 2), color ?? cocoa[0]!))
    }
  }
  register('chocolate squares', { geometry: merged(chocolate), material: candy })
}
