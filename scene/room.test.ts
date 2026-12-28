import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import { createRoom } from './room.ts'
import { createStage } from './stage.ts'

const file = (name: string) => readFileSync(new URL('../web/public/room/' + name, import.meta.url))
const plan = () => JSON.parse(file('layers.json').toString()) as typeof import('../web/public/room/layers.json')
const loop = () => JSON.parse(file('fire.json').toString()) as typeof import('../web/public/room/fire.json')

test('the public room has every pair and a complete flame loop', () => {
  const { layers, room, light } = plan()
  assert.deepEqual(room?.moves, ['outside', 'wall', 'flame', 'mantel'])
  for (const source of [light.fire, light.window, light.lamps]) {
    assert.equal(source.color.length, 3)
    assert.equal(source.place.length, 3)
    assert.ok(source.strength > 0)
  }
  const fire = loop()
  assert.deepEqual(layers.map(l => l.name), ['outside', 'wall', 'mantel', 'near'])
  for (const name of [...layers.flatMap(l => [l.off, l.on]), fire.sheet]) {
    assert.equal(file(name).toString('ascii', 8, 12), 'WEBP', name)
  }
  assert.equal(fire.frames, fire.brightness.length)
  assert.ok(fire.frames > 1 && fire.frames <= fire.columns * fire.rows)
})

function pictures(fail = '', manifest: object = plan()) {
  const closed: string[] = []
  Object.assign(globalThis, {
    fetch: async (url: string) => {
      const name = url.split('/').pop()!
      if (name === 'layers.json') return Response.json(manifest)
      return name.endsWith('.json') ? new Response(file(name)) : new Response(name)
    },
    async createImageBitmap(blob: Blob, options: ImageBitmapOptions) {
      const name = await blob.text()
      if (name === fail) throw Error(name)
      assert.equal(options.premultiplyAlpha, 'none')
      return { width: options.resizeWidth, height: options.resizeHeight, close: () => closed.push(name) }
    },
  })
  return closed
}

function mesh(group: T.Object3D, name: string) {
  const obj = group.getObjectByName(name)
  assert.ok(obj instanceof T.Mesh, name)
  return obj as T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
}

test('a legacy room appears together at the studio coordinates and follows the top-left loop', async () => {
  pictures('', { layers: plan().layers })
  const r = createRoom()
  const ready = r.load(false)
  assert.equal(r.room.children.length, 0)
  await ready
  const fire = loop()
  for (const p of [...plan().layers, { name: 'flame', ...fire.place }]) {
    const obj = mesh(r.room, p.name)
    assert.deepEqual(obj.position.toArray(), [p.x, p.y, p.z])
    assert.equal(obj.geometry.parameters.width, p.width)
    assert.equal(obj.geometry.parameters.height, p.height)
    assert.ok(obj.material.transparent && !obj.material.toneMapped && !obj.material.depthWrite)
  }
  const ordered = [...r.room.children].sort((a,b) => a.renderOrder - b.renderOrder)
  assert.deepEqual(ordered.map(o => o.name), ['dusk', 'outside', 'snow', 'wall', 'flame', 'mantel', 'near'])
  const wall = mesh(r.room, 'wall').material.uniforms
  const flame = mesh(r.room, 'flame').material.uniforms
  r.update(0, 1, false)
  assert.equal(wall.fade!.value, 0)
  r.update(.2, 1, false)
  assert.ok(wall.fade!.value > 0 && wall.fade!.value < 1)
  for (let i = 0; i <= fire.frames; i++) {
    const frame = i % fire.frames
    r.update((fire.frames + i + .5) / fire.fps, 1, false)
    assert.equal(wall.fade!.value, 1)
    assert.equal(wall.heat!.value, .75 + .25 * fire.brightness[frame]!)
    assert.deepEqual(flame.tile!.value.toArray(), [frame % fire.columns, fire.rows - 1 - Math.floor(frame / fire.columns)])
  }
  assert.equal(r.room.getObjectByName('snow')!.visible, true)
  for (const t of [7, 8]) {
    r.update(t, 1, true)
    assert.equal(r.room.getObjectByName('snow')!.visible, false)
    assert.equal(wall.heat!.value, .75 + .25 * fire.brightness[0]!)
    assert.deepEqual(flame.tile!.value.toArray(), [0, fire.rows - 1])
  }
  r.dispose()
})

