import * as T from 'three'
import { frontAngle } from '../scene/framing.ts'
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
  const batches: (() => void)[] = []
  function batch(geometry: T.BufferGeometry, material: T.Material = new T.MeshLambertMaterial({ color: 0xb2caed })) {
    const stamps: { matrix: T.Matrix4; color: T.Color }[] = []
    batches.push(() => {
      const mesh = new T.InstancedMesh(geometry, material, stamps.length)
      stamps.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, color)
      })
      far.add(mesh)
    })
    return (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
      const matrix = new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z)
      stamps.push({ matrix, color: new T.Color(color) })
    }
  }
  const mound = batch(new T.SphereGeometry(1, 24, 12))
  const block = batch(new T.BoxGeometry(), new T.MeshBasicMaterial())
  const roof = batch(new T.ConeGeometry(.707, 1, 4).rotateY(Math.PI / 4))
  const pine = batch(new T.ConeGeometry(.5, 1, 8), new T.MeshLambertMaterial({ color: 0xb2caed, flatShading: true }))
  const glow = batch(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: .5 }))
  // Four hills make one repeating stretch of the distant street.
  for (let i = -1; i < 8; i++) {
    const bend = (i + 4) % 4
    mound(i + .28, -.37, -1.4, .86, .36 + .04 * Math.sin(bend * 2), .35, 0x7893c1)
    mound(i + .75, -.31, -1.22, .66, .28, .28, 0x506b9a)
    for (let j = 0; j < 15; j++) {
      const x = i + j / 15
      const h = .095 + .18 * Math.cos(j * 2.13 + bend) ** 2
      for (let k = 0; k < 3; k++) {
        const w = h * (.56 - k * .12)
        pine(x, -.11 + h * (.27 + k * .24), -.98, w, h * .52, w, 0x334d78)
      }
    }
    for (const offset of [.04, .45, .63]) {
      const x = i + offset + .1 * Math.sin(17 * offset + bend)
      const y = -.025 + .026 * Math.cos(offset * 12 + bend)
      block(x, y - .03, -.8, .14, .14, .12, 0x2c4268)
      block(x + .045, y + .087, -.8, .022, .08, .022, 0x344b70)
      roof(x, y + .074, -.8, .195, .108, .17, 0x1b3451)
      roof(x, y + .09, -.8, .195, .108, .17, 0x9ebbe0)
      for (const dx of [-.039, .039]) {
        for (const dy of [-.011, .009]) block(x + dx, y + dy, -.733, .021, .016, .005, 0xffd080)
      }
      glow(x, y, -.72, .26, .17, 1, 0xffaa50)
    }
    for (const offset of [.22, .31, .83, .93]) {
      const h = .22 + .15 * Math.sin(offset * 9 + bend) ** 2
      for (let k = 0; k < 4; k++) {
        const w = h * (.47 - k * .078)
        const y = -.1 + h * (.24 + k * .194)
        pine(i + offset, y, -.64, w, h * .46, w, 0x173955)
        pine(i + offset, y + .022, -.64, w * .93, h * .43, w * .93, 0x90b2d7)
      }
    }
  }
  for (const finish of batches) finish()
  return far
}

