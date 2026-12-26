import * as THREE from 'three'
import { BOARD_RADIUS_CM, getPart } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'
import { boardDrifts, isBoardSnow } from './drifts.ts'
import { randomStream } from './room.ts'
import { BOARD_TOP_RADIUS, BOARD_TOP_Y } from './stage.ts'

const diameter = 2 * BOARD_RADIUS_CM
const sectors = 72
const topRings = 22
const rim = [[.62, .94], [.21, .69], [.035, .28], [0, 0]] as const
const mapSize = 256
const spokes = Array.from({ length: sectors }, (_, slice) => {
  const angle = slice * Math.PI * 2 / sectors
  const edge = 27.45 + .38 * Math.sin(5 * angle + 1.1)
    + .26 * Math.sin(11 * angle - .7) + .13 * Math.sin(19 * angle + 2)
  return { dx: Math.cos(angle), dz: Math.sin(angle), edge }
})
const narrowestRim = Math.min(...spokes.map(({ edge }) => edge))

function rimAroundSeats(seats: readonly Piece[]) {
  const nearRim = seats.map(({ pos: [x, , z] }) => ({
    x, z, reach: Math.min(BOARD_TOP_RADIUS - .10, Math.hypot(x, z) + 1.52),
  })).filter(({ reach }) => reach > narrowestRim)
  return spokes.map(({ dx, dz, edge }) => {
    let extension = 0
    for (const seat of nearRim) {
      if (seat.reach <= edge || seat.x * dx + seat.z * dz < 0) continue
      const across = Math.abs(seat.x * dz - seat.z * dx)
      // Cover both spokes bracketing the foot, then curve back into the rim.
      const blend = 1 - THREE.MathUtils.smoothstep(across, 1.7, 5.5)
      extension = Math.max(extension, (seat.reach - edge) * blend)
    }
    return extension
  })
}

function hillHeight(x: number, z: number) {
  // Low, broad drifts, with shallower ridges between them.
  return .71 + .075 * Math.sin(x * .27 + z * .23)
    + .050 * Math.cos(x * -.41 + z * .13 + .8)
    + .018 * Math.cos(x * .54 + z * .60)
}