test('a failed picture leaves just the first paint and releases decoded siblings', async () => {
  const closed = pictures(loop().sheet)
  const r = createRoom()
  await r.load(false)
  assert.equal(r.room.children.length, 0)
  assert.equal(r.textureBytes, 0)
  assert.equal(closed.length, plan().layers.length * 2)
  r.dispose()
})

test('weak swaps in half-sized pictures once and closes both sets', async () => {
  const closed = pictures()
  const r = createRoom()
  await r.load(false)
  const full = r.textureBytes
  assert.ok(full > 0)
  r.update(0, 1, false)
  r.update(2, 1, false)
  await r.load(true)
  r.update(3, 0, false)
  assert.equal(mesh(r.room, 'wall').material.uniforms.fade!.value, 1)
  assert.equal(r.textureBytes, full / 4)
  const count = plan().layers.length * 2 + 1
  assert.equal(closed.length, count)
  r.dispose()
  assert.equal(closed.length, count * 2)
  assert.equal(r.textureBytes, 0)
})

function stageWithPictures(manifest: object = plan()) {
  pictures('', manifest)
  const ctx = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createRadialGradient: () => ({ addColorStop() {} }), putImageData() {}, fillRect() {},
  }
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } })
  return createStage()
}

test('the cloth sits between mantel and near and a delayed outside fits behind all three poses', async () => {
  const stage = stageWithPictures()
  const { world, camera } = stage
  stage.frame({ aim: 1, distance: 42 }, 1, 640)
  await new Promise(resolve => setImmediate(resolve))
  stage.update(0, 1, false)
  const cloth = world.children.find(o => o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)!
  assert.ok(cloth instanceof T.Mesh && cloth.material.transparent)
  assert.ok(world.getObjectByName('mantel')!.renderOrder < cloth.renderOrder)
  assert.ok(cloth.renderOrder < world.getObjectByName('near')!.renderOrder)
  const outside = world.getObjectByName('outside')!
  const bottom = () => outside.position.clone().add(new T.Vector3(0, -plan().layers[0]!.height / 2, 0))
  assert.ok(bottom().project(camera).z < 1)
  for (const aspect of [360/640, 390/844, 1, 1440/900, 1920/1080, 3]) {
    for (const pose of [stage.layout(900*aspect, 900).empty, { aim: 33, distance: 155 }]) {
      stage.frame(pose, aspect, 900)
      assert.ok(bottom().project(camera).z < 1)
    }
  }
  stage.dispose()
})

test('the hidden tab cancels a decode and disposal wins over a late bitmap', async () => {
  for (const action of ['pause', 'dispose'] as const) {
    const closed = pictures()
    const { promise, resolve } = Promise.withResolvers<void>()
    const decode = globalThis.createImageBitmap
    Object.assign(globalThis, { async createImageBitmap(...args: Parameters<typeof decode>) {
      await promise
      return decode(...args)
    } })
    const r = createRoom()
    const loading = r.load(false)
    await new Promise(finish => setImmediate(finish))
    r[action]()
    resolve()
    await loading
    assert.equal(closed.length, plan().layers.length * 2 + 1)
    assert.equal(r.room.children.length, 0)
    r.dispose()
  }
})

test('legacy layers keep the original hearth, window and key', async () => {
  const stage = stageWithPictures({ layers: plan().layers })
  await new Promise(resolve => setImmediate(resolve))
  const { world, key } = stage
  const fire = world.children.find(o => o instanceof T.PointLight)
  const window = world.getObjectByName('window')
  assert.ok(fire instanceof T.PointLight && window instanceof T.DirectionalLight)
  stage.update(0, 1, false)
  stage.update(1, 1, false)
  assert.deepEqual(key.position.toArray(), [-43, 48, 26])
  assert.ok(key.castShadow && key.intensity === 2.55)
  assert.ok(fire.position.x < 0 && fire.position.z < 0 && fire.color.r > fire.color.b)
  assert.ok(window.position.x > 0 && window.position.z < 0 && window.color.r < window.color.b)
  const before = fire.position.clone()
  const k = () => mesh(world, 'wall').material.uniforms.heat!.value
  const power = fire.intensity / k()
  const samples = loop()
  for (let i = 0; i < samples.frames; ++i) {
    stage.update((samples.frames + i + .5) / samples.fps, 1, false)
    assert.ok(Math.abs(fire.intensity / power - k()) < 1e-6)
  }
  assert.ok(before.distanceTo(fire.position) > .01)
  stage.update(7, 1, true)
  const fixed = fire.position.clone(), intensity = fire.intensity
  stage.update(8, 1, true)
  assert.deepEqual(fire.position, fixed)
  assert.equal(fire.intensity, intensity)
  stage.dispose()
})

