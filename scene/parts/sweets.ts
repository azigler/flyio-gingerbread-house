import * as THREE from 'three'
import { blob, merged, type PartTools, pigmented, piping } from './geometry.ts'

const ivory = '#f9e9d4'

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
  ] as const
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
        normals.push(ring.normal[0] * x, ring.normal[1], ring.normal[0] * z)
        uv.push((sector + edge) / sides, index / (rings.length - 1))
        colors.push(color.r, color.g, color.b)
      }

      if (index === 0) continue
      const a = start + (index - 1) * 2
      if (rings[index - 1]?.radius) indices.push(a, a + 1, a + 2)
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
    const stone = new THREE.IcosahedronGeometry(1, 1).rotateY(index * .71)
    const position = stone.getAttribute('position')
    const phase = index * 2.4
    for (let i = 0; i < position.count; i++) {
      const px = position.getX(i)
      const pz = position.getZ(i)
      const t = (position.getY(i) + 1) * .5
      const angle = Math.atan2(pz, px)
      const bulge = .93 + .06 * Math.cos(3 * angle + phase) + .035 * Math.sin(2 * angle - phase)
      const y = Math.max(0, (t - .08) / .92)
      position.setXYZ(i, px * bulge + .10 * t ** 2, 2 * y - 1, pz * bulge)
    }
    stone.scale(wide, tall / 2, deep).rotateY(.13 * (index % 3 - 1)).translate(x, tall / 2, z)
    pigmented(stone, tone, .06)
    const color = stone.getAttribute('color')
    for (let i = 0; i < color.count; i++) {
      const glaze = .73 + .27 * THREE.MathUtils.smoothstep(position.getY(i) / tall, .06, .8)
      color.setXYZ(i, color.getX(i) * glaze, color.getY(i) * glaze, color.getZ(i) * glaze)
    }
    return stone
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

export function longDrips(underEave = false) {
  const streams = [
    { x: -.29, tip: .32, width: .101, bend: -.027, root: .91 },
    { x: -.06, tip: .05, width: .139, bend: .048, root: .94 },
    { x: .29, tip: .45, width: .128, bend: -.053, root: .89 },
  ]
  const lip = piping([
    [-.459, .887, .002], [-.284, .904, -.004], [-.072, .923, -.009],
    [.147, .905, .004], [.338, .882, -.004], [.456, .895, .003],
  ], .063, underEave ? -.26 : -.12, underEave ? 11 : 9, 10, 7)
  const icing = merged([
    // The anchoring bead reaches the nominal wall face at local z = -.5.
    pigmented(lip, (_x, y) => y > .91 ? '#fff8ed' : '#f3dfc6', .045),
    ...streams.map(({ x, tip, width, bend, root }) => {
      const drip = lathe([
        [0, 0], [width * .42, .06], [width * .49, .20], [width * .59, .55],
        [width * .83, .80], [width, .94], [0, 1],
      ], 7)
      const position = drip.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        const rise = position.getY(i)
        const sag = 1 - rise
        position.setXYZ(i,
          x + position.getX(i) + bend * sag ** 2,
          THREE.MathUtils.lerp(tip, root, rise),
          .052 + position.getZ(i) * 2.23 + .08 * sag,
        )
      }
      drip.computeVertexNormals()
      return pigmented(drip, (_x, y) => y < .30 ? '#fffaf0' : '#fff0dc', .065)
    }),
  ])
  // Roof-top drip answers carry a seat at eave level. The same icing hangs
  // below that seat, while a wall answer carries the foot of the decoration.
  if (underEave) icing.translate(0, -.74, 0)
  return icing
}

export function applyGroup1({ register, candy, icing }: PartTools) {
  register('chocolate pebbles', { geometry: chocolatePebbles(), material: icing })
  register('peppermint', { geometry: peppermint(), material: candy })
  register('piped shells', { geometry: pipedShells(), material: icing })
  register('long drips', { geometry: longDrips(), material: icing })
}

function deepSnow() {
  const snow = lathe([
    [0, 0], [.50, 0], [.48, .025], [.44, .19], [.37, .49], [.26, .82], [.12, .98], [0, .99],
  ], 26)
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
  return pigmented(snow, '#f1f4fa', .028)
}

