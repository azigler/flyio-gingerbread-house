import * as THREE from 'three'
import { type PartTools, box, merged, outline, pigmented, plate } from './geometry.ts'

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
  const neighbours = [1, 2, 3, 0] as const
  for (const side of [0, 1, 2, 3] as const) {
    const next = neighbours[side]
    points.push(lower[side], lower[next], upper[next], lower[side], upper[next], upper[side])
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
        0.19, 0.44 + 0.02 * ((row + column) % 2), color ?? '#633529'))
    }
  }
  register('chocolate squares', { geometry: merged(chocolate), material: candy })
}

function ringTower() {
  const profile = [
    [0, 0], [.475, 0], [.499, .025], [.472, .051],
    [.441, .065], [.427, .36], [.435, .66], [.444, .905],
    [.489, .925], [.497, .965], [.474, .994], [0, .994],
  ]
  return pigmented(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 12),
    (x, y, z, u) => {
      if (y < .051 || y > .92) return y > .95 ? '#b57543' : '#8d4d30'
      const toasted = Math.sin(u * 57) + Math.cos(y * 28 + x * 7 - z * 9)
      return toasted > .3 ? '#b56c41' : '#a45d36'
    }, 0.12, true)
}

function waffleCone() {
  // The oblique diamonds meet all the way around the cone. Their centers sit
  // slightly inward so the pattern reads in light as well as in baked color.
  const count = 10
  const levels = 6
  const step = Math.PI * 2 / count
  const rim = (height: number) => .494 - height * .463
  const point = (angle: number, level: number, inset = 0): Point => {
    const y = level / levels * .956
    const radius = rim(y) - inset
    return [Math.sin(angle) * radius, y, Math.cos(angle) * radius]
  }
  const faces: Point[] = []
  for (let row = 0; row <= levels; row++) {
    for (let column = 0; column < count; column++) {
      const angle = (column + .5 * (row % 2)) * step
      const middle = point(angle, row, .008)
      const left = point(angle - step / 2, row)
      const right = point(angle + step / 2, row)
      if (row > 0) {
        const bottom = point(angle, row - 1)
        faces.push(left, bottom, middle, bottom, right, middle)
      }
      if (row < levels) {
        const top = point(angle, row + 1)
        faces.push(right, top, middle, top, left, middle)
      }
    }
  }
  for (let column = 0; column < count; column++) {
    const angle = (column - .5) * step
    const next = angle + step
    faces.push(point(next, 0), point(angle, 0), [0, 0, 0])
    faces.push(point(angle, levels), point(next, levels), [0, 1, 0])
  }
  return pigmented(triangles(faces), (x, y, z) => {
    const inset = rim(y) - Math.hypot(x, z)
    return inset > .003 && y < .95 ? '#9e5927' : y > .94 ? '#c9904d' : '#e2ad62'
  }, 0.10, true)
}

function wheatThatch() {
  const backing = roofBase('#a56c35', 0.19)
  const straw = ['#d19b53', '#edbc74', '#ae7336', '#c68a47', '#ecb468', '#d49a4e', '#b9813f']
  const layers: THREE.BufferGeometry[] = [backing]
  for (let line = 0; line < 26; line++) {
    const x = (line - 12.5) / 26
    const bend = Math.sin(line * 6.7) * .011
    const width = .037 + .005 * Math.cos(line * 7)
    const lower = .003 + (1 + Math.sin(line * 9)) * .023
    const top = .997 - (1 + Math.cos(line * 6)) * .021
    const z = .402 + .065 * Math.sin(line * 8.7)
    const a: Point = [x - width / 2, lower, .193]
    const b: Point = [x + width / 2, lower + .005, .193]
    const c: Point = [x + width / 2 + bend, top, .197]
    const d: Point = [x - width / 2 + bend, top - .016, .197]
    const e: Point = [x + bend * .3, lower + .026, z]
    const f: Point = [x + bend * .74, top - .026, z - .024]
    layers.push(pigmented(triangles([a, b, e, a, e, f, a, f, d, b, c, f, b, f, e, d, f, c]),
      straw[line % straw.length]!, .13, true))
  }
  return merged(layers)
}

function almondSlices() {
  const slices = [roofBase('#965d36', .21)]
  for (let row = 0; row < 5; row++) {
    for (let column = 0; column < 6; column++) {
      const x = (column - 2.5) * .162 + Math.sin(row * 4 + column * 2) * .013
      const y = .11 + row * .188 + Math.cos(row * 3 - column) * .012
      const angle = Math.sin(column * 2.7 + row * 1.9) * .32
      const point = (dx: number, dy: number, z: number): Point => [
        x + dx * Math.cos(angle) - dy * Math.sin(angle),
        y + dx * Math.sin(angle) + dy * Math.cos(angle),
        z,
      ]
      const edge = [
        point(-.024, -.087, .216), point(.037, -.065, .218), point(.066, .001, .22),
        point(.019, .087, .216), point(-.027, .085, .216), point(-.066, .018, .22),
      ]
      const center = point(0, -.013, .42 + Math.sin(row + column) * .021)
      const faces: Point[] = []
      for (let side = 0; side < edge.length; side++) faces.push(edge[side]!, edge[(side + 1) % edge.length]!, center)
      slices.push(pigmented(triangles(faces), (_x, _y, z) => z < .32
        ? '#bb814e' : column % 3 ? '#f7dcb2' : '#dfb67d', .11, true))
    }
  }
  return merged(slices)
}

