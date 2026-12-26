import * as THREE from 'three'
import { BOARD_RADIUS_CM } from '../rules/parts.ts'
import { createRoom, randomStream } from './room.ts'

export const BOARD_RADIUS = BOARD_RADIUS_CM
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

function napkin() {
  const ctx = paint(256)
  const rng = randomStream(8061)
  const pixels = ctx.createImageData(256, 256)
  const shades = [[190, 148, 133], [143, 78, 68], [110, 52, 50]]
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const stripe = Number(x >= 128) + Number(y >= 128)
      const shade = shades[stripe]!
      const thread = (x % 4 < 2 ? 4 : -4) + (y % 4 < 2 ? 5 : -5)
      const noise = 13 * (rng() - .5) + thread
      const i = (y * 256 + x) * 4
      pixels.data[i] = shade[0]! + noise
      pixels.data[i + 1] = shade[1]! + noise
      pixels.data[i + 2] = shade[2]! + noise
      pixels.data[i + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const map = texture(ctx)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(37, 27)
  return map
}

function wood(sugar: boolean) {
  const ctx = paint(512)
  const rng = randomStream(sugar ? 236 : 110)
  const data = ctx.createImageData(512, 512)
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const wave = y + 2.4 * Math.sin(x * .019 + y * .024) + 1.4 * Math.sin(x * .063 - y * .046)
      const grain = Math.sin(wave * .7) * 6 + Math.cos(wave * 2.5) * 4 + Math.sin(wave * .095) * 12 + 9 * (rng() - .5)
      const i = (y * 512 + x) * 4
      data.data[i] = 130 + grain
      data.data[i + 1] = 78 + .81 * grain
      data.data[i + 2] = 48 + .56 * grain
      data.data[i + 3] = 255
    }
  }
  ctx.putImageData(data, 0, 0)
  if (sugar) {
    const dust = ctx.createRadialGradient(248, 258, 20, 248, 258, 221)
    dust.addColorStop(0, 'rgba(243,224,202,.88)')
    dust.addColorStop(.66, 'rgba(230,211,193,.79)')
    dust.addColorStop(.84, 'rgba(229,209,190,.27)')
    dust.addColorStop(1, 'rgba(229,209,190,0)')
    ctx.fillStyle = dust
    ctx.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 2700; i++) {
      const a = rng() * Math.PI * 2
      const radius = Math.sqrt(rng()) * 221 * (1 + .04 * Math.sin(13 * a) + .025 * Math.sin(22 * a))
      ctx.fillStyle = i % 4 ? 'rgba(255,235,218,.36)' : 'rgba(95,56,38,.28)'
      ctx.beginPath()
      ctx.arc(248 + radius * Math.cos(a), 258 + radius * Math.sin(a), .4 + rng() * 1.7, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
  return texture(ctx)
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

export function createStage() {
  const world = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, .5, 250)
  const room = createRoom()
  world.add(room.room, room.flakes)

  const clothMap = napkin()
  const woodTop = wood(true)
  const woodSide = wood(false)
  const stain = boardContact()
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(408, 289),
    new THREE.MeshStandardMaterial({ map: clothMap, roughness: .95 }),
  )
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
  const profile = [
    [0, CLOTH_Y - CLOTH_SINK], [28.8, CLOTH_Y - CLOTH_SINK], [29.55, -3.15],
    [29.89, -2.64], [30, -2.05], [30, -.85], [29.78, -.38], [29.36, -.10],
    [28.7, 0],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const side = new THREE.Mesh(new THREE.LatheGeometry(profile, 96), new THREE.MeshStandardMaterial({ map: woodSide, roughness: .61 }))
  const top = new THREE.Mesh(new THREE.CircleGeometry(28.72, 96), new THREE.MeshStandardMaterial({ map: woodTop, roughness: .83 }))
  top.rotation.x = -Math.PI / 2
  top.receiveShadow = true
  board.add(side, top)
  world.add(board)

  const key = new THREE.DirectionalLight('#ffdcc2', 2.35)
  key.position.set(-36, 57, 39)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = key.shadow.camera.bottom = -38
  key.shadow.camera.right = key.shadow.camera.top = 38
  key.shadow.camera.near = 8
  key.shadow.camera.far = 151
  key.shadow.bias = -.00022
  key.shadow.normalBias = .11
  key.shadow.autoUpdate = false
  key.shadow.needsUpdate = true
  const windowLight = new THREE.DirectionalLight('#adcaff', 1.95)
  windowLight.position.set(34, 39, -43)
  const roomFill = new THREE.HemisphereLight('#fce2cd', '#775144', 1.53)
  const fire = new THREE.PointLight('#ffae78', 770, 115, 2)
  fire.position.set(-31, 8, -21)
  world.add(key, windowLight, roomFill, fire)

  return {
    world, camera, board, key,
    resize(w: number, h: number, physicalHeight: number) {
      const aspect = w / h
      const desk = THREE.MathUtils.smoothstep(aspect, .60, 1.62)
      const span = THREE.MathUtils.lerp(66.5, 111, desk)
      const distance = span / (2 * aspect * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
      const aim = THREE.MathUtils.lerp(19.5, 12.3, desk)
      camera.position.set(0, aim + distance * .32, distance * .948)
      camera.aspect = aspect
      camera.far = Math.max(250, distance + 250)
      camera.lookAt(0, aim, 0)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      const backEdge = new THREE.Vector3(0, CLOTH_Y, -51.5).project(camera)
      room.resize((1 - backEdge.y) / 2, physicalHeight)
      return desk
    },
    update(time: number) {
      room.update(time)
      fire.position.x = -31 + 1.1 * Math.sin(time * 9.6) + .35 * Math.sin(time * 56.2)
      fire.position.y = 8 + .8 * Math.sin(time * 8.5)
    },
    dispose() {
      room.dispose()
      for (const mesh of [cloth, tableShadow, side, top]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      for (const map of [clothMap, woodTop, woodSide, stain]) map.dispose()
      key.shadow.dispose()
    },
    textureBytes: room.textureBytes + Math.ceil((256 ** 2 + 2 * 512 ** 2 + 128 ** 2) * 4 * 4 / 3) + 1024 ** 2 * 8,
  }
}
