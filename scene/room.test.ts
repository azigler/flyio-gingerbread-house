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

function pictures(fail = '') {
  const closed: string[] = []
  Object.assign(globalThis, {
    fetch: async (url: string) => {
      const name = url.split('/').pop()!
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

test('a room appears together at the studio coordinates and follows the top-left loop', async () => {
  pictures()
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

function stageWithPictures() {
  pictures()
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
  const bottom = outside.position.clone()
  bottom.y -= plan().layers[0]!.height / 2
  assert.ok(bottom.clone().project(camera).z < 1)
  for (const aspect of [360/640, 390/844, 1, 1440/900, 1920/1080, 3]) {
    for (const pose of [stage.layout(900*aspect, 900).empty, { aim: 33, distance: 155 }]) {
      stage.frame(pose, aspect, 900)
      assert.ok(bottom.clone().project(camera).z < 1)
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

test('the key stays put and opposite rims follow the room, with a still flame for reduced motion', async () => {
  const stage = stageWithPictures()
  await new Promise(resolve => setImmediate(resolve))
  const { world, key } = stage
  const fire = world.children.find(o => o instanceof T.PointLight)
  const window = world.children.find(o => o instanceof T.DirectionalLight && o !== key)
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
