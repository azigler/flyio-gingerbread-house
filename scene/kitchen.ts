import * as THREE from 'three'
import type { Answer, Piece, Refusal, Side, State } from '../rules/types.ts'
import type { Scene } from './types.ts'
import { createCocoa } from './cocoa.ts'
import { createContact } from './contact.ts'
import { createDetail } from './detail.ts'
import { createParts } from './parts.ts'
import type { PartMesh } from './parts.ts'
import { getPart } from '../rules/parts.ts'
import { finishPastry } from './materials.ts'
import { createPowder } from './powder.ts'
import { CLOTH_SINK, CLOTH_Y, createStage } from './stage.ts'
import { createSnow } from './snow.ts'

const sides: Side[] = ['front', 'right', 'back', 'left']
const frontAngle = -.31
const slotSeconds = .35
const ghostSeconds = .15
const empty: State = { v: 1, wishes: [], pieces: [], sees: 'front' }
const structural = new Set(['wall', 'plain wall', 'gable wall', 'roof slope', 'ginger shingles', 'almond slices', 'chocolate squares', 'wheat thatch', 'candy button tiles'])
const clamp = (x: number) => THREE.MathUtils.clamp(x, 0, 1)
const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t) }
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const pantryTints = new Map([
  ['red icing', '#ee5761'], ['pink icing', '#ff91ae'], ['green icing', '#96c78c'],
  ['chocolate', '#935e49'], ['white chocolate', '#ffe4bd'], ['royal icing', '#ffffff'],
])
function materialTint(name?: string) {
  const label = name?.trim().toLowerCase() ?? ''
  return pantryTints.get(label) ?? (/^#[0-9a-f]{6}$/.test(label) ? label : '#ffffff')
}

type Flight = {
  kind: 'drop' | 'slide'
  piece: Piece
  model: THREE.Group
  ghost?: THREE.Group
  from: THREE.Vector3
  fromSize: THREE.Vector3
  fromTurn: THREE.Quaternion
  at: number
  impact: number
  end: number
  puffed: boolean
}

type Sample = { at: number; ms: number; js: number; submit: number }
interface Readout {
  readonly partsDrawn: number
  readonly partsInAir: number
  readonly partsQueued: number
  readonly frameTime5s: { meanMs: number; p95Ms: number; jsMeanMs: number; submitMeanMs: number; samples: number }
  readonly calls: number
  readonly triangles: number
  readonly textureBytes: number
  readonly pixelRatio: number
}
declare global {
  interface Window { scene?: Scene & Readout }
}

export function createKitchen(canvas: HTMLCanvasElement, manual = false) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  const stage = createStage()
  const parts = finishPastry(createParts())
  const detail = createDetail()
  const cocoa = createCocoa(CLOTH_Y, CLOTH_SINK)
  const snow = createSnow(stage.board)
  const contact = createContact(stage.board, snow.geometry)
  const powder = createPowder()
  const ghostMaterial = new THREE.MeshBasicMaterial({
    color: '#f8cea1', transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
  })
  const ghostTint = ghostMaterial.clone()
  const ghostShard = new THREE.IcosahedronGeometry(.64, 0)
  const nudge = new THREE.Mesh(ghostShard, ghostTint)
  nudge.visible = false
  stage.board.add(powder.points, nudge)
  stage.world.add(cocoa.group)
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.info.autoReset = false
  renderer.setClearColor(0, 0)

  const desired = new Map<string, Piece>()
  const landed = new Map<string, Piece>()
  const airborne = new Map<string, Flight>()
  const queue: { at: number; run: (when: number) => void }[] = []
  const turns: { id: string; drop: number; side: Side; at: number }[] = []
  const batches = new Map<readonly PartMesh[], THREE.InstancedMesh[]>()
  const samples: Sample[] = []
  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const ratios: number[] = []
  const tint = new THREE.Color()
  const textureBytes = stage.textureBytes + parts.textureBytes + cocoa.textureBytes + contact.textureBytes + snow.textureBytes
  let nextSlot = 0
  let clock = 0
  let stamp = 0
  let frame = 0
  let disposed = false
  let contextLost = false
  let contactDirty = true
  let compactHouse = false
  let calls = 0
  let triangles = 0
  let maxRatio = Math.min(window.devicePixelRatio || 1, 1.65)
  let ratio = maxRatio
  let goodWindows = 0
  let holdWindows = 0
  let probe: { ratio: number; ms: number; steps: number } | undefined
  let drag: { id: number; x: number; angle: number; moved: boolean } | undefined
  let onSide: ((side: Side) => void) | undefined
  let shown: Side = 'front'
  let rotation = { from: frontAngle, to: frontAngle, at: 0, duration: .48 }
  let bump: { where: THREE.Vector3; at: number; puffed: boolean } | undefined

  function orient(at: number) {
    return THREE.MathUtils.lerp(rotation.from, rotation.to, ease((at - rotation.at) / rotation.duration))
  }

  function turn(to: Side, at: number) {
    if (drag || shown === to) return
    const from = orient(at)
    const delta = angleDelta(from, frontAngle - sides.indexOf(to) * Math.PI / 2)
    const duration = Math.max(.76, Math.abs(delta) / 1.52)
    rotation = { from, to: from + delta, at, duration }
    shown = to
  }

  function definitionFor(piece: Piece) {
    const parent = landed.get(piece.on) ?? desired.get(piece.on)
    const roofing = getPart(piece.part)?.kind === 'roof'
    const definition = parts.prototype(piece.part, !(roofing && parent && getPart(parent.part)?.kind === 'roof'))
    return compactHouse && getPart(piece.part)?.family !== 'structure' ? detail.select(definition) : definition
  }

  function refreshBatches() {
    for (const meshes of batches.values()) for (const mesh of meshes) mesh.count = 0
    for (const piece of landed.values()) {
      const definition = definitionFor(piece)
      const castsShadow = !compactHouse || getPart(piece.part)?.family === 'structure'
      let batch = batches.get(definition)
      if (!batch) {
        batch = definition.map(({ geometry, material }) => {
          const mesh = new THREE.InstancedMesh(geometry, material, 256)
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          mesh.count = 0
          mesh.receiveShadow = true
          mesh.frustumCulled = false
          stage.board.add(mesh)
          return mesh
        })
        batches.set(definition, batch)
      }
      matrix.compose(position.fromArray(piece.pos), quat.fromArray(piece.quat), scale.fromArray(piece.size))
      tint.set(materialTint(piece.material))
      for (const mesh of batch) {
        mesh.castShadow = castsShadow || (mesh.count > 0 && mesh.castShadow)
        mesh.setColorAt(mesh.count, tint)
        mesh.setMatrixAt(mesh.count++, matrix)
      }
    }
    for (const meshes of batches.values()) {
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0
        if (mesh.count) {
          mesh.instanceMatrix.needsUpdate = true
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        }
      }
    }
  }

  function modelFor(piece: Piece, ghost = false) {
    const group = new THREE.Group()
    for (const { geometry, material } of definitionFor(piece)) {
      const surface = ghost ? ghostMaterial.clone() : material.clone()
      if (!ghost && surface instanceof THREE.MeshStandardMaterial) surface.color.multiply(tint.set(materialTint(piece.material)))
      surface.transparent = true
      surface.depthWrite = !ghost
      const mesh = new THREE.Mesh(geometry, surface)
      mesh.castShadow = !ghost
      mesh.receiveShadow = !ghost
      group.add(mesh)
    }
    group.position.fromArray(piece.pos)
    group.quaternion.fromArray(piece.quat)
    group.scale.fromArray(piece.size)
    stage.board.add(group)
    return group
  }

  function opacity(group: THREE.Group, alpha: number) {
    group.visible = alpha > .002
    for (const mesh of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      mesh.material.opacity = alpha
      mesh.castShadow = group.visible && mesh.receiveShadow && alpha > .75
    }
  }

  function releaseModel(group?: THREE.Group) {
    if (!group) return
    group.removeFromParent()
    for (const mesh of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) mesh.material.dispose()
  }

  function finish(id: string) {
    const flight = airborne.get(id)
    if (!flight) return
    releaseModel(flight.model)
    releaseModel(flight.ghost)
    airborne.delete(id)
  }

  function start(piece: Piece, at: number, kind: Flight['kind']) {
    const previous = airborne.get(piece.id)?.model
    const older = landed.get(piece.id)
    const from = previous?.position.clone() ?? new THREE.Vector3().fromArray(older?.pos ?? piece.pos)
    const fromSize = previous?.scale.clone() ?? new THREE.Vector3().fromArray(older?.size ?? piece.size)
    const fromTurn = previous?.quaternion.clone() ?? new THREE.Quaternion().fromArray(older?.quat ?? piece.quat)
    finish(piece.id)
    if (landed.delete(piece.id)) contactDirty = true
    const heavy = structural.has(piece.part)
    const impact = at + (heavy ? .95 : .70)
    const end = at + (kind === 'slide' ? .32 : heavy ? 1.20 : .90)
    const model = modelFor(piece)
    const ghost = kind === 'drop' ? modelFor(piece, true) : undefined
    airborne.set(piece.id, { kind, piece, model, ghost, from, fromSize, fromTurn, at, impact, end, puffed: false })
    if (kind === 'drop') {
      turns.push({ id: piece.id, drop: at, side: piece.side, at: at + .08 })
    }
  }

  function updateTurns(time: number) {
    while (turns[0] && turns[0].at <= time + 1e-6) {
      const next = turns.shift()!
      if (airborne.get(next.id)?.at === next.drop) turn(next.side, next.at)
    }
  }

  function updateFlights(time: number) {
    for (const [id, flight] of airborne) {
      const { piece, model, ghost, at, impact, end } = flight
      if (flight.kind === 'drop' && time >= impact && !flight.puffed) {
        flight.puffed = true
        powder.puff(impact, position.fromArray(piece.pos), Math.min(7, 1.4 + piece.size[0] * .17))
      }
      if (time >= end) {
        finish(id)
        landed.set(id, piece)
        contactDirty = true
        continue
      }
      if (flight.kind === 'slide') {
        const p = ease((time - at) / (end - at))
        model.position.lerpVectors(flight.from, position.fromArray(piece.pos), p)
        model.quaternion.copy(flight.fromTurn).slerp(quat.fromArray(piece.quat), p)
        model.scale.lerpVectors(flight.fromSize, scale.fromArray(piece.size), p)
        opacity(model, 1)
        continue
      }
      const falling = clamp((time - at - ghostSeconds) / (impact - at - ghostSeconds))
      const settle = clamp((time - impact) / (end - impact))
      const arc = 1 - falling
      model.position.set(
        piece.pos[0] + 4.4 * arc ** 2,
        piece.pos[1] + (8.2 + Math.min(8, piece.size[1] * .34)) * (1 - falling ** 2) + .38 * Math.sin(Math.PI * settle) * (1 - settle),
        piece.pos[2] - 3.5 * Math.sin(arc * Math.PI / 2),
      )
      model.quaternion.fromArray(piece.quat)
      model.rotateZ(-.12 * arc)
      opacity(model, ease((time - at - ghostSeconds) / .16))
      if (ghost) opacity(ghost, .34 * ease((time - at) / .09) * (1 - ease((time - at - ghostSeconds) / .17)))
    }
  }

  function updateBump(time: number) {
    if (!bump) return
    const age = time - bump.at
    if (age >= .24 && !bump.puffed) {
      powder.puff(bump.at + .24, bump.where, 2)
      bump.puffed = true
    }
    const p = clamp(age / .30)
    nudge.position.copy(bump.where)
    nudge.position.y += Math.sin(Math.PI * p) * .9
    nudge.rotation.z = -.35 + p * .7
    ghostTint.opacity = .52 * Math.sin(Math.PI * p)
    nudge.visible = p > 0 && p < 1
    if (p === 1) bump = undefined
  }

  function refuse(answer: Refusal) {
    const at = Math.max(nextSlot, clock)
    const blocker = answer.by ? desired.get(answer.by) : undefined
    queue.push({ at, run(when) {
      const where = blocker ? new THREE.Vector3().fromArray(blocker.pos) : new THREE.Vector3(0, 0, 16)
      if (blocker) {
        where.y += Math.min(blocker.size[1] * .43, 8)
        where.z += 1.2
        turn(blocker.side, when)
      }
      bump = { where, at: when, puffed: false }
    } })
    nextSlot = at + slotSeconds
  }

  function play(answer: Answer) {
    if (answer.status === 'refused') {
      refuse(answer)
      return
    }
    const at = Math.max(nextSlot, clock)
    for (const id of answer.gone) desired.delete(id)
    for (const piece of [...answer.moved, ...answer.pieces]) desired.set(piece.id, piece)
    const showPart = answer.id && answer.op === 'show' ? desired.get(answer.id) : undefined
    queue.push({ at, run(when) {
      for (const id of answer.gone) {
        finish(id)
        if (landed.delete(id)) contactDirty = true
      }
      for (const piece of answer.moved) start(piece, when, 'slide')
      if (showPart) turn(showPart.side, when)
    } })
    answer.pieces.forEach((piece, i) => queue.push({
      at: at + i * slotSeconds,
      run(when) { start(piece, when, 'drop') },
    }))
    nextSlot = at + Math.max(1, answer.pieces.length) * slotSeconds
    for (const refusal of answer.refused ?? []) refuse(refusal)
  }

  function stop() {
    for (const id of airborne.keys()) finish(id)
    queue.length = 0
    nextSlot = clock
    turns.length = 0
    powder.clear()
    nudge.visible = false
    bump = undefined
    landed.clear()
    for (const [id, piece] of desired) landed.set(id, piece)
    contactDirty = true
    stage.key.shadow.needsUpdate = true
  }

  function load(state: State) {
    desired.clear()
    for (const piece of state.pieces) desired.set(piece.id, piece)
    stop()
    shown = state.sees
    const angle = frontAngle - sides.indexOf(shown) * Math.PI / 2
    rotation = { from: angle, to: angle, at: clock, duration: .48 }
    stage.board.rotation.y = angle
  }

  function show(where: Side | { id: string }) {
    const side = typeof where === 'string' ? where : desired.get(where.id)?.side
    if (side) turn(side, clock)
  }

  function resize() {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    const cap = Math.min(window.devicePixelRatio || 1, w < 680 || h < 500 ? 1.60 : 1.50)
    maxRatio = cap
    ratio = Math.min(ratio, cap)
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    const desk = stage.resize(w, h, canvas.height)
    const landscape = window.matchMedia('(orientation: landscape)').matches
    cocoa.arrange(desk, landscape)
    powder.resize(canvas.height)
  }

  function govern(ms: number) {
    ratios.push(ms)
    if (ratios.length < 48) return
    ratios.sort((a, b) => a - b)
    const typical = ratios[24]!
    const goal = canvas.clientWidth < 680 || canvas.clientHeight < 500 ? 1000 / 30 : 1000 / 60
    ratios.length = 0
    if (holdWindows > 0) {
      holdWindows--
      return
    }
    const lower = Math.max(.75, ratio * .88)
    if (typical > goal * 1.16 && lower < ratio - .01 && (!probe || probe.steps < 4)) {
      goodWindows = 0
      probe ??= { ratio, ms: typical, steps: 0 }
      probe.steps++
      ratio = lower
      resize()
      return
    }
    if (probe) {
      if (typical > probe.ms * .97) {
        ratio = probe.ratio
        holdWindows = 9
        resize()
      }
      probe = undefined
    }
    if (typical <= goal * 1.05) {
      if (++goodWindows >= 5 && ratio < maxRatio - .015) {
        goodWindows = 0
        ratio = Math.min(maxRatio, ratio * 1.09)
        holdWindows = 3
        resize()
      }
    } else goodWindows = 0
  }

  function paint(time: number, dt: number) {
    const started = performance.now()
    clock = time
    renderer.info.reset()
    let keyMoves = airborne.size > 0
    while (queue[0] && queue[0].at <= time + 1e-6) {
      const job = queue.shift()!
      updateTurns(job.at)
      updateFlights(job.at)
      updateBump(job.at)
      job.run(job.at)
      keyMoves = true
    }
    updateTurns(time)
    updateFlights(time)
    updateBump(time)
    powder.update(time)
    const angle = orient(time)
    if (Math.abs(stage.board.rotation.y - angle) > .00001) {
      stage.board.rotation.y = angle
      keyMoves = true
    }
    const compact = desired.size > 110
    if (compact !== compactHouse) {
      compactHouse = compact
      contactDirty = true
    }
    if (contactDirty) {
      refreshBatches()
      snow.refresh(landed.values())
    }
    if (keyMoves || contactDirty) stage.key.shadow.needsUpdate = true
    stage.update(time)
    cocoa.update(time)
    const submittedAt = performance.now()
    if (contactDirty) {
      contact.redraw(landed.values())
      contactDirty = false
    }
    renderer.render(stage.world, stage.camera)
    const submit = performance.now() - submittedAt
    const js = submittedAt - started
    calls = renderer.info.render.calls
    triangles = renderer.info.render.triangles
    if (dt > 0) {
      samples.push({ at: time, ms: dt * 1000, js, submit })
      while (samples[0] && samples[0].at < time - 5) samples.shift()
    }
    return { t: time, js, calls, triangles }
  }

  function animate(now: number) {
    if (disposed) return
    const dt = stamp ? (now - stamp) / 1000 : 0
    stamp = now
    if (!contextLost) {
      if (dt > 0 && dt < 1) govern(dt * 1000)
      paint(clock + dt, dt)
    }
    frame = requestAnimationFrame(animate)
  }

  function pointerDown(event: PointerEvent) {
    if (drag || event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, angle: orient(clock), moved: false }
    canvas.setPointerCapture(event.pointerId)
  }
  function pointerMove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    if (!drag.moved && Math.abs(dx) < 6) return
    drag.moved = true
    const angle = drag.angle + .014 * dx
    rotation = { from: angle, to: angle, at: clock, duration: .48 }
  }
  function pointerEnd(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return
    const { moved } = drag
    drag = undefined
    if (!moved) return
    const index = Math.round((frontAngle - orient(clock)) / (Math.PI / 2))
    const side = sides[(index % 4 + 4) % 4]!
    const from = orient(clock)
    const old = shown
    shown = side
    rotation = { from, to: from + angleDelta(from, frontAngle - sides.indexOf(side) * Math.PI / 2), at: clock, duration: .48 }
    if (old !== side) onSide?.(side)
  }

  function lose(event: Event) {
    event.preventDefault()
    contextLost = true
    canvas.dataset.sceneState = 'lost'
  }
  function restore() {
    contextLost = false
    contactDirty = true
    stage.key.shadow.needsUpdate = true
    canvas.dataset.sceneState = 'ready'
  }
  canvas.addEventListener('pointerdown', pointerDown)
  canvas.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('pointerup', pointerEnd)
  canvas.addEventListener('pointercancel', pointerEnd)
  canvas.addEventListener('webglcontextlost', lose)
  canvas.addEventListener('webglcontextrestored', restore)
  canvas.dataset.sceneState = 'warming'
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  const api: Scene & Readout = {
    play, stop, load, show, resize,
    onSide(tell) { onSide = tell },
    get partsDrawn() {
      return landed.size + [...airborne.values()].filter(({ model, ghost }) => model.visible || ghost?.visible).length
    },
    get partsInAir() { return [...airborne.values()].filter((flight) => flight.kind === 'drop').length },
    get partsQueued() { return queue.length },
    get calls() { return calls },
    get triangles() { return triangles },
    get textureBytes() { return textureBytes },
    get pixelRatio() { return ratio },
    get frameTime5s() {
      const n = samples.length
      const sorted = samples.map(({ ms }) => ms).sort((a, b) => a - b)
      return {
        samples: n,
        meanMs: samples.reduce((sum, item) => sum + item.ms, 0) / Math.max(1, n),
        p95Ms: sorted[Math.floor(.95 * n)] ?? 0,
        jsMeanMs: samples.reduce((sum, item) => sum + item.js, 0) / Math.max(1, n),
        submitMeanMs: samples.reduce((sum, item) => sum + item.submit, 0) / Math.max(1, n),
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', pointerDown)
      canvas.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('pointerup', pointerEnd)
      canvas.removeEventListener('pointercancel', pointerEnd)
      canvas.removeEventListener('webglcontextlost', lose)
      canvas.removeEventListener('webglcontextrestored', restore)
      if (window.scene === api) delete window.scene
      for (const id of airborne.keys()) finish(id)
      for (const meshes of batches.values()) for (const mesh of meshes) mesh.dispose()
      nudge.geometry.dispose()
      ghostTint.dispose()
      ghostMaterial.dispose()
      contact.dispose()
      snow.dispose()
      detail.dispose()
      parts.dispose()
      cocoa.dispose()
      powder.dispose()
      stage.dispose()
      renderer.dispose()
    },
  }
  window.scene = api
  load(empty)

  async function warm() {
    const compactParts = parts.keys.filter(name => getPart(name)?.family !== 'structure')
    await Promise.all(compactParts.map(name => detail.prepare(parts.prototype(name))))
    if (disposed) return
    const warmSet = new THREE.Group()
    const copies: THREE.Material[] = []
    for (const part of parts.keys) {
      for (const { geometry, material } of parts.prototype(part)) {
        const instanced = new THREE.InstancedMesh(geometry, material, 1)
        instanced.setMatrixAt(0, new THREE.Matrix4())
        instanced.setColorAt(0, tint.set('#ffffff'))
        instanced.frustumCulled = false
        instanced.receiveShadow = instanced.castShadow = true
        warmSet.add(instanced)
        const fading = material.clone()
        fading.transparent = true
        fading.opacity = .55
        const mesh = new THREE.Mesh(geometry, fading)
        mesh.frustumCulled = false
        mesh.castShadow = mesh.receiveShadow = true
        copies.push(fading)
        warmSet.add(mesh)
      }
    }
    const sugar = new THREE.Mesh(ghostShard, ghostMaterial)
    sugar.frustumCulled = false
    warmSet.add(sugar)
    stage.board.add(warmSet)
    if (renderer.extensions.has('KHR_parallel_shader_compile')) {
      await renderer.compileAsync(stage.world, stage.camera)
    } else {
      renderer.compile(stage.world, stage.camera)
    }
    if (disposed) {
      for (const material of copies) material.dispose()
      for (const object of warmSet.children) if (object instanceof THREE.InstancedMesh) object.dispose()
      return
    }
    powder.puff(0, position.set(0, 0, 0), 1.4)
    powder.update(.16)
    const tiny = new THREE.WebGLRenderTarget(16, 16)
    renderer.setRenderTarget(tiny)
    renderer.render(stage.world, stage.camera)
    renderer.setRenderTarget(null)
    tiny.dispose()
    powder.clear()
    warmSet.removeFromParent()
    for (const object of warmSet.children) if (object instanceof THREE.InstancedMesh) object.dispose()
    for (const material of copies) material.dispose()
    paint(0, 0)
    canvas.dataset.sceneState = 'ready'
    if (!manual) frame = requestAnimationFrame(animate)
  }

  return { scene: api, ready: warm(), paint, resetClock() { clock = nextSlot = 0; samples.length = 0 } }
}
