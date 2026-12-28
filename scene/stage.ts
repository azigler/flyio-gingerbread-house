import * as THREE from 'three'
import { BOARD_RADIUS_CM } from '../rules/parts.ts'
import { createRoom, randomStream } from './room.ts'
import { createClothMaterial } from './cloth.ts'
import { cameraElevation, type CameraPose } from './framing.ts'

export const BOARD_RADIUS = BOARD_RADIUS_CM
export const BOARD_TOP_RADIUS = BOARD_RADIUS_CM - .37
export const BOARD_TOP_Y = -.04
export const CLOTH_Y = -3.25
export const CLOTH_SINK = .12

function paint(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  return canvas.getContext('2d')!
}

function texture(ctx: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(ctx.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function wood() {
  const ctx = paint(512)
  const rng = randomStream(110)
  const data = ctx.createImageData(512, 512)
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const wave = y + 5.1 * Math.sin(x * .015 + y * .013) + 2.2 * Math.sin(x * .042 - y * .031)
      const rings = Math.sin(wave * .107 + 1.4 * Math.cos(x * .012 + y * .024))
      const fibers = Math.sin(wave * .83 + 2.3 * Math.sin(x * .022 + y * .019))
      const grain = 9 * rings + (2.2 + 1.5 * Math.cos(x * .025 + y * .017)) * fibers + 6 * (rng() - .5)
      const i = (y * 512 + x) * 4
      data.data[i] = 148 + grain
      data.data[i + 1] = 91 + .83 * grain
      data.data[i + 2] = 55 + .61 * grain
      data.data[i + 3] = 255
    }
  }
  ctx.putImageData(data, 0, 0)
  return texture(ctx)
}

