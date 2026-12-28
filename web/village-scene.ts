import * as T from 'three'
import { model } from '../scene/model.ts'
import { open } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import type { VillageHouse } from '../server/wire.ts'
import type { Session } from './session.ts'
import type { inReach } from './village.ts'

const tilt = .28
const up = Math.sqrt(1 - tilt * tilt)

// A soft spot for snowflakes, pools of light and the shadow under each house.
function spot() {
  const rgba = new Uint8Array(64 * 64 * 4).fill(255)
  for (let i = 0; i < 64 * 64; i++) {
    const r = Math.hypot(i % 64 - 31.5, Math.floor(i / 64) - 31.5) / 32
    rgba[4 * i + 3] = 255 * Math.max(0, 1 - r * r) ** 3
  }
  const texture = new T.DataTexture(rgba, 64, 64)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

// Distant roofs and snowy firs move more slowly than the street.
function skyline(map: T.Texture) {
  const far = new T.Group()
  function batch(geometry: T.BufferGeometry, material = new T.MeshBasicMaterial()) {
    const mesh = new T.InstancedMesh(geometry, material, 512)
    mesh.count = 0
    far.add(mesh)
    const stamp = new T.Object3D()
    return (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
      stamp.position.set(x, y, z)
      stamp.scale.set(w, h, d)
      stamp.updateMatrix()
      mesh.setMatrixAt(mesh.count, stamp.matrix)
      mesh.setColorAt(mesh.count++, new T.Color(color))
    }
  }
  const mound = batch(new T.SphereGeometry(1, 24, 12))
  const block = batch(new T.BoxGeometry())
  const roof = batch(new T.ConeGeometry(.707, 1, 4).rotateY(Math.PI / 4))
  const pine = batch(new T.ConeGeometry(.5, 1, 8))
  const glow = batch(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: .5 }))
  for (let i = -1; i < 6; i++) {
    mound(i + .28, -.37, -1.4, .86, .36, .35, 0x647dab)
    mound(i + .75, -.31, -1.22, .66, .28, .28, 0x526d9e)
    for (let j = 0; j < 14; j++) {
      const x = i + j / 14
      const h = .11 + .2 * Math.cos(j * 2.13) ** 2
      pine(x, -.11 + h / 2, -.98, h * .46, h, h * .46, 0x355381)
    }
    for (const x of [i + .12, i + .55, i + .72]) {
      block(x, -.045, -.8, .14, .14, .12, 0x2c4268)
      roof(x, .071, -.8, .19, .12, .17, 0xaecbf0)
      for (const dx of [-.038, 0, .038]) block(x + dx, -.021, -.734, .018, .032, .005, 0xffd080)
      glow(x, -.02, -.72, .24, .15, 1, 0xffb460)
    }
    for (const [offset, height] of [[.28, .35], [.36, .21], [.91, .26]] as const) {
      for (let k = 0; k < 3; k++) {
        const r = height * (.54 - k * .12)
        const y = -.1 + height * (.32 + k * .24)
        pine(i + offset, y, -.64, r, height * .56, r, 0x193b5c)
        pine(i + offset, y + .033, -.64, r * .93, height * .49, r * .93, 0x9fbee2)
      }
    }
  }
  return far
}

function snowfall(scene: T.Scene, map: T.Texture) {
  const flakes = [4, 8, 13].map((size, layer) => {
    const position = new T.BufferAttribute(new Float32Array((320 >> layer) * 3), 3)
    for (let i = 0; i < position.count; i++) position.setXYZ(i, Math.random(), Math.random(), 0)
    const geometry = new T.BufferGeometry().setAttribute('position', position)
    const material = new T.PointsMaterial({ size, map, transparent: true, opacity: .9 - layer * .19, depthWrite: false, depthTest: false })
    const points = new T.Points(geometry, material)
    points.renderOrder = 5
    scene.add(points)
    return { points, position }
  })
  return (camera: T.OrthographicCamera, dt: number) => {
    for (const [layer, { points, position }] of flakes.entries()) {
      points.quaternion.copy(camera.quaternion)
      points.position.set(0, camera.bottom * up, -camera.bottom * tilt)
      points.scale.set(camera.right, camera.top - camera.bottom, 1)
      if (!dt) continue
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i)
        const fall = dt * (.035 + layer * .026 + (i % 7) * .004)
        position.setXY(i, (position.getX(i) + 1 + fall * .3 * Math.sin(i + 8 * y)) % 1, (y + 1 - fall) % 1)
      }
      position.needsUpdate = true
    }
  }
}

function hill(map: T.Texture) {
  const profile = [[0, -.11], [.54, -.11], [.51, -.076], [.48, -.045], [.43, -.016], [.38, 0], [0, 0]] as const
  const snow = new T.Mesh(new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), 48), new T.MeshLambertMaterial({ color: 0xdde9ff }))
  const shade = new T.Mesh(new T.PlaneGeometry(.95, .95), new T.MeshBasicMaterial({ color: 0x354c82, map, transparent: true, opacity: .76, depthWrite: false }))
  shade.rotation.x = -Math.PI / 2
  shade.position.y = .002
  snow.add(shade)
  return snow
}

