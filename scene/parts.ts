import * as THREE from 'three'
import type { PartGroup } from '../rules/parts.ts'
import { getPart, PARTS } from '../rules/parts.ts'
import { mouse, snowman } from './parts/figures.ts'
import type { PartMesh, PartTools, Pigment } from './parts/geometry.ts'
import { arched, blob, merged, outline, pigmented, piping, plate, random, rounded } from './parts/geometry.ts'
import { group1Lights, group2Lights, hearthGlow } from './parts/lights.ts'
import { applyGroup1 as group1Structures, applyGroup2 as group2Structures, applyGroup3 as group3Structures } from './parts/structures.ts'
import { gingerShingles } from './parts/roof.ts'
import { applyGroup1 as group1Sweets, applyGroup2 as group2Sweets, applyGroup3 as group3Sweets } from './parts/sweets.ts'

export type { PartMesh } from './parts/geometry.ts'

const cream = '#f7e6d2'
const crust = '#ad582d'
const toast = '#883d22'

const placeholderColors: Record<PartGroup, string> = {
  walls: '#ba805d',
  roofs: '#995d49',
  'windows and doors': '#ddb184',
  light: '#e2ad67',
  icings: '#e6d7c5',
  sweets: '#c58491',
  figures: '#b4a28c',
}

function canvasTexture(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void, color = true) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('A 2D canvas is needed for the pastry textures')
  paint(context)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  return texture
}

function pastryTextures() {
  const cookie = canvasTexture(256, 256, context => {
    const next = random(312)
    context.fillStyle = '#e2d2bf'
    context.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 90; i++) {
      const x = next() * 256
      const y = next() * 256
      const radius = 8 + next() * 42
      const blush = context.createRadialGradient(x, y, 0, x, y, radius)
      blush.addColorStop(0, i % 2 ? '#63321819' : '#fff4d237')
      blush.addColorStop(1, '#ffffff00')
      context.fillStyle = blush
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    for (let i = 0; i < 3800; i++) {
      const radius = 0.22 + next() ** 4 * 1.55
      const x = next() * 256
      const y = next() * 256
      context.fillStyle = i % 3 ? '#5532224e' : '#fff2d99a'
      context.fillRect(x, y, radius, radius * 0.78)
    }
    const crust = context.createRadialGradient(128, 119, 57, 128, 119, 181)
    crust.addColorStop(0, '#4d1d0a00')
    crust.addColorStop(0.70, '#57210c2b')
    crust.addColorStop(1, '#38140c85')
    context.fillStyle = crust
    context.fillRect(0, 0, 256, 256)
  })
  const pores = canvasTexture(128, 128, context => {
    const next = random(120)
    const image = context.createImageData(128, 128)
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 128 + (next() - 0.5) * 52
      image.data[i + 1] = 128 + (next() - 0.5) * 52
      image.data[i + 2] = 249
      image.data[i + 3] = 255
    }
    context.putImageData(image, 0, 0)
  }, false)
  const stripes = canvasTexture(256, 64, context => {
    const image = context.createImageData(256, 64)
    const mint = new THREE.Color()
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 256; x++) {
        const phase = (x * 7 / 256 + y / 64) % 1
        mint.set(phase < 0.38 ? '#a92331' : phase < 0.46 ? '#d76862' : '#fff0d7')
          .convertLinearToSRGB()
        const i = (y * 256 + x) * 4
        image.data.set([mint.r * 255, mint.g * 255, mint.b * 255, 255], i)
      }
    }
    context.putImageData(image, 0, 0)
  })
  return { cookie, pores, stripes }
}