function roundedBoardEdge() {
  const profile = [
    [0, CLOTH_Y - CLOTH_SINK], [28.8, CLOTH_Y - CLOTH_SINK], [29.55, -3.15],
    [29.83, -2.69], [29.97, -2.0], [BOARD_RADIUS, -1.30], [29.94, -.59],
    [29.81, -.19], [BOARD_TOP_RADIUS, BOARD_TOP_Y],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const edge = new THREE.LatheGeometry(profile, 96)
  const position = edge.getAttribute('position')
  const uv = edge.getAttribute('uv')
  const width = 2 * BOARD_TOP_RADIUS
  // Cut from the same plank as the top. Grain turns across the face of the
  // cut instead of following a band around the circumference.
  for (let i = 0; i < position.count; i++) {
    const depth = BOARD_TOP_Y - position.getY(i)
    uv.setXY(i, .5 + position.getX(i) / width, .5 - position.getZ(i) / width + .023 * depth)
  }
  return edge
}

function boardContact() {
  const ctx = paint(128)
  const shadow = ctx.createRadialGradient(64, 64, 40, 64, 64, 63)
  shadow.addColorStop(0, 'rgba(21,10,10,.84)')
  shadow.addColorStop(.63, 'rgba(21,10,10,.56)')
  shadow.addColorStop(1, 'rgba(21,10,10,0)')
  ctx.fillStyle = shadow
  ctx.fillRect(0, 0, 128, 128)
  return texture(ctx)
}

type Lighting = ReturnType<ReturnType<typeof createRoom>['update']>

function boardLights(world: THREE.Scene) {
  const fill = new THREE.HemisphereLight('#f6e9e3', '#79534b', .91)
  const bounce = new THREE.DirectionalLight('#ffe5d1', 0)
  bounce.position.set(12, 8, 44)
  const hearthLight = new THREE.PointLight('#ff9e60', 1450, 115, 2)
  hearthLight.position.set(-35, 14, 7)
  const firstFire = hearthLight.position.clone(), firstWindow = new THREE.Vector3(46, 34, 6)
  const blue = new THREE.Color('#a0c9ff')
  // The measured lamps are deep orange. Icing must stay white and blue candy blue, so most of it is taken out.
  const candle = new THREE.Color(1, .86, .72)
  const ambient = new THREE.AmbientLight(0, 0)
  const indirect = new THREE.Color()
  world.add(fill, bounce, hearthLight, ambient)

  function lamp(name: string) {
    const source = new THREE.DirectionalLight(0xffffff, 0)
    source.name = name
    world.add(source)
    return source
  }
  const sources = { window: lamp('window'), lamps: lamp('lamps'), fire: lamp('fire') }
  const { window, lamps, fire } = sources
  window.position.copy(firstWindow)
  window.color.copy(blue)
  window.intensity = 2.4

  const names = ['fire', 'window', 'lamps'] as const
  return (frame: Lighting) => {
    if (!frame) return
    const { hearth, outside, heat, fade, light, shift } = frame
    const k = heat.value, t = fade.value
    bounce.intensity = .72 * t
    if (!light) {
      fire.intensity = lamps.intensity = ambient.intensity = 0
      hearthLight.position.set(hearth.x * .5, hearth.height * (.42 + k - .96), hearth.z * .18).lerp(firstFire, 1 - t)
      hearthLight.intensity = THREE.MathUtils.lerp(1450, 2300 * k, t)
      window.position.set(outside.x * .36, outside.height * .16, outside.z * .09).lerp(firstWindow, 1 - t)
      window.color.copy(blue)
      window.intensity = 2.4
      return
    }
    // Match the previous diffuse light on the board with one gain for all three sources.
    const gain = .34 * Math.PI * t
    hearthLight.intensity = 1450 * (1 - t)
    ambient.color.setRGB(0, 0, 0)
    ambient.intensity = gain
    for (const name of names) {
      const source = sources[name], data = light[name]
      const strength = source === fire ? k : 1
      source.position.fromArray(data.place)
      if (source !== lamps) source.position.add(shift)
      source.color.fromArray(data.color)
      if (source === lamps) source.color.lerp(candle, .8)
      source.intensity = gain * data.strength * strength
      ambient.color.add(indirect.fromArray(data.all_sides).multiplyScalar(strength))
    }
    // From the measured place it mirrors in the cocoa, so it stands higher and more to the side.
    window.position.set(outside.x * .42, outside.height * .15, outside.z * .09).lerp(firstWindow, 1 - t)
    window.color.lerp(blue, 1 - t)
    // The window in the picture is out of focus; its cool edge on the build is wanted stronger than measured.
    window.color.lerp(blue, .5)
    window.intensity += 2.4 - 1.1 * t
  }
}

export function createStage(weak = false, maxSize = Infinity) {
  const world = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, .5, 250)
  const room = createRoom(maxSize, camera.position)
  world.add(room.room)

  const clothMaterial = createClothMaterial()
  const boardWood = wood()
  const stain = boardContact()
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(408, 289),
    clothMaterial,
  )
  // Join the same transparent pass as the standing pictures, but keep writing depth.
  clothMaterial.transparent = true
  cloth.renderOrder = -2
  cloth.rotation.x = -Math.PI / 2
  cloth.position.set(0, CLOTH_Y, 93)
  world.add(cloth)

  const tableShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(69, 65),
    new THREE.MeshBasicMaterial({ map: stain, transparent: true, depthWrite: false, toneMapped: false }),
  )
  tableShadow.rotation.x = -Math.PI / 2
  tableShadow.position.set(1.1, CLOTH_Y + .02, 1.7)
  world.add(tableShadow)

  const board = new THREE.Group()
  const side = new THREE.Mesh(roundedBoardEdge(), new THREE.MeshStandardMaterial({ map: boardWood, roughness: .74 }))
  const top = new THREE.Mesh(new THREE.CircleGeometry(BOARD_TOP_RADIUS, 96), new THREE.MeshStandardMaterial({ map: boardWood, roughness: .83 }))
  top.rotation.x = -Math.PI / 2
  top.position.y = BOARD_TOP_Y
  top.receiveShadow = true
  board.add(side, top)
  world.add(board)

  const key = new THREE.DirectionalLight('#ffd3aa', 2.55)
  key.position.set(-43, 48, 26)
  key.castShadow = true
  function visibilityChanged() {
    if (document.hidden) room.pause()
    else void room.load(weak)
  }
  function setWeak(next: boolean) {
    weak = next
    visibilityChanged()
    key.shadow.mapSize.setScalar(weak ? 512 : 1024)
    key.shadow.needsUpdate = true
  }
  setWeak(weak)
  key.shadow.camera.left = key.shadow.camera.bottom = -38
  key.shadow.camera.right = key.shadow.camera.top = 38
  key.shadow.camera.near = 8
  key.shadow.camera.far = 151
  key.shadow.bias = -.00022
  key.shadow.normalBias = .11
  key.shadow.radius = 2.6
  key.shadow.autoUpdate = false
  world.add(key)
  const light = boardLights(world)

  function project(aspect: number) {
    const far = camera.position.length() + Math.max(250, room.depth) + 1
    if (camera.aspect === aspect && camera.far === far) return
    camera.aspect = aspect
    camera.far = far
    camera.updateProjectionMatrix()
  }
  const halfFovTangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  return {
    world, camera, board, key, halfFovTangent, setWeak, visibilityChanged,
    layout(w: number, h: number) {
      const aspect = w / h
      const desk = THREE.MathUtils.smoothstep(w, 530, 1016)
      // A short canvas includes the portrait web pane above the leaf.
      // Preserve enough vertical field for a 38 cm house through a board turn.
      const tallPane = THREE.MathUtils.smoothstep(h / w, .85, 1.46)
      const shortPane = 1 - THREE.MathUtils.smoothstep(h, 255, 390)
      const span = Math.max(THREE.MathUtils.lerp(68, 111, desk), aspect * (58 + 12 * shortPane))
      const distance = span / (2 * aspect * halfFovTangent)
      const aim = THREE.MathUtils.lerp(16.5, 23, tallPane) - 2.5 * desk - 2.8 * shortPane
      return { desk, empty: { aim, distance } }
    },
    frame({ aim, distance }: CameraPose, aspect: number, physicalHeight: number) {
      camera.position.set(0, aim + distance * cameraElevation.sine, distance * cameraElevation.cosine)
      light(room.frame(physicalHeight, aspect))
      project(aspect)
      camera.lookAt(0, aim, 0)
      camera.updateMatrixWorld()
    },
    update(time: number, extra: number, calm: boolean) {
      project(camera.aspect)
      light(room.update(time, extra, calm))
    },
    dispose() {
      room.dispose()
      for (const mesh of [cloth, tableShadow, side, top]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      clothMaterial.map?.dispose()
      boardWood.dispose()
      stain.dispose()
      key.shadow.dispose()
    },
    get textureBytes() {
      return room.textureBytes + Math.ceil((256 ** 2 + 512 ** 2 + 128 ** 2) * 4 * 4 / 3) + key.shadow.mapSize.x ** 2 * 8
    },
  }
}