export function applyGroup2({ register, candy, icing }: PartTools) {
  register('deep snow', { geometry: deepSnow(), material: icing })
  register('sugar pearls', {
    geometry: pigmented(blob(0, 0.5, 0, 0.49, 0.5, 0.49, 12),
      (x, y) => y > 0.57 ? '#fff4e6' : x < 0 ? '#e8d4df' : '#dddbe2', 0.04),
    material: candy,
  })
}

function knot() {
  // One path crosses at the center to form the three openings. Height at
  // each crossing gives the strand space to go under the next pass.
  const shape = piping([
    [-0.26, 0.64, -0.22], [-0.07, 0.61, 0.04], [0.13, 0.64, 0.28], [0.32, 0.56, 0.38],
    [0.43, 0.45, 0.21], [0.43, 0.43, -0.13], [0.27, 0.40, -0.36], [0, 0.36, -0.39],
    [-0.28, 0.42, -0.35], [-0.43, 0.47, -0.12], [-0.43, 0.49, 0.22], [-0.29, 0.53, 0.38],
    [-0.11, 0.50, 0.27], [0.08, 0.52, 0.04], [0.28, 0.65, -0.22],
  ], 0.058, 0, 1.06, 24, 5)
  const position = shape.getAttribute('position')
  // Crossings remain low enough for a soft biscuit lying flat.
  for (let i = 0; i < position.count; i++) {
    position.setY(i, (position.getY(i) - 0.305) * 2.25)
  }
  shape.computeVertexNormals()
  return pigmented(shape, (_x, y) => y > 0.55 ? '#b87545' : y > 0.23 ? '#a45b34' : '#814127', 0.09)
}

function candyButton() {
  const tablet = lathe([[0, 0], [0.36, 0], [0.49, 0.26], [0.50, 0.64], [0.39, 0.94], [0, 1]], 12)
  return merged([
    pigmented(tablet, (_x, y) => y > 0.63 ? '#db5656' : '#a33349', 0.07),
    ...[-0.14, 0.14].map(x => pigmented(blob(x, 0.97, 0.05, 0.058, 0.029, 0.064, 6), '#843146')),
  ])
}

function cinnamonStick() {
  const bark = new THREE.CylinderGeometry(0.46, 0.49, 0.985, 10, 1, true).translate(0, 0.493, 0)
  const roll: [number, number, number][] = []
  for (let step = 0; step <= 12; step++) {
    const angle = step * 0.78
    const radius = 0.45 - step * 0.028
    roll.push([Math.cos(angle) * radius, 0.984 - step * 0.002, Math.sin(angle) * radius])
  }
  return merged([
    pigmented(bark, (_x, _y, _z, u) => Math.cos(u * Math.PI * 8) > 0.35 ? '#79402a' : '#a15e37', 0.11),
    pigmented(new THREE.CircleGeometry(0.45, 10).rotateX(-Math.PI / 2).translate(0, 0.966, 0), '#593023'),
    pigmented(new THREE.CircleGeometry(0.49, 10).rotateX(Math.PI / 2), '#623421'),
    pigmented(piping(roll, 0.047, 0, 1, 13, 4).translate(0, -0.032, 0), '#c07e48', 0.1),
    pigmented(piping([
      [-0.25, 0.03, 0.41], [-0.27, 0.23, 0.40], [-0.20, 0.59, 0.435], [-0.23, 0.97, 0.412],
    ], 0.053, 0, 1, 5, 4), '#673521', 0.09),
  ])
}

function licoriceTwist() {
  const twist = merged([0, 1, 2].map(strand => {
    const helix: [number, number, number][] = []
    for (let step = 0; step <= 15; step++) {
      const fraction = step / 15
      const theta = fraction * Math.PI * 3.4 + strand * Math.PI * 2 / 3
      const radius = 0.29 * Math.min(1, 0.52 + fraction * 6, 0.58 + (1 - fraction) * 6)
      helix.push([Math.cos(theta) * radius, 0.085 + fraction * 0.86, Math.sin(theta) * radius])
    }
    const rope = piping(helix, 0.207, 0, 1, 14, 4)
    return pigmented(rope, (_x, y) => {
      if (y < 0.15) return '#442233'
      return strand === 1 ? '#793d52' : '#51253d'
    }, 0.11)
  }))
  twist.computeBoundingBox()
  const bounds = twist.boundingBox
  if (!bounds) throw new Error('The licorice twist needs a bounding box')
  return twist.translate(0, -bounds.min.y, 0).scale(1, 1 / (bounds.max.y - bounds.min.y), 1)
}

