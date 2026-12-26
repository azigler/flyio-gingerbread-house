// A stand-in for the kitchen until scene/index.ts is there: simple shapes that fall into place.
// It sits behind the same door (scene/types.ts). When the real scene lands, this file goes.
import * as THREE from 'three'
import type { Answer, Piece, Side } from '../rules/types.ts'
import { type Look, lookOf } from '../web/looks.ts'
import type { CreateScene } from './types.ts'

const FACING: Record<Side, number> = { front: -30, right: -118, back: 150, left: 62 }
const EVERY = 0.3
const FALL = 0.6

function gingham(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const pen = c.getContext('2d')
  if (pen) {
    pen.fillStyle = '#f0e2d2'
    pen.fillRect(0, 0, 128, 128)
    pen.fillStyle = 'rgb(176 26 30 / .62)'
    pen.fillRect(0, 0, 64, 128)
    pen.fillRect(0, 0, 128, 64)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(35, 21.7)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** The room out of focus: fire on the left, the blue hour in the window on the right. */
function room(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const pen = c.getContext('2d')
  const blob = (x: number, y: number, r: number, inner: string, outer: string, hard = 0) => {
    if (!pen) return
    const g = pen.createRadialGradient(x, y, r * hard, x, y, r)
    g.addColorStop(0, inner)
    g.addColorStop(1, outer)
    pen.fillStyle = g
    pen.fillRect(x - r, y - r, r * 2, r * 2)
  }
  if (pen) {
    const wall = pen.createLinearGradient(0, 0, 1024, 0)
    for (const [at, colour] of [[0, '#3a0f0c'], [0.3, '#4a1512'], [0.42, '#2a2233'], [0.56, '#2b2a42'], [1, '#232845']] as const) wall.addColorStop(at, colour)
    pen.fillStyle = wall
    pen.fillRect(0, 0, 1024, 512)
    pen.filter = 'blur(9px)'
    pen.fillStyle = '#160604'
    pen.fillRect(110, 210, 200, 320)
    pen.fillStyle = '#2f62b4'
    pen.fillRect(650, -20, 300, 330)
    pen.fillStyle = '#b9cbe8'
    pen.fillRect(650, 220, 300, 90)
    pen.fillStyle = '#8c8aa6'
    for (const x of [640, 794, 944]) pen.fillRect(x, -20, 13, 340)
    for (const y of [70, 190, 305]) pen.fillRect(640, y, 316, 12)
    pen.fillStyle = '#5c0d13'
    pen.fillRect(560, -20, 88, 500)
    pen.fillRect(950, -20, 90, 500)
    pen.fillStyle = '#6d1015'
    pen.fillRect(330, 60, 50, 110)
    pen.fillRect(322, 140, 70, 36)
    pen.filter = 'none'
    blob(210, 440, 190, 'rgb(255 150 50 / .95)', 'rgb(200 50 10 / 0)')
    blob(200, 440, 90, 'rgb(255 236 170 / 1)', 'rgb(255 160 60 / 0)')
    for (let i = 0; i < 26; i++) blob(20 + i * 17, 40 + Math.sin(i * 0.9) * 16 + (i % 3) * 9, 13, 'rgb(255 232 170 / .95)', 'rgb(255 200 110 / 0)', 0.35)
    for (let i = 0; i < 12; i++) blob(640 + i * 27, 338 + (i % 2) * 8, 12, 'rgb(255 226 160 / .95)', 'rgb(255 200 110 / 0)', 0.35)
    for (let i = 0; i < 30; i++) blob(655 + ((i * 97) % 290), (i * 53) % 220, 5 + (i % 4) * 2, 'rgb(240 246 255 / .85)', 'rgb(220 232 255 / 0)', 0.3)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function shape(look: Look, [w, h, d]: Piece['size'], eave: number): THREE.BufferGeometry[] {
  const up = (g: THREE.BufferGeometry, y = h / 2) => g.translate(0, y, 0)
  switch (look.kind) {
    case 'gable': {
      const top = Math.min(h * 0.92, eave || h * 0.55)
      const s = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, top], [0, h], [-w / 2, top]].map(([x, y]) => new THREE.Vector2(x, y)))
      return [new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2)]
    }
    case 'tube':
      return [up(new THREE.CylinderGeometry(w / 2, w / 2, h, 32))]
    case 'cone':
      return [up(new THREE.ConeGeometry(w / 2, h, 24))]
    case 'round':
      return [up(new THREE.CylinderGeometry(w / 2, w / 2, d, 28).rotateX(Math.PI / 2))]
    case 'door':
      return [new THREE.BoxGeometry(w, h - w / 2, d).translate(0, (h - w / 2) / 2, 0), new THREE.CylinderGeometry(w / 2, w / 2, d, 28).rotateX(Math.PI / 2).translate(0, h - w / 2, 0)]
    case 'ball':
      return [new THREE.SphereGeometry(0.5, 20, 14).scale(w, h, d).translate(0, h / 2, 0)]
    case 'mound':
      return [new THREE.SphereGeometry(0.5, 24, 12, 0, 7, 0, Math.PI / 2).scale(w, h * 2, d)]
    case 'snowman':
      return [[0.24, 0.27], [0.58, 0.2], [0.85, 0.14]].map(([y = 0, r = 0]) => new THREE.SphereGeometry(h * r, 20, 14).translate(0, h * y, 0))
    case 'figure':
      return [[0.3, 0.27], [0.72, 0.21]].map(([y = 0, r = 0]) => new THREE.SphereGeometry(h * r, 20, 14).translate(0, h * y, 0))
    case 'post':
      return [up(new THREE.CylinderGeometry(0.5, 0.5, h, 14))]
    case 'fence':
      return [-1, 1].map((s) => new THREE.TorusGeometry(w / 4.6, 0.45, 8, 20).translate((s * w) / 4, h / 2, 0))
    default:
      return [up(new THREE.BoxGeometry(w, h, d))]
  }
}