export function createParts() {
  const textures = pastryTextures()
  const biscuit = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.9, map: textures.cookie,
    normalMap: textures.pores, normalScale: new THREE.Vector2(0.53, 0.53),
  })
  const icing = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 })
  const candy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 })
  const pane = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.39, emissive: '#e07927', emissiveIntensity: 0.5 })
  const glow = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .42, emissive: '#c46836', emissiveIntensity: .48,
  })
  const caneGlaze = new THREE.MeshStandardMaterial({ map: textures.stripes, roughness: 0.36 })
  const catalogue = new Map<string, readonly PartMesh[]>()

  function register(name: string, ...meshes: PartMesh[]) {
    catalogue.set(name, meshes)
  }

  const wallTone: Pigment = (_x, _y, z) => Math.abs(z) > 0.47 ? '#b86a3c' : '#9b4f29'
  register('plain wall', {
    geometry: pigmented(plate(rounded(-0.486, 0.014, 0.972, 0.972, 0.028), 1, 0, 0.014, 0.13), wallTone, 0.09, true),
    material: biscuit,
  })
  register('gable wall', {
    geometry: pigmented(plate(outline([
      [-0.48, 0.014], [0.48, 0.014], [0.486, 0.562],
      [0.255, 0.779], [0.007, 0.986], [-0.02, 0.982], [-0.486, 0.562],
    ]), 1, 0, 0.014, 0.13), wallTone, 0.13, true),
    material: biscuit,
  })

  register('ginger shingles', {
    geometry: gingerShingles(), material: biscuit,
  }, {
    geometry: merged([
      pigmented(piping([[-0.478, 0.019, 0], [-0.25, 0.017, 0], [0, 0.023, 0], [0.25, 0.017, 0], [0.49, 0.02, 0]], 0.015, 0.39, 12), cream, 0.09),
      pigmented(piping([[-0.482, 0.977, 0], [-0.25, 0.978, 0], [0, 0.971, 0], [0.25, 0.976, 0], [0.481, 0.98, 0]], 0.019, 0.4, 10), cream, 0.08),
      ...[-1, 1].map(edge => pigmented(piping([
        [edge * .476, .027, -.012], [edge * .491, .18, .002],
        [edge * .486, .36, .005], [edge * .493, .55, -.009],
        [edge * .48, .78, .003], [edge * .489, .98, -.008],
      ], .017, .48, 6.3, 18, 7), cream, .10)),
    ]), material: icing,
  })

  function registerArchedDoor(name: string, panel: string, boards: string, wreath = false) {
    const decorations = [
      pigmented(plate(arched(0.880, 0.025, 1.022), 0.2, 0.61, 0.009, 0.065, 2, 8), cream, 0.08),
      pigmented(plate(arched(0.745, 0.028, 0.938), 0.18, 0.65, 0.01, 0.04, 1, 8), panel, 0.13),
      ...[-0.187, 0, 0.187].map(x => pigmented(piping([[x, 0.049, 0], [x - 0.006, 0.44, 0], [x - 0.009, 0.79, 0]], 0.006, 0.743, 2.5, 9, 4), boards, 0.15)),
      pigmented(blob(0.216, 0.44, 0.818, 0.047, 0.027, 0.108), '#e2af58'),
    ]
    if (wreath) {
      const ring = new THREE.TorusGeometry(1, 0.23, 4, 12).scale(0.16, 0.089, 0.12).translate(0, 0.75, 0.76)
      decorations.push(pigmented(ring, cream, 0.08))
    }
    register(name, {
      geometry: pigmented(plate(arched(0.985, 0.012, 1.045), 0.62, 0.31, 0.01, 0.1, 2, 8), toast, 0.07, true),
      material: biscuit,
    }, {
      geometry: merged(decorations), material: icing,
    })
  }
  registerArchedDoor('arched door', '#466355', '#2f463e')
  registerArchedDoor('red door', '#b32a24', '#7c1a1b', true)

  const trim = [
    pigmented(plate(rounded(-0.48, 0.015, 0.96, 0.94, 0.105), 0.64, 0.32, 0.014, 0.1), '#914b31', 0.10),
    pigmented(plate(rounded(-0.43, 0.06, 0.86, 0.887, 0.097), 0.34, 0.59, 0.014, 0.065), '#f6dac6', 0.07),
    pigmented(piping([[0.018, 0.16, 0], [-0.005, 0.52, 0], [0.015, 0.889, 0]], 0.015, 0.885, 5.3, 14), cream, 0.09),
    pigmented(piping([[-0.35, 0.489, 0], [0, 0.501, 0], [0.348, 0.494, 0]], 0.016, 0.886, 4.85, 14), cream, 0.07),
    pigmented(piping([[-0.476, 0.101, 0], [-0.21, 0.095, 0], [0.18, 0.102, 0], [0.478, 0.103, 0]], 0.029, 0.77, 6.5, 17), cream, 0.11),
  ]
  register('sugar window', {
    geometry: merged(trim), material: icing,
  }, {
    geometry: pigmented(plate(rounded(-0.335, 0.151, 0.67, 0.719, 0.061), 0.15, 0.773, 0.009, 0.055, 2, 4),
      (x, y) => y > 0.61 && x < 0 ? '#ffcf79' : '#f5a850', 0.09),
    material: pane,
  })

  const bricks: THREE.BufferGeometry[] = [
    pigmented(plate(rounded(-0.37, 0.01, 0.74, 0.84, 0.09), 0.78, 0, 0.01, 0.065), '#c5936a', 0.04, true),
  ]
  for (let course = 0; course < 7; course++) {
    const width = 0.88 - course * 0.025
    const seam = course % 2 ? 0.11 : -0.12
    const y = 0.008 + course * 0.117
    const left = -width / 2
    const right = width / 2
    bricks.push(
      pigmented(plate(rounded(left, y, width, 0.097, 0.024), 0.84, 0, 0.008, 0.085, 1), '#975137', 0.15, true),
      pigmented(plate(rounded(left + 0.01, y + 0.003, seam - left - 0.028, 0.088, 0.019), 0.115, 0.407, 0.007, 0.025, 1), '#aa6141', 0.13, true),
      pigmented(plate(rounded(seam + 0.013, y + 0.002, right - seam - 0.025, 0.09, 0.019), 0.115, 0.411, 0.007, 0.025, 1), '#a45537', 0.13, true),
    )
  }
  function lean(geometry: THREE.BufferGeometry) {
    const shear = new THREE.Matrix4().set(1, 0.27, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
    return geometry.applyMatrix4(shear)
  }
  register('leaning chimney', {
    geometry: lean(merged(bricks)), material: biscuit,
  }, {
    geometry: lean(merged([
      pigmented(new THREE.BoxGeometry(0.66, 0.08, 0.82).translate(0, 0.861, 0), '#4e2c26', 0.08),
      pigmented(piping([[-0.38, 0.88, 0.42], [-0.38, 0.91, -0.42], [0.38, 0.924, -0.42], [0.38, 0.91, 0.42], [-0.378, 0.88, 0.421]], 0.065, 0, 1, 22), cream, 0.095),
      pigmented(blob(-0.23, 0.85, 0.423, 0.097, 0.084, 0.066), cream),
      pigmented(blob(0.204, 0.856, 0.424, 0.07, 0.068, 0.072), '#f6e0ca'),
    ])), material: icing,
  })

  const gumdropProfile = [[0.03, 0], [0.41, 0], [0.48, 0.105], [0.5, 0.232], [0.46, 0.49], [0.36, 0.755], [0.22, 0.925], [0.048, 0.999], [0, 1]] as const
  const flavors = {
    lemon: ['#b9811d', '#ecb727', '#ffe38c'],
    cherry: ['#982a38', '#ce3f49', '#f58176'],
    lime: ['#588335', '#8fb74c', '#c7df8a'],
    orange: ['#ac4e25', '#ed813b', '#ffbd81'],
    plum: ['#674268', '#a3659c', '#da9fc6'],
  } as const
  const drops = Object.entries(flavors)
  for (const [name, [bottom, middle, top]] of drops) {
    const body = new THREE.LatheGeometry(gumdropProfile.map(([radius, y]) => new THREE.Vector2(radius, y)), 10)
    const sugar: THREE.BufferGeometry[] = []
    const next = random(278)
    for (let grain = 0; grain < 24; grain++) {
      const y = 0.123 + next() * 0.81
      const index = gumdropProfile.findIndex(([, height]) => height >= y)
      const lower = gumdropProfile[index - 1]
      const upper = gumdropProfile[index]
      if (!lower || !upper) continue
      const radius = THREE.MathUtils.lerp(lower[0], upper[0], (y - lower[1]) / (upper[1] - lower[1]))
      const angle = next() * Math.PI * 2
      const size = 0.006 + next() * 0.017
      if (Math.sin(4 * angle + y * 18) > 0.72) continue
      sugar.push(pigmented(new THREE.TetrahedronGeometry(size).rotateY(next() * 5)
        .translate(Math.sin(angle) * (radius - 0.001), y, Math.cos(angle) * (radius - 0.001)),
      grain % 3 ? '#ffe6cd' : top, 0.12))
    }
    register(`${name} gumdrop`,
      {
        geometry: merged([pigmented(body, (_x, y) => y < 0.145 ? bottom : y > 0.83 ? top : middle, 0.08), ...sugar]),
        material: candy,
      })
  }

  const cane = piping([[-0.233, 0.14, 0], [-0.239, 0.43, 0], [-0.25, 0.719, 0], [-0.168, 0.879, 0], [0.082, 0.88, 0], [0.298, 0.787, 0], [0.338, 0.672, 0]], 0.129, 0, 3.44, 32, 9)
  cane.computeBoundingBox()
  const bounds = cane.boundingBox
  if (bounds) {
    const size = bounds.getSize(new THREE.Vector3())
    cane.translate(-(bounds.min.x + bounds.max.x) / 2, -bounds.min.y, 0)
      .scale(1 / size.x, 1 / size.y, 1 / size.z)
  }
  register('candy cane', { geometry: cane, material: caneGlaze })

  function tree(snowy: boolean) {
    const trunk = pigmented(new THREE.CylinderGeometry(.085, .11, .19, 8).translate(0, .095, 0), '#7a4a32', .13)
    const core = new THREE.LatheGeometry([
      [0, .12], [.255, .14], [.277, .23], [.215, .47], [.145, .71], [.06, .90], [0, 1],
    ].map(([r, y]) => new THREE.Vector2(r, y)), 7)
    pigmented(core, (_x, y) => y > .86 ? '#52744b' : '#304f39', .13)

    const vertices: number[] = []
    const colors: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    const next = random(snowy ? 391 : 341)
    const branches = snowy ? [9, 8, 7, 6, 5, 3] : [7, 6, 5, 4, 3, 2]
    const underside = new THREE.Color('#244536')
    const needle = new THREE.Color()
    const powder = new THREE.Color('#eee9de')
    const color = new THREE.Color()
    const greens = ['#537d49', '#62834c', '#4e7247', '#66864d', '#547951']
    const sides = 5

    for (const [tier, count] of branches.entries()) {
      for (let branch = 0; branch < count; branch++) {
        const theta = tier * 2.4 + (branch + (next() - .5) * .24) / count * Math.PI * 2
        const cos = Math.cos(theta)
        const sin = Math.sin(theta)
        const span = .465 - tier * .069 + (next() - .5) * .038
        const y = Math.min(.888, .162 + tier * .143 + (next() - .5) * .078)
        const twist = (next() - .5) * .09
        const frosted = snowy && (next() < .65 || tier === branches.length - 1)
        needle.set(greens[Math.floor(next() * greens.length)]!)

        function vertex(t: number, rise: number, across: number, thickness: number, amount: number) {
          const drift = across + t * twist
          const x = t * span * cos - drift * sin
          const z = t * span * sin + drift * cos
          vertices.push(x, y + rise + thickness, z)
          uvs.push(.5 + x, y + rise)
          color.copy(underside).lerp(needle, amount)
          if (frosted) color.lerp(powder, THREE.MathUtils.smoothstep(amount, .37, .94) * (.71 + .28 * t))
          color.toArray(colors, colors.length)
        }

        const root = vertices.length / 3
        vertex(.13, .111, 0, 0, .31)
        for (const [reach, rise, width, depth] of [[.55, .045, .23 * span + .021, .044], [.86, -.005, .11 * span + .012, .029]] as const) {
          for (let side = 0; side < sides; side++) {
            const edge = side * 2 * Math.PI / sides
            const lift = Math.sin(edge)
            vertex(reach, rise, width * Math.cos(edge), depth * lift, .55 + .44 * lift)
          }
        }
        const tip = vertices.length / 3
        vertex(1, -.036, 0, 0, .70)
        for (let side = 0; side < sides; side++) {
          const shoulder = root + 1 + side
          const nextShoulder = root + 1 + (side + 1) % sides
          const outer = shoulder + sides
          const nextOuter = nextShoulder + sides
          indices.push(root, shoulder, nextShoulder, shoulder, outer, nextOuter,
            shoulder, nextOuter, nextShoulder, outer, tip, nextOuter)
        }
      }
    }

    const needles = new THREE.BufferGeometry().setIndex(indices)
    needles.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    needles.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    needles.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    needles.computeVertexNormals()
    return merged([trunk, core, needles])
  }
  register('snowy tree', { geometry: tree(true), material: icing })
  register('pine tree', { geometry: tree(false), material: icing })

  const baker = new THREE.Shape()
    .moveTo(-0.151, 0.625)
    .bezierCurveTo(-0.38, 0.668, -0.354, 0.955, -0.121, 0.956)
    .bezierCurveTo(0.181, 1.023, 0.386, 0.851, 0.205, 0.664)
    .bezierCurveTo(0.373, 0.671, 0.524, 0.583, 0.489, 0.51)
    .bezierCurveTo(0.44, 0.424, 0.287, 0.474, 0.177, 0.481)
    .lineTo(0.148, 0.343).bezierCurveTo(0.213, 0.235, 0.365, 0.156, 0.354, 0.064)
    .bezierCurveTo(0.332, 0.02, 0.239, 0.001, 0.176, 0.017)
    .lineTo(0.003, 0.209).lineTo(-0.177, 0.019)
    .bezierCurveTo(-0.253, -0.004, -0.358, 0.02, -0.352, 0.081)
    .bezierCurveTo(-0.322, 0.205, -0.234, 0.227, -0.165, 0.334)
    .lineTo(-0.167, 0.473)
    .bezierCurveTo(-0.29, 0.456, -0.436, 0.417, -0.471, 0.509)
    .bezierCurveTo(-0.521, 0.6, -0.333, 0.634, -0.151, 0.625)
    .closePath()
  register('ginger baker', {
    geometry: pigmented(plate(baker, 0.76, 0, 0.014, 0.13, 2, 5), wallTone, 0.18, true),
    material: biscuit,
  }, {
    geometry: merged([
      pigmented(blob(-0.114, 0.795, 0.372, 0.067, 0.044, 0.058), '#f5d8b9'),
      pigmented(blob(-0.114, 0.795, 0.415, 0.042, 0.027, 0.032), '#3a231e'),
      pigmented(blob(0.125, 0.786, 0.372, 0.063, 0.046, 0.058), '#f5d8b9'),
      pigmented(blob(0.125, 0.786, 0.415, 0.039, 0.029, 0.031), '#3a231e'),
      pigmented(piping([[-0.103, 0.723, 0], [-0.025, 0.692, 0], [0.059, 0.695, 0], [0.135, 0.73, 0]], 0.024, 0.402, 2.2, 10), '#ffead2', 0.10),
      pigmented(piping([[-0.19, 0.875, 0], [-0.105, 0.91, 0], [-0.010, 0.928, 0], [0.078, 0.904, 0], [0.152, 0.918, 0]], 0.021, 0.356, 2.1, 13), cream, 0.10),
      pigmented(piping([[-0.415, 0.508, 0], [-0.384, 0.545, 0], [-0.402, 0.579, 0]], 0.018, 0.378, 2.1, 8), cream, 0.10),
      pigmented(piping([[0.416, 0.543, 0], [0.378, 0.56, 0], [0.401, 0.598, 0]], 0.018, 0.378, 2.1, 8), cream, 0.10),
      pigmented(piping([[-0.283, 0.127, 0], [-0.252, 0.106, 0], [-0.218, 0.132, 0]], 0.017, 0.378, 2.4, 8), cream, 0.10),
      pigmented(piping([[0.209, 0.126, 0], [0.249, 0.096, 0], [0.295, 0.12, 0]], 0.017, 0.378, 2.4, 8), cream, 0.10),
      pigmented(blob(0.026, 0.547, 0.38, 0.059, 0.032, 0.068), '#a93338', 0.09),
      pigmented(blob(0.014, 0.452, 0.38, 0.052, 0.027, 0.062), '#ac3e41', 0.09),
      pigmented(blob(-0.005, 0.35, 0.38, 0.05, 0.029, 0.065), '#b3454a', 0.09),
    ]), material: icing,
  })

  const pantry: PartTools = { register, icing, candy, biscuit, pane, glow }
  snowman(pantry)
  group1Lights(pantry)
  group1Structures(pantry)
  group1Sweets(pantry)
  mouse(pantry)
  const flame = group2Lights(pantry)
  group2Structures(pantry)
  group2Sweets(pantry)
  group3Structures(pantry)
  group3Sweets(pantry)
  hearthGlow(pantry)

  const aliases = new Map([
    ['wall', 'plain wall'],
    ['roof slope', 'ginger shingles'],
    ['piped edge', 'piped shells'],
    ['icicle drips', 'long drips'],
    ['icicle drip', 'long drips'],
    ['gumdrop', 'cherry gumdrop'],
  ])
  for (const [name] of drops) aliases.set(`gumdrop ${name}`, `${name} gumdrop`)
  const sweets = new Map<string, readonly PartMesh[]>()
  function neutralSweet(part?: string): readonly PartMesh[] {
    const entry = part ? PARTS[part] : undefined
    const [wide, high, deep] = entry?.size ?? [4, 4, 4]
    // Prototypes are scaled by the answer. Keep a placeholder within the
    // nominal footprint, with each axis capped at the size of a small sweet.
    const x = Math.min(0.41, 0.85 / wide)
    const y = Math.min(0.37, 0.65 / high)
    const z = Math.min(0.41, 0.85 / deep)
    const geometry = pigmented(blob(0, y, 0, x, y, z), entry ? placeholderColors[entry.group] : '#c5a58b', .08)
    return [{ geometry, material: candy }]
  }
  const keys = [...catalogue.keys()]
  const missing = Object.keys(PARTS).filter(name => !catalogue.has(name))
  for (const name of missing) sweets.set(name, neutralSweet(name))
  const unknown = neutralSweet()

  return {
    keys,
    missing,
    update(time: number) { flame.clock.value = time },
    prototype(part: string): readonly PartMesh[] {
      const label = part.trim().toLowerCase()
      const canonical = getPart(label)?.name ?? aliases.get(label) ?? label
      return catalogue.get(canonical) ?? sweets.get(canonical) ?? unknown
    },
    dispose() {
      for (const meshes of [...catalogue.values(), ...sweets.values(), unknown]) {
        for (const { geometry } of meshes) geometry.dispose()
      }
      for (const material of [biscuit, icing, candy, pane, glow, caneGlaze, flame]) material.dispose()
      for (const texture of Object.values(textures)) texture.dispose()
    },
    // RGBA8 texels, including a full mip chain.
    textureBytes: Math.ceil((256 * 256 + 128 * 128 + 256 * 64) * 4 * (4 / 3)),
  }
}