function surface() {
  const geometry = new THREE.BufferGeometry()
  const coords = [0, hillHeight(0, 0), 0]
  const uvs = [.5, .5]
  const edgeWeight = [1]
  const indices: number[] = []
  for (let ring = 1; ring <= topRings + rim.length; ring++) {
    const [inset, weight] = rim[ring - topRings - 1] ?? [1.24, 1]
    for (let slice = 0; slice < sectors; slice++) {
      const { dx, dz, edge } = spokes[slice]!
      const radius = (edge - inset) * Math.min(1, ring / topRings)
      const x = radius * dx
      const z = radius * dz
      coords.push(x, hillHeight(x, z), z)
      edgeWeight.push(weight)
      uvs.push(.5 + x / diameter, .5 - z / diameter)
      const here = 1 + (ring - 1) * sectors + slice
      const next = 1 + (ring - 1) * sectors + (slice + 1) % sectors
      if (ring === 1) indices.push(0, next, here)
      else indices.push(here - sectors, next, here, here - sectors, next - sectors, next)
    }
  }
  const positions = new THREE.Float32BufferAttribute(coords, 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positions)
  const uv = new THREE.Float32BufferAttribute(uvs, 2).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('uv', uv)
  geometry.setIndex(indices)
  const base = new Float32Array(coords)
  let extensions = spokes.map(() => 0)

  function extendRim(seats: readonly Piece[]) {
    const next = rimAroundSeats(seats)
    if (next.every((stretch, i) => stretch === extensions[i])) return false
    for (let ring = topRings - 4; ring <= topRings + rim.length; ring++) {
      const fraction = THREE.MathUtils.smoothstep(ring, topRings - 5, topRings)
      for (let slice = 0; slice < sectors; slice++) {
        if (next[slice] === extensions[slice]) continue
        const i = 1 + (ring - 1) * sectors + slice
        const { dx, dz } = spokes[slice]!
        const shift = next[slice]! * fraction
        const x = coords[i * 3]! + shift * dx
        const z = coords[i * 3 + 2]! + shift * dz
        base[i * 3] = x
        base[i * 3 + 1] = hillHeight(x, z)
        base[i * 3 + 2] = z
        positions.setX(i, x)
        positions.setZ(i, z)
        uv.setXY(i, .5 + x / diameter, .5 - z / diameter)
      }
    }
    uv.needsUpdate = true
    extensions = next
    return true
  }

  return { geometry, positions, base, edgeWeight, extendRim }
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
  // Red drives the grain's height. A few harder grains catch the two lights.
  map.colorSpace = THREE.NoColorSpace
  map.anisotropy = 4
  const rng = randomStream(8826)
  const grain = ctx.createImageData(mapSize, mapSize)
  for (let i = 0; i < grain.data.length; i += 4) {
    const crystal = rng() > .977
    grain.data[i] = 113 + rng() * 40 + (crystal ? 65 : 0)
    grain.data[i + 1] = crystal ? 46 + rng() * 50 : 220 + rng() * 31
    grain.data[i + 3] = 255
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

// Snow catches the wide penumbra from the room's key. The box-filtered
// comparison taps use its existing depth map, with no additional shadow pass.
// Other receivers keep Three's tighter filter for the details on the biscuit.
function softenSnowShadows(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `
      #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
        #define getShadow standardKeyShadow
      #endif
      #include <shadowmap_pars_fragment>
      #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
        #undef getShadow
        float getShadow(sampler2DShadow depthMap, vec2 mapSize, float strength,
          float bias, float radius, vec4 projected) {
          vec3 coord = projected.xyz / projected.w;
          #ifdef USE_REVERSED_DEPTH_BUFFER
            coord.z -= bias;
          #else
            coord.z += bias;
          #endif
          if (any(lessThan(coord.xy, vec2(0.0))) ||
              any(greaterThan(coord.xy, vec2(1.0))) || coord.z > 1.0) return 1.0;
          vec2 stepSize = radius * 2.8 / mapSize;
          // Turn the taps per pixel so fine roof detail cannot line up with
          // a row of samples and reappear as a repeating edge.
          float angle = PI2 * interleavedGradientNoise(gl_FragCoord.xy);
          float cosine = cos(angle);
          float sine = sin(angle);
          mat2 rotateTap = mat2(cosine, sine, -sine, cosine);
          float sum = 0.0;
          for (int row = 0; row < 4; row++) {
            for (int col = 0; col < 4; col++) {
              vec2 cell = vec2(float(col), float(row)) - 1.5;
              vec2 offset = rotateTap * cell;
              vec2 weight = vec2(1.0) - abs(cell) * .35;
              sum += texture(depthMap, vec3(coord.xy + offset * stepSize, coord.z)) * weight.x * weight.y;
            }
          }
          return mix(1.0, sum / 6.76, strength);
        }
      #endif
    `)
  }
}