function marshmallow() {
  const pillow = new THREE.BoxGeometry(1, 1, 1, 5, 5, 5)
  const position = pillow.getAttribute('position')
  const normal = pillow.getAttribute('normal')
  const center = new THREE.Vector3()
  const vector = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    vector.fromBufferAttribute(position, i)
    center.copy(vector).clampScalar(-0.30, 0.30)
    vector.sub(center).normalize()
    normal.setXYZ(i, vector.x, vector.y, vector.z)
    vector.multiplyScalar(0.197).add(center)
    position.setXYZ(i, vector.x * (1 + 0.06 * vector.y), vector.y + 0.5, vector.z)
  }
  return pigmented(pillow, (_x, y) => y < 0.14 ? '#e7bdac' : y < 0.5 ? '#fae3d4' : '#fff2e1', 0.05)
}

function curls() {
  const scroll = (direction: number) => {
    const points: [number, number, number][] = []
    for (let step = 0; step <= 10; step++) {
      const t = step / 10
      const theta = -0.43 + t * Math.PI * 1.91
      const radius = 0.22 - t * 0.18
      const x = direction * (0.245 + radius * Math.cos(theta))
      points.push([x, 0.53 + radius * 1.84 * Math.sin(theta), 0.16 + 0.045 * Math.cos(theta)])
    }
    return pigmented(piping(points, 0.048, 0, 2.2, 12, 5), ivory, 0.08)
  }
  return merged([scroll(-1), scroll(1), pigmented(piping([
    [-0.47, 0.33, 0.05], [-0.23, 0.15, 0.052], [0.02, 0.25, 0.04], [0.22, 0.15, 0.06], [0.47, 0.37, 0.08],
  ], 0.052, 0, 2.8, 8, 5), '#f1d2b8', 0.10)])
}

function loops() {
  const points: [number, number, number][] = []
  for (let sample = 0; sample <= 24; sample++) {
    const t = sample / 24
    const phase = t * 6 * Math.PI
    points.push([0.92 * t - 0.46 + 0.080 * Math.sin(phase), 0.48 - 0.36 * Math.cos(phase), 0.062 * Math.sin(phase)])
  }
  return pigmented(piping(points, 0.041, 0, 3.15, 24, 5), '#ffe4bc', 0.08)
}

function redIcing() {
  return pigmented(piping([
    [-0.45, 0.25, 0.025], [-0.37, 0.65, 0.052], [-0.25, 0.60, 0.029],
    [-0.13, 0.26, 0.015], [0.00, 0.24, 0.044], [0.12, 0.65, 0.047],
    [0.24, 0.67, 0.053], [0.38, 0.33, 0.018], [0.45, 0.24, 0.09],
  ], 0.056, 0, 5.2, 13, 5), (_x, y) => y < 0.30 ? '#ad273d' : '#d94b55', 0.09)
}

export function applyGroup3({ register, candy, icing }: PartTools) {
  const pretzel = knot()
  register('pretzel', { geometry: pretzel, material: icing })
  const fence = [-.325, 0, .325].map((x, i) => pretzel.clone()
    .rotateX(-Math.PI / 2).scale(.36, .93, .77).rotateZ(i === 1 ? .08 : -.045)
    .translate(x, .457 + .012 * (i % 2), .35))
  register('pretzel fence', { geometry: merged(fence), material: icing })
  register('candy buttons', { geometry: candyButton(), material: candy })
  register('cinnamon stick', { geometry: cinnamonStick(), material: icing })
  register('licorice twist', { geometry: licoriceTwist(), material: candy })
  register('marshmallow', { geometry: marshmallow(), material: icing })
  register('curls', { geometry: curls(), material: icing })
  register('red icing', { geometry: redIcing(), material: icing })
  register('loops', { geometry: loops(), material: icing })
}
