import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import { apply, count, empty, read } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import { cameraElevation, fitSculpture, outline } from './framing.ts'
import { model } from './model.ts'
import { createPowder } from './powder.ts'
import { createShow } from './show.ts'
import type { Landing } from './types.ts'

function build(raw: string) {
  let state = empty()
  for (const line of raw.split('\n')) {
    const result = read(line, state.board)
    if (result.ok) state = apply(state, result.op, false).state
  }
  return state
}

function measure(state: State2, detail: 'table' | 'village') {
  const house = model(state, detail)
  let calls = 0, triangles = 0
  house.group.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    calls++
    const g = object.geometry
    for (const name of ['position', 'normal', 'color']) assert(g.getAttribute(name).array.every(Number.isFinite))
    triangles += g.index.count / 3
  })
  assert.equal(triangles, house.triangles)
  assert(triangles > 0 && triangles <= (detail === 'table' ? 150000 : 26000))
  assert(calls > 0 && calls <= 2)
  house.dispose()
  return { triangles, calls }
}

test('all forty builds produce finite batches, including reflections, cutouts and holes', () => {
  const dir = new URL('../fixtures/builds/', import.meta.url)
  const files = readdirSync(dir).filter(f => f.endsWith('.txt'))
  assert.equal(files.length, 40)
  for (const file of files) {
    const state = build(readFileSync(new URL(file, dir), 'utf8'))
    const { triangles, calls } = measure(state, 'table')
    console.log(file, count(state.board), 'things', triangles, 'model triangles', calls, 'draw calls')
  }
})

test('800 iced twelve-sided towers budget their trim as well as their bodies', () => {
  const state = build(Array.from({ length: 4 }, (_, i) => JSON.stringify({
    id: 'level' + i, shape: 'cylinder', sides: 12, size: [8, 10, 8], piped: true,
    at: [0, i * 10, 0], many: { ring: 200, radius: 21 },
  })).join('\n'))
  assert.equal(count(state.board), 800)
  measure(state, 'table')
  measure(state, 'village')
})

test('a pond, tall tower and wide cloud stay in view at every yaw', () => {
  for (const [w, h, y] of [[10, .6, 0], [10, 65, 0], [76, 8, 51]] as const) {
    const state = build(JSON.stringify({ shape: 'ball', size: [w, h, w / 2], at: [0, y, 0] }))
    const house = model(state, 'table')
    const bounds = outline(house.group)
    assert(bounds.length)
    const { sine, cosine } = cameraElevation
    for (const aspect of [.53, 1, 2.25]) {
      const { home: { aim, distance } } = fitSculpture(bounds, aspect, Math.tan(35 * Math.PI / 360), { aim: 0, distance: 1 })
      const camera = new T.PerspectiveCamera(35, aspect, .5, distance + 250)
      camera.position.set(0, aim + distance * sine, distance * cosine)
      camera.lookAt(0, aim, 0)
      camera.updateMatrixWorld()
      for (let i = 0; i < 360; i++) for (const { radius, y } of bounds) {
        const a = i * Math.PI / 180
        const point = new T.Vector3(radius * Math.cos(a), y, radius * Math.sin(a)).project(camera)
        assert(Math.max(...point.toArray().map(Math.abs)) < 1)
      }
    }
    house.dispose()
  }
})

function rehearsal(calm = false) {
  const powder = createPowder()
  const group = new T.Group()
  const prints: number[] = []
  const show = createShow(group, powder, () => calm, () => {}, () => {}, undefined, pieces => prints.push(pieces.length))
  const hits: Landing[] = []
  show.onLand(hit => hits.push(hit))
  let state = empty()
  function play(order: object) {
    const result = read(JSON.stringify(order), state.board)
    assert(result.ok)
    const next = apply(state, result.op, true)
    assert(next.answer.ok)
    state = next.state
    show.play(result.op, state)
  }
  function dispose() {
    show.dispose()
    powder.dispose()
    assert.equal(group.children.length, 0)
  }
  return { play, show, hits, prints, dispose }
}

test('a burst of sixty ops plays in 25 to 45 seconds and settles after the final landing', async () => {
  const { show, hits, play, dispose } = rehearsal()
  for (let i = 0; i < 60; i++) play({ id: 'drop' + i, shape: 'gumdrop', at: [0, i, 0] })
  let settled = false
  const done = show.settled().then(() => settled = true)
  let frame = 0
  while (show.busy() && frame < 46 * 30) show.update(frame++ / 30)
  assert(frame / 30 >= 25 && frame / 30 <= 45)
  assert.equal(hits.length, 60)
  assert(!settled)
  await done
  assert(settled)
  console.log('60 drops in', frame / 30, 'seconds on the animation clock')
  dispose()
})

test('copies ripple together, edits restore the saved board and stop drains pending work', async () => {
  const { show, hits, prints, play, dispose } = rehearsal()
  play({ id: 'stars', shape: 'star', many: { ring: 32 } })
  show.update(0)
  assert.equal(show.inAir, 32)
  assert.equal(prints.at(-1), 0)
  show.update(.7)
  assert(prints.at(-1)! > 0 && prints.at(-1)! < 32)
  assert.equal(hits[0]?.copies, 32)
  assert.equal(hits[0]?.of, 'gold leaf')
  assert(show.busy())
  show.update(1.1)
  assert.equal(prints.at(-1), 32)
  assert(!show.busy())
  play({ op: 'change', id: 'stars', color: '#cceeff' })
  show.update(1.2)
  show.update(1.8)
  assert.equal(hits.length, 2)
  play({ op: 'remove', id: 'stars' })
  show.update(2)
  show.update(2.6)
  assert.equal(show.count, 0)
  play({ op: 'undo' })
  show.update(3)
  show.update(3.5)
  assert.equal(show.count, 32)
  play({ op: 'clear' })
  const done = show.settled()
  show.stop()
  await done
  assert.equal(show.count, 0)
  dispose()
})

test('reduced motion skips flights and lands the last state immediately', () => {
  const { show, play, dispose } = rehearsal(true)
  play({ shape: 'ball', id: 'one' })
  play({ shape: 'box', id: 'two' })
  show.update(0)
  assert.equal(show.count, 2)
  assert(!show.busy())
  dispose()
})