/** A board-local cover. The snow deforms around pieces at their rule-given heights. */
export function createSnow(board: THREE.Group, materialTint: (name?: string) => string) {
  const { geometry, positions, base, edgeWeight, extendRim } = surface()
  const colors = new THREE.Float32BufferAttribute(new Float32Array(3 * positions.count), 3)
    .setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('color', colors)
  const tint = new THREE.Color()
  const grain = powderMap()
  const light = mapCanvas()
  const material = new THREE.MeshStandardMaterial({
    color: '#f1f4fa', vertexColors: true, bumpMap: grain, bumpScale: .11, roughnessMap: grain, roughness: .95,
    emissive: 0xffffff, emissiveMap: light.map, emissiveIntensity: .56,
  })
  softenSnowShadows(material)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.receiveShadow = true
  board.add(mesh)

  const banks = new Float32Array(positions.count)
  const relief = new Float32Array(positions.count)
  const pressed = new Float32Array(positions.count)

  function blendFoot(piece: Piece, footprintFraction: number, reach: number, margin: number, sink?: number) {
    const { x, z, dx, dz } = projection(piece)
    const wide = piece.size[0] * footprintFraction
    const deep = piece.size[2] * footprintFraction
    const limit = Math.hypot(wide, deep) + reach
    for (let i = 0; i < positions.count; i++) {
      const slot = 3 * i
      const px = base[slot]! - x
      const pz = base[slot + 2]! - z
      if (Math.abs(px) > limit || Math.abs(pz) > limit || edgeWeight[i] === 0) continue
      const along = Math.max(0, Math.abs(px * dz - pz * dx) - wide)
      const across = Math.max(0, Math.abs(px * dx + pz * dz) - deep)
      const distance = Math.hypot(along, across)
      const blend = THREE.MathUtils.smoothstep(distance, margin, reach)
      if (sink === undefined) {
        const ripple = .94 + .06 * Math.sin(base[slot]! * 1.6 + base[slot + 2]! * 1.4)
        banks[i] = Math.max(banks[i]!, .29 * ripple * (1 - blend))
      } else if (blend < relief[i]!) {
        relief[i] = blend
        pressed[i] = sink
      }
    }
  }

  function refresh(pieces: Iterable<Piece>) {
    const settled = [...pieces]
    banks.fill(0)
    relief.fill(1)
    pressed.fill(0)
    const driftIds = new Set(settled.filter(isBoardSnow).map(piece => piece.id))
    const resized = extendRim(settled.filter(piece => driftIds.has(piece.on)))
    for (const piece of settled) {
      if (driftIds.has(piece.on)) {
        // In the middle of a drift this makes a cup. On its shoulder it
        // lifts the snow to meet the rule-given feet of the mounted piece.
        const seat = piece.pos[1] + Math.min(.12, piece.size[1] * .12)
        blendFoot(piece, .42, 2.85, 1.3, seat)
        continue
      }
      if (piece.on !== 'board' || piece.pos[1] > .2) continue
      const part = getPart(piece.part)
      if (part?.kind === 'wall' || part?.kind === 'gable' || part?.kind === 'tower') {
        blendFoot(piece, .5, 3.0, .18)
      } else if (part?.group === 'figures') {
        // A tree's broad catalogue footprint describes its branches, not its trunk.
        const tree = part.name === 'snowy tree' || part.name === 'pine tree'
        blendFoot(piece, tree ? .16 : .35, 2.45, 0)
      } else if (part?.kind === 'sweet' || (part?.kind !== 'snow' && piece.size[1] < 2.55)) {
        // Spread the depression across enough samples to reach small feet even
        // when the piece lies between vertices at the outside of the board.
        const sink = piece.pos[1] + Math.min(.16, piece.size[1] * .16)
        blendFoot(piece, .5, 2.85, 1.3, sink)
      }
    }
    const drift = boardDrifts(settled, materialTint)
    for (let i = 0; i < positions.count; i++) {
      const offset = 3 * i
      const edge = edgeWeight[i]!
      const lift = drift(base[offset]!, base[offset + 2]!, tint)
      const unpressed = base[offset + 1]! + banks[i]! + lift
      const top = THREE.MathUtils.lerp(pressed[i]!, unpressed, relief[i]!)
      positions.setY(i, THREE.MathUtils.lerp(BOARD_TOP_Y - .006, top, edge))
      const share = edge * relief[i]!
      colors.setXYZ(i, 1 + (tint.r - 1) * share, 1 + (tint.g - 1) * share, 1 + (tint.b - 1) * share)
    }
    positions.needsUpdate = true
    colors.needsUpdate = true
    if (resized) geometry.computeBoundingSphere()
    geometry.computeVertexNormals()
    spill(light.ctx, settled)
    light.map.needsUpdate = true
  }

  refresh([])
  return {
    geometry, refresh,
    textureBytes: Math.ceil(2 * mapSize ** 2 * 4 * 4 / 3),
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
      grain.dispose()
      light.map.dispose()
    },
  }
}