test('sky and flakes stay inside the wall even when a tall viewport sees above it', async () => {
  const stage = stageWithPictures()
  await new Promise(resolve => setImmediate(resolve))
  const { camera, world } = stage
  const wall = mesh(world, 'wall')
  const p = wall.geometry.parameters
  for (const [w,h] of [[360,1080],[1920,640],[390,844]] as const) {
    const empty = stage.layout(w,h).empty
    for (const pose of [empty, { aim: 1, distance: 42 }, { aim: 33, distance: 155 }]) {
      stage.frame(pose, w/h, h)
      const top = wall.position.clone().add(new T.Vector3(0,p.height/2,0)).project(camera)
      if (w === 360 && pose === empty) assert.ok(top.y < 1)
      for (const name of ['outside','snow']) {
        const plane = world.getObjectByName(name) as T.Mesh<T.PlaneGeometry,T.ShaderMaterial>
        const crop = plane.material.uniforms.crop?.value ?? new T.Vector4(0,0,1,1)
        const { width, height } = mesh(world, 'outside').geometry.parameters
        for (const u of [crop.x,crop.z]) for (const v of [crop.y,crop.w]) {
          const ray = plane.position.clone().add(new T.Vector3((u-.5)*width,(v-.5)*height,0)).sub(camera.position)
          const hit = ray.multiplyScalar((wall.position.z-camera.position.z)/ray.z).add(camera.position).sub(wall.position)
          assert.ok(Math.abs(hit.y) < p.height/2 && Math.abs(hit.x) < p.width/2, name+' at '+hit.toArray())
        }
      }
    }
  }
  stage.dispose()
})

test('the canvas moves the room smoothly, including a late load and a return to portrait', async () => {
  const { layers, room: { tall, wide, moves } } = plan()
  const stage = stageWithPictures()
  const pose = { aim: 1, distance: 42 }
  stage.frame(pose, 390/844, 844)
  await new Promise(resolve => setImmediate(resolve))
  stage.update(0, 1, false)
  const outside = layers[0]!, wall = layers[1]!
  const snow = { ...outside, name: 'snow', z: .8 * outside.z + .2 * wall.z }
  function check(t: number) {
    const shift = new T.Vector3(tall.dx, tall.dy, tall.dz).lerp(new T.Vector3(wide.dx, wide.dy, wide.dz), t)
    for (const p of [...layers, { name: 'flame', ...loop().place }, snow]) {
      const expected = new T.Vector3(p.x, p.y, p.z)
      if (moves.includes(p.name) || p === snow) expected.add(shift)
      const actual = stage.world.getObjectByName(p.name)!.position
      assert.ok(expected.distanceTo(actual) < 1e-6, p.name + ' at ' + actual.toArray() + ' expected ' + expected.toArray())
    }
  }
  check(0)
  const far = stage.camera.far
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    stage.frame(pose, tall.aspect + t * (wide.aspect - tall.aspect), 844)
    check(t * t * (3 - 2*t))
  }
  stage.frame(pose, 390/312, 312)
  check(1)
  assert.ok(stage.camera.far < far)
  stage.frame(pose, 360/640, 640)
  check(0)
  assert.equal(stage.camera.far, far)
  stage.dispose()
})