function bake(state: State2) {
  const built = model(state, 'village')
  const box = new T.Box3().setFromObject(built.group)
  const centre = box.getCenter(new T.Vector3())
  const size = box.getSize(new T.Vector3())
  built.group.position.sub(centre)
  built.group.position.y += size.y / 2
  const pivot = new T.Group()
  pivot.add(built.group)
  pivot.rotation.y = -.37
  return { built, pivot, width: Math.hypot(size.x, size.z), height: size.y }
}

interface Plot {
  snow: T.Mesh
  state?: State2
  house?: ReturnType<typeof bake>
}

export function lightVillage(canvas: HTMLCanvasElement, session: Session, houses: VillageHouse[], failed: () => void) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) throw new Error('No WebGL')
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, .01, 30)
  camera.position.set(0, 10 * tilt, 10 * up)
  camera.lookAt(0, 0, 0)
  const key = new T.DirectionalLight(0xffdbad, 2.15)
  key.position.set(-4, 6, 4)
  const rim = new T.DirectionalLight(0xc1dcff, 1.8)
  rim.position.set(3, 4, -5)
  const map = spot()
  const far = skyline(map)
  const hilltop = hill(map)
  const ground = new T.Mesh(new T.PlaneGeometry(12, 8), new T.MeshBasicMaterial({ color: 0x9cb7de }))
  ground.rotation.x = -Math.PI / 2
  ground.position.set(0, -.095, 3.1)
  scene.add(key, rim, new T.HemisphereLight(0xfffaff, 0x9592ae, 1.65), ground, far)
  const fall = snowfall(scene, map)
  const plots = new Map<number, Plot>()
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let then = 0
  let disposed = false
  let room = 1

  function wake() {
    if (!disposed && !document.hidden && !frame) frame = requestAnimationFrame(draw)
  }

  function draw(now: number) {
    frame = 0
    if (disposed || document.hidden) return
    const dt = still.matches || !then ? 0 : Math.min(.08, (now - then) / 1000)
    then = now
    // Only build one mesh per frame. Visible plots come before the neighbours.
    let next: Plot | undefined
    for (const plot of plots.values()) {
      if (plot.state && (!next || plot.snow.visible)) next = plot
    }
    if (next?.state) {
      next.house = bake(next.state)
      next.state = undefined
      next.snow.add(next.house.pivot)
      wake()
    }
    for (const { snow, house } of plots.values()) {
      if (!snow.visible || !house) continue
      house.pivot.rotation.y += dt * .21
      house.pivot.scale.setScalar(Math.min(.83 / house.width, room / (house.height * up + house.width * tilt / 2)))
    }
    fall(camera, dt)
    renderer.render(scene, camera)
    if (!still.matches) wake()
  }

  function remove(index: number, plot: Plot) {
    scene.remove(plot.snow)
    plot.house?.built.dispose()
    plots.delete(index)
  }

  function approach(index: number) {
    const plot: Plot = { snow: hilltop.clone() }
    scene.add(plot.snow)
    plots.set(index, plot)
    session.neighbour(houses[index]!.id).then(one => {
      if (plots.get(index) !== plot) return
      plot.state = open(one.state)
      wake()
    }).catch(() => {})
    return plot
  }

  function visibility() {
    cancelAnimationFrame(frame)
    then = frame = 0
    wake()
  }
  document.addEventListener('visibilitychange', visibility)
  still.addEventListener('change', visibility)
  canvas.addEventListener('webglcontextlost', failed)

  return {
    move(near: ReturnType<typeof inReach>, pitch: number, top: number, height: number) {
      const { clientWidth: width, clientHeight } = canvas
      const old = renderer.getSize(new T.Vector2())
      if (width !== old.x || clientHeight !== old.y) renderer.setSize(width, clientHeight, false)
      room = Math.max(.24, height / pitch - .24)
      camera.right = width / pitch
      camera.top = top / pitch + room
      camera.bottom = camera.top - clientHeight / pitch
      camera.updateProjectionMatrix()
      if (near[0]) far.position.x = ((near[0].x / pitch - near[0].index) * .3) % 1
      for (const [index, plot] of plots) {
        if (!near.some(p => p.index === index)) remove(index, plot)
      }
      for (const { index, x, visible } of near) {
        const plot = plots.get(index) ?? approach(index)
        plot.snow.position.x = x / pitch
        plot.snow.visible = visible
      }
      wake()
    },
    turn(index: number, angle: number) {
      const house = plots.get(index)?.house
      if (house) house.pivot.rotation.y += angle
      wake()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', visibility)
      still.removeEventListener('change', visibility)
      canvas.removeEventListener('webglcontextlost', failed)
      plots.forEach((plot, index) => remove(index, plot))
      scene.add(hilltop)
      scene.traverse(object => {
        if (object instanceof T.InstancedMesh) object.dispose()
        if (object instanceof T.Mesh || object instanceof T.Points) {
          object.geometry.dispose()
          object.material.dispose()
        }
      })
      map.dispose()
      renderer.dispose()
    },
  }
}