function snowfall(scene: T.Scene, map: T.Texture) {
  const flakes = [4, 7, 11].map((size, layer) => {
    const position = new T.BufferAttribute(new Float32Array((320 >> layer) * 3), 3)
    for (let i = 0; i < position.count; i++) position.setXYZ(i, Math.random(), Math.random(), 0)
    const geometry = new T.BufferGeometry().setAttribute('position', position)
    const material = new T.PointsMaterial({ size, map, transparent: true, opacity: .76 - layer * .17, depthWrite: false, depthTest: false })
    const points = new T.Points(geometry, material)
    points.renderOrder = 5
    scene.add(points)
    return { points, position }
  })
  return (camera: T.OrthographicCamera, dt: number) => {
    for (const [layer, { points, position }] of flakes.entries()) {
      const density = Math.min(1, camera.right / 3)
      points.geometry.setDrawRange(0, Math.floor(position.count * density))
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
  const profile = [[0, -.11], [.49, -.11], [.476, -.076], [.45, -.045], [.41, -.016], [.36, 0], [0, 0]] as const
  const snow = new T.Mesh(new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), 48), new T.MeshLambertMaterial({ color: 0xdde9ff }))
  const shade = new T.Mesh(new T.PlaneGeometry(.95, .95), new T.MeshBasicMaterial({ color: 0x354c82, map, transparent: true, opacity: .76, depthWrite: false }))
  shade.rotation.x = -Math.PI / 2
  shade.position.y = .002
  const pool = shade.clone()
  pool.position.y = -.093
  pool.scale.set(1.65, 1.48, 1)
  snow.add(shade, pool)
  return snow
}

function bake(state: State2) {
  const built = model(state, 'village')
  const box = new T.Box3().setFromObject(built.group)
  const centre = box.getCenter(new T.Vector3())
  const floor = Math.min(0, box.min.y)
  // A tower can be much narrower than its bounding box's diagonal.
  // Measure the radius about the pivot once, before the first turn.
  let radius = .01
  const point = new T.Vector3()
  built.group.traverse(mesh => {
    if (!(mesh instanceof T.Mesh)) return
    if (mesh instanceof T.InstancedMesh) {
      radius = Math.max(radius, Math.hypot(box.max.x - centre.x, box.max.z - centre.z))
      return
    }
    const vertices = mesh.geometry.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld)
      radius = Math.max(radius, Math.hypot(point.x - centre.x, point.z - centre.z))
    }
  })
  built.group.position.sub(new T.Vector3(centre.x, floor, centre.z))
  const pivot = new T.Group()
  pivot.add(built.group)
  pivot.rotation.y = frontAngle
  return { built, pivot, front: frontAngle, width: 2 * radius, height: Math.max(.01, box.max.y - floor) }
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
  const key = new T.DirectionalLight(0xffdfbe, 1.78)
  key.position.set(-4, 6, 4)
  const rim = new T.DirectionalLight(0xc1dcff, 1.8)
  rim.position.set(3, 4, -5)
  const map = spot()
  const far = skyline(map)
  const hilltop = hill(map)
  const drift = new T.PlaneGeometry(12, 6)
  const horizon = new T.Color(0xc2d8fa)
  const dusk = new T.Color(0x436597)
  drift.setAttribute('color', new T.Float32BufferAttribute([...horizon, ...horizon, ...dusk, ...dusk], 3))
  const ground = new T.Mesh(drift, new T.MeshBasicMaterial({ vertexColors: true }))
  ground.rotation.x = -Math.PI / 2
  ground.position.set(0, -.095, 2.1)
  scene.add(key, rim, new T.HemisphereLight(0xfffaff, 0x8698c5, 1.5), ground, far)
  const fall = snowfall(scene, map)
  const plots = new Map<number, Plot>()
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let then = 0
  let swing = 0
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
    swing += dt * .42
    // Only build one mesh per frame. Visible plots come before the neighbours.
    let next: Plot | undefined
    for (const plot of plots.values()) {
      if (plot.state && (!next || plot.snow.visible)) next = plot
    }
    if (next?.state) {
      const state = next.state
      next.state = undefined
      try {
        next.house = bake(state)
        next.snow.add(next.house.pivot)
      } catch {
        // Leave this hill empty and keep drawing the street.
      }
      wake()
    }
    for (const { snow, house } of plots.values()) {
      if (!snow.visible || !house) continue
      // Swing around the side that its baker saw. A full turn would show the street its back.
      house.pivot.rotation.y = house.front + .55 * Math.sin(swing)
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
      if (near[0]) far.position.x = ((near[0].x / pitch - near[0].index) * .3) % 4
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
      if (house) {
        house.front += angle
        house.pivot.rotation.y += angle
      }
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
      renderer.forceContextLoss()
    },
  }
}