test('fire and lamps share one gain and follow the room and the flame, the window stays cool, the key never moves', async () => {
  const manifest = plan()
  const { room, light } = manifest
  light.lamps.color = [.3, .6, .1]
  light.fire.place = [-47, 5, -180]
  light.window.strength *= 2
  const stage = stageWithPictures(manifest)
  const { world, key } = stage
  const pose = { aim: 16, distance: 120 }
  await new Promise(resolve => setImmediate(resolve))
  stage.update(0, 1, false)
  const sources = ['fire', 'window', 'lamps'] as const
  function lamp(name: typeof sources[number]) {
    const obj = world.getObjectByName(name)
    assert.ok(obj instanceof T.DirectionalLight, name)
    return obj
  }
  const initial = world.children.find(o => o instanceof T.PointLight) as T.PointLight
  assert.equal(initial.intensity, 1450)
  for (const at of [room.tall, room.wide]) {
    stage.frame(pose, at.aspect, 800)
    stage.update(1, 1, false)
    assert.equal(initial.intensity, 0)
    const gain = lamp('lamps').intensity / light.lamps.strength
    assert.ok(gain > 0)
    const heat = mesh(world, 'wall').material.uniforms.heat!.value
    for (const name of sources) {
      const obj = lamp(name), source = light[name]
      const position = new T.Vector3().fromArray(source.place)
      if (name !== 'lamps') position.add(new T.Vector3(at.dx, at.dy, at.dz))
      if (name === 'window') {
        // Set by eye: it comes from the side of the painted window and stays cool.
        assert.ok(obj.position.x > 0 && obj.position.y > 0 && obj.position.z < 0)
        assert.ok(obj.color.b > obj.color.r)
        continue
      }
      assert.deepEqual(obj.position, position)
      if (name === 'fire') assert.deepEqual(obj.color.toArray(), source.color)
      assert.ok(Math.abs(obj.intensity - gain * source.strength * (name === 'fire' ? heat : 1)) < 1e-6)
    }
    assert.deepEqual(key.position.toArray(), [-43, 48, 26])
    assert.deepEqual(key.color, new T.Color('#ffd3aa'))
    assert.equal(key.intensity, 2.55)
    assert.ok(key.castShadow && key.shadow.radius === 2.6)
  }
  const fire = lamp('fire')
  const wide = fire.position.clone()
  // picture() frames its square view and restores the canvas without advancing time.
  stage.frame(pose, 1, 448)
  assert.notDeepEqual(fire.position, wide)
  stage.frame(pose, room.wide.aspect, 312)
  assert.deepEqual(fire.position, wide)
  const power = fire.intensity
  stage.update(2, 1, false)
  assert.notEqual(fire.intensity, power)
  stage.update(3, 1, true)
  const still = fire.intensity
  stage.update(4, 1, true)
  assert.equal(fire.intensity, still)
  stage.dispose()
})

test('white icing stays near white in the light of the room', async () => {
  const stage = stageWithPictures()
  await new Promise(resolve => setImmediate(resolve))
  stage.update(0, 1, false)
  stage.update(3, 1, false)
  const lamps = stage.world.getObjectByName('lamps') as T.DirectionalLight
  assert.ok(lamps.color.b / lamps.color.r > .55, 'lamps too orange ' + lamps.color.getHexString())
  stage.dispose()
})

test('light from the room keeps the soft key shadow legible on the board', async () => {
  const stage = stageWithPictures()
  await new Promise(resolve => setImmediate(resolve))
  stage.update(0, 1, false)
  // Diffuse light at the centre of a horizontal board, excluding the unchanged key and fill.
  // Main contributed .689 from the window and about .12 from the point light.
  for (const aspect of [390/844, 1, 390/312, 1920/1080]) {
    stage.frame({ aim: 16, distance: 120 }, aspect, 800)
    stage.update(3, 1, false)
    let incident = 0
    for (const source of stage.world.children) {
      if (!(source instanceof T.AmbientLight || source instanceof T.DirectionalLight && source.name)) continue
      const cosine = source instanceof T.AmbientLight ? 1 : Math.max(0, source.position.clone().normalize().y)
      const { r, g, b } = source.color
      incident += cosine * source.intensity * (.2126*r + .7152*g + .0722*b)
    }
    assert.ok(Math.abs(incident - .81) < .08, 'room light on the board ' + incident)
  }
  stage.dispose()
})

test('the painted wall reaches from the top of the canvas to the back of the cloth', async () => {
  const stage = stageWithPictures()
  await new Promise(resolve => setImmediate(resolve))
  const { camera, world } = stage
  const wall = mesh(world, 'wall')
  const cloth = world.children.find(o => o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)
  assert.ok(cloth instanceof T.Mesh)
  const seam = cloth.position.clone()
  seam.z -= cloth.geometry.parameters.height / 2
  for (const [w,h] of [[360,640], [390,844], [390,312], [640,720], [1280,800], [1920,1080]] as const) {
    const far = { aim: 33, distance: Math.max(185, 123*h/w) }
    for (const pose of [{ aim: 1, distance: 42 }, stage.layout(w,h).empty, { aim: 33, distance: 155 }, far]) {
      stage.frame(pose, w/h, h)
      const box = new T.Box3().setFromObject(wall)
      for (const y of [1, seam.clone().project(camera).y]) {
        const ray = new T.Vector3(0, y, 0).unproject(camera).sub(camera.position)
        const hit = camera.position.y + ray.y * (wall.position.z - camera.position.z) / ray.z
        assert.ok(hit > box.min.y && hit < box.max.y, w+'x'+h+' wall '+box.min.y+' to '+box.max.y+' misses '+hit)
      }
    }
  }
  stage.dispose()
})