interface Faller {
  thing: THREE.Object3D
  to: THREE.Vector3
  start: number
  side: Side
}

export const createScene: CreateScene = (canvas) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.shadowMap.enabled = true
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const world = new THREE.Scene()
  const eye = new THREE.PerspectiveCamera(29, 1, 1, 900)
  const board = new THREE.Group()
  const house = new THREE.Group()
  const mat = (colour: string, roughness = 0.9) => new THREE.MeshStandardMaterial({ color: colour, roughness })

  const table = new THREE.Mesh(new THREE.PlaneGeometry(420, 260).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: gingham(), roughness: 0.95 }))
  table.position.set(0, -2.2, 72) // its far edge is at -58, and the room begins behind it
  table.receiveShadow = true
  const wood = new THREE.Mesh(new THREE.CylinderGeometry(27, 26.4, 2.2, 72), mat('#8a5230', 0.6))
  wood.position.y = -1.4 // well under the snow, or the two flicker into each other
  const snow = new THREE.Mesh(new THREE.CylinderGeometry(23.5, 24.3, 0.5, 72), mat('#f3ebe4', 0.8))
  snow.position.y = -0.24
  for (const m of [wood, snow]) m.receiveShadow = m.castShadow = true
  board.add(wood, snow, house)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ map: room(), toneMapped: false }))
  world.add(table, board, wall)

  world.add(new THREE.HemisphereLight('#b7c6f0', '#5a3524', 0.85))
  const moon = new THREE.DirectionalLight('#b4cbf6', 1.5)
  moon.position.set(60, 60, 10)
  const lamp = new THREE.DirectionalLight('#ffdcb8', 2.3)
  lamp.position.set(28, 62, 70)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  Object.assign(lamp.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 240 })
  lamp.shadow.radius = 5
  lamp.shadow.normalBias = 0.3
  const fire = new THREE.PointLight('#ffa860', 2300, 0, 1.9)
  fire.position.set(-58, 20, 8)
  world.add(moon, lamp, fire)

  const things = new Map<string, THREE.Object3D>()
  let queue: Faller[] = []
  let clock = 0
  let next = 0
  let angle = FACING.front
  let goal = angle
  let told: Side = 'front'
  let tell: (side: Side) => void = () => {}
  let eave = 0
  let gone = false
  let before = performance.now()
  let still = 0
  let slow = 0
  let sharp = 1
  let grip: { x: number; angle: number } | null = null

  function build(piece: Piece): THREE.Object3D {
    const look = lookOf(piece.part, piece.material)
    const group = new THREE.Group()
    if (look.kind === 'slab' && piece.on === 'board') eave = Math.max(eave, piece.size[1])
    const glow = look.colour === '#ffb347' || look.colour === '#ff9a2e'
    const material = mat(look.colour, look.kind === 'ball' ? 0.45 : 0.9)
    if (glow) {
      material.emissive.set('#ff9a2e')
      material.emissiveIntensity = 0.9
    }
    for (const g of shape(look, piece.size, eave)) {
      const mesh = new THREE.Mesh(g, material)
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
    if (look.trim && look.kind !== 'slab') {
      const [w, h, d] = piece.size
      for (const g of shape(look, [w + 1.1, h + (look.kind === 'round' ? 1.1 : 0.55), d * 0.7], eave)) {
        const mesh = new THREE.Mesh(look.kind === 'round' ? g.translate(0, -0.55, 0) : g, mat(look.trim, 0.55))
        mesh.castShadow = true
        group.add(mesh)
      }
    }
    group.position.set(...piece.pos)
    group.quaternion.set(...piece.quat)
    return group
  }
  function drop(id: string): void {
    const thing = things.get(id)
    if (!thing) return
    house.remove(thing)
    things.delete(id)
    queue = queue.filter((f) => f.thing !== thing)
    thing.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
  }
  function put(piece: Piece): THREE.Object3D {
    drop(piece.id)
    const thing = build(piece)
    things.set(piece.id, thing)
    house.add(thing)
    return thing
  }
  function land(): void {
    for (const f of queue) {
      f.thing.visible = true
      f.thing.position.copy(f.to)
    }
    queue = []
    next = clock
  }

  function sharpen(to: number): void {
    if (to === sharp) return
    sharp = to
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * sharp)
  }
  function size(): void {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * sharp)
    renderer.setSize(w, h, false)
    eye.aspect = w / h
    const half = Math.tan((eye.fov * Math.PI) / 360)
    const far = Math.max(100, 38 / (half * eye.aspect))
    eye.position.set(0, far * 0.32, far)
    eye.lookAt(0, 9, 0)
    // The room fills the upper half of the picture, whatever the shape of the screen.
    const away = far + 200
    const down = far * 0.32 - (away * (far * 0.32 - 9)) / far
    const wide = Math.max(away * half * eye.aspect * 2.1, away * half * 2.6)
    wall.scale.set(wide / 2, wide / 2, 1)
    wall.position.set(0, down + away * half * 1.02 - wide / 4 + 4, -200)
    eye.updateProjectionMatrix()
    still = 0
  }

  function frame(now: number): void {
    if (gone) return
    // Still too slow when coarse: then fewer pictures, so that the page itself stays quick.
    if (slow > 6 && now - before < 140) {
      requestAnimationFrame(frame)
      return
    }
    const step = Math.min(1, (now - before) / 1000)
    // A slow machine draws coarser while things move, and sharp again when they rest.
    slow = still < 2 && step > 0.07 ? slow + 1 : still < 2 ? slow : 0
    sharpen(slow > 2 ? 0.45 : 1)
    before = now
    // Nothing moves: then nothing is drawn, and the battery is glad.
    if (Math.abs(goal - angle) > 0.05 || queue.length || grip) still = 0
    if (canvas.clientWidth && still++ < 6) {
      clock += step
      for (const f of queue) {
        const t = (clock - f.start) / FALL
        if (t < 0) continue
        if (!f.thing.visible) {
          f.thing.visible = true
          goal = FACING[f.side]
        }
        const k = Math.min(1, t)
        f.thing.position.copy(f.to)
        f.thing.position.y += calm.matches ? 0 : 26 * (1 - k * k)
      }
      queue = queue.filter((f) => clock - f.start < FALL)
      const way = ((((goal - angle) % 360) + 540) % 360) - 180
      if (calm.matches) angle = goal
      else angle += way * Math.min(1, step * 2.6)
      if (Math.abs(way) < 0.05) angle = goal
      board.rotation.y = (angle * Math.PI) / 180
      renderer.render(world, eye)
    }
    requestAnimationFrame(frame)
  }

  // The person may turn the board.
  const down = (e: PointerEvent) => {
    grip = { x: e.clientX, angle }
    canvas.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (!grip) return
    goal = angle = grip.angle + (e.clientX - grip.x) * 0.45
  }
  const up = () => {
    if (!grip) return
    grip = null
    const off = (side: Side) => Math.abs(((((FACING[side] - angle) % 360) + 540) % 360) - 180)
    const side = (Object.keys(FACING) as Side[]).sort((a, b) => off(a) - off(b))[0] ?? 'front'
    if (side !== told) tell((told = side))
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  size()
  requestAnimationFrame(frame)

  return {
    load(state) {
      for (const id of [...things.keys()]) drop(id)
      queue = []
      eave = Math.max(0, ...state.pieces.filter((p) => lookOf(p.part).kind === 'slab' && p.on === 'board').map((p) => p.size[1]))
      for (const piece of state.pieces) put(piece)
      goal = FACING[state.sees]
      still = 0
    },
    play(answer: Answer) {
      if (answer.status === 'refused') return
      still = 0
      for (const id of answer.gone) drop(id)
      for (const piece of answer.moved) put(piece)
      for (const piece of answer.pieces) {
        const thing = put(piece)
        thing.visible = false
        next = Math.max(next, clock) + (answer.op === 'row' ? EVERY / 3 : EVERY)
        queue.push({ thing, to: thing.position.clone(), start: next, side: piece.side })
      }
    },
    stop() {
      land()
      still = 0
    },
    show(where) {
      if (typeof where === 'string') goal = FACING[where]
      else {
        const thing = things.get(where.id)
        if (thing) goal = (Math.atan2(-thing.position.x, thing.position.z) * 180) / Math.PI - 20
      }
    },
    onSide(t) {
      tell = t
    },
    resize: size,
    dispose() {
      gone = true
      renderer.dispose()
    },
  }
}