function pretzelLogs() {
  const logs: THREE.BufferGeometry[] = []
  for (let row = 0; row < 7; row++) {
    const y = (row + 0.5) / 7
    const width = 0.982 + Math.sin(row * 6.8) * 0.015
    const shape = new THREE.CylinderGeometry(1, 1, width, 8)
      .rotateZ(Math.PI / 2)
      .scale(1, 0.075, 0.5 - 0.027 * (row % 2))
      .translate(Math.sin(row * 6.8) * 0.001, y, 0)
    logs.push(pigmented(shape, (x, height, z) => {
      if (Math.abs(x) > width * .497) return '#b77546'
      if (height - y > .027 && z > 0) return '#b66435'
      return Math.sin(row * 7) > 0 ? '#ab5028' : '#9c4525'
    }, 0.13, true))
    for (let grain = 0; grain < (row % 2 ? 1 : 3); grain++) {
      const x = (grain - 1) * .27 + Math.sin(row * 6.7 + grain) * .11
      logs.push(pigmented(new THREE.TetrahedronGeometry(.022).rotateY(row + grain)
        .scale(.77, .37, 2)
        .translate(x, y + .027 + Math.sin(grain) * .011, .437), '#f7dfbc', .06, true))
    }
  }
  return merged(logs)
}

function barnDoor() {
  const base = outline([
    [-.434, .018], [.438, .018], [.482, .073], [.477, .914],
    [.428, .976], [-.423, .977], [-.478, .932], [-.487, .074],
  ])
  const door = [pigmented(plate(base, .66, -.045, .016, .075, 1), '#61352c', .14)]
  const strips = ['#a83936', '#9a3934', '#af493b', '#a34037', '#b14e3f', '#aa463a']
  for (let column = 0; column < strips.length; column++) {
    const x = (column - 2.5) * .149 + (column < 3 ? -.012 : .012)
    door.push(pigmented(box(x, .492, .31, .139, .868, .132), strips[column]!, .12))
  }
  for (const side of [-1, 1]) {
    const outer = side * .428
    const inner = side * .047
    door.push(
      pigmented(brace([outer, .107], [inner, .876], .414, .067, .082), cream),
      pigmented(brace([inner, .107], [outer, .876], .414, .063, .082), cream),
      pigmented(brace([outer, .085], [outer - side * .005, .906], .398, .075, .103), cream),
      pigmented(disk(.045, .109, .54, .426, 8).translate(side * .094, 0, 0), '#603229'),
    )
  }
  door.push(
    pigmented(brace([-.44, .914], [.436, .921], .424, .082, .109), cream),
    pigmented(brace([-.451, .075], [.453, .067], .405, .071, .107), cream),
  )
  return merged(door)
}

export function applyGroup2({ register, icing, biscuit }: PartTools) {
  register('wheat thatch', { geometry: wheatThatch(), material: biscuit })
  register('almond slices', { geometry: almondSlices(), material: icing })
  register('pretzel logs', { geometry: pretzelLogs(), material: biscuit })

  const arrowSlit = outline([
    [-.048, .571], [.052, .571], [.052, .719], [.012, .778],
    [-.019, .776], [-.048, .727],
  ])
  register('round tower', {
    geometry: merged([
      ringTower(),
      pigmented(plate(arrowSlit, .076, .419, .006, .015, 1), '#502b22', .09, true),
      pigmented(box(0, .571, .435, .142, .022, .084), '#f0c593', .08, true),
    ]),
    material: biscuit,
  })
  register('waffle cone', { geometry: waffleCone(), material: biscuit })
  register('barn door', { geometry: barnDoor(), material: icing })
}

export function applyGroup3({ register, biscuit, candy }: PartTools) {
  const stairs = outline([
    [-.487, .014], [.486, .014], [.486, .572], [.373, .572], [.373, .672],
    [.251, .672], [.251, .77], [.136, .77], [.136, .875], [.068, .875],
    [.068, .987], [-.071, .987], [-.071, .88], [-.149, .88], [-.149, .772],
    [-.265, .772], [-.265, .677], [-.375, .677], [-.375, .576], [-.486, .576],
  ])
  register('stepped front', {
    geometry: pigmented(plate(stairs, 1, 0, .013, .12, 1),
      (_x, _y, z) => Math.abs(z) > .45 ? '#b97146' : '#9d512b', .13, true),
    material: biscuit,
  })

  const colors = ['#c44256', '#ebad42', '#88a947', '#8755a7', '#427f95']
  const tiles = [roofBase('#b0754f', .22)]
  for (let row = 0; row < 5; row++) {
    for (let column = 0; column < 5; column++) {
      const color = colors[(column * 3 + row * 2) % colors.length]!
      const x = (column - 2) * .194 + Math.cos(row * 4 + column) * .006
      const y = (row + .5) * .198 + Math.sin(column * 4 + row) * .008
      const edge: Point[] = Array.from({ length: 8 }, (_, sector) => {
        const angle = sector * Math.PI / 4
        return [x + Math.cos(angle) * .075, y + Math.sin(angle) * .068, .222]
      })
      const top: Point = [x + .006, y - .005, .46]
      const faces: Point[] = []
      for (let sector = 0; sector < edge.length; sector++) {
        faces.push(edge[sector]!, edge[(sector + 1) % edge.length]!, top)
      }
      tiles.push(pigmented(triangles(faces), color, .09))
    }
  }
  register('candy button tiles', { geometry: merged(tiles), material: candy })
}
