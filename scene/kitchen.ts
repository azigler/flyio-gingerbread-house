import * as THREE from 'three'
import { getPart } from '../rules/parts.ts'
import type { Answer, Piece, Refusal, Side, State } from '../rules/types.ts'
import { createCocoa } from './cocoa.ts'
import { createContact } from './contact.ts'
import { isBoardSnow } from './drifts.ts'
import { type CameraPose, fitHouse, frontAngle, houseBounds } from './framing.ts'
import { initialGovernor, minRatio, nextLevel, slowMs, typicalFrame, type Governor } from './governor.ts'
import { createPiping, isTowerIcing } from './icing.ts'
import { finishPastry } from './materials.ts'
import { createPartBatches } from './parts/batches.ts'
import { createParts } from './parts.ts'
import { createPowder } from './powder.ts'
import { createSnow } from './snow.ts'
import { CLOTH_SINK, CLOTH_Y, createStage } from './stage.ts'
import type { Scene } from './types.ts'

const sides: Side[] = ['front', 'right', 'back', 'left']
const slotSeconds = .35
// The parts of one row come down together in about this time, however many they are.
const rowSeconds = .9
// After this many parts the visitor sees the front again; a small change keeps the side that it is on.
const newHouseParts = 12
const ghostSeconds = .15
const cameraSeconds = 1.2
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
  readonly level: Governor['level']
  readonly view: { distance: number; angle: number }
}
declare global {
  interface Window { scene?: Scene & Readout }
}

const emberSeconds = 1 / 6

export function createKitchen(canvas: HTMLCanvasElement, manual = false, forceWeak = false) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  const stage = createStage(forceWeak)
  const parts = finishPastry(createParts())
  const piping = createPiping(stage.board, parts.royalIcing, name => parts.prototype(name, false)[0]?.geometry)
  const cocoa = createCocoa(CLOTH_Y, CLOTH_SINK)
  const snow = createSnow(stage.board, materialTint)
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
  const batches = createPartBatches(stage.board, definitionFor, materialTint)
  const slides = createPartBatches(stage.board, definitionFor, materialTint)
  const samples: Sample[] = []
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const ratios: number[] = []
  const tint = new THREE.Color()
  const textureBytes = parts.textureBytes + cocoa.textureBytes + contact.textureBytes + snow.textureBytes
  let nextSlot = 0
  let clock = 0
  let stamp = 0
  let frame: number | undefined
  let warmed = false
  let disposed = false
  let contextLost = false
  let contactDirty = true
  let frameBoundsDirty = true
  let snapCamera = true
  let aspect = 1
  let emptyPose = stage.layout(1, 1).empty
  let home = { from: emptyPose, to: emptyPose, at: 0 }
  let landedFit: ReturnType<typeof fitHouse> | undefined
  let framed: CameraPose | undefined
  let focus: { from: number; at: number } | undefined
  let wasSliding = false
  let wasDense: boolean | undefined
  let calls = 0
  let triangles = 0
  let maxRatio = Math.min(window.devicePixelRatio || 1, 1.65)
  let governor: Governor = forceWeak ? { ...initialGovernor, level: 'weak' } : initialGovernor
  let extra = forceWeak ? 0 : 1
  let ratio = forceWeak ? minRatio : maxRatio
  let ember: number | undefined
  let resting = 0
  let ratioWindowMs = 0
  let goodWindows = 0
  let holdWindows = 0
  let probe: { ratio: number; ms: number; steps: number } | undefined
  let drag: { id: number; x: number; angle: number; moved: boolean } | undefined
  let onSide: ((side: Side) => void) | undefined
  let shown: Side = 'front'
  let dropsSinceRest = 0
  let quietSince = 0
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

  function definitionFor(piece: Piece, preview = false) {
    const kind = getPart(piece.part)?.kind
    const parent = landed.get(piece.on) ?? desired.get(piece.on)
    if (piece.part === 'red icing' && piece.face === 'top') return parts.redOnTop
    const onRoof = parent && getPart(parent.part)?.kind === 'roof'
    if (kind === 'drip' && onRoof && piece.face === 'top') return parts.dripOnRoof
    const pipe = kind === 'cone' || (preview && kind === 'roof' && !onRoof)
    return parts.prototype(piece.part, pipe)
  }

  function modelFor(piece: Piece, ghost = false) {
    const group = new THREE.Group()
    for (const { geometry, material } of definitionFor(piece, true)) {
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
    if (flight.kind === 'slide' && isBoardSnow(flight.piece)) contactDirty = true
    frameBoundsDirty = true
  }

  function start(piece: Piece, at: number, kind: Flight['kind']) {
    const previous = airborne.get(piece.id)?.model
    const older = landed.get(piece.id)
    const from = previous?.position.clone() ?? new THREE.Vector3().fromArray(older?.pos ?? piece.pos)
    const fromSize = previous?.scale.clone() ?? new THREE.Vector3().fromArray(older?.size ?? piece.size)
    const fromTurn = previous?.quaternion.clone() ?? new THREE.Quaternion().fromArray(older?.quat ?? piece.quat)
    finish(piece.id)
    if (landed.delete(piece.id)) contactDirty = true
    frameBoundsDirty = true
    const heavy = structural.has(piece.part)
    const impact = at + (heavy ? .95 : .70)
    const end = at + (kind === 'slide' ? .32 : heavy ? 1.20 : .90)
    const model = kind === 'slide' ? new THREE.Group() : modelFor(piece)
    const ghost = kind === 'drop' ? modelFor(piece, true) : undefined
    airborne.set(piece.id, { kind, piece, model, ghost, from, fromSize, fromTurn, at, impact, end, puffed: false })
    if (kind === 'drop') {
      turns.push({ id: piece.id, drop: at, side: piece.side, at: at + .08 })
      dropsSinceRest++
    }
  }

  function updateTurns(time: number) {
    while (turns[0] && turns[0].at <= time + 1e-6) {
      const next = turns.shift()!
      if (airborne.get(next.id)?.at === next.drop) turn(next.side, next.at)
    }
    if (drag || queue.length || turns.length || airborne.size) quietSince = time
    // Santa may stop for breath between two parts, so this waits a moment.
    if (time - quietSince < 1.2) return
    if (dropsSinceRest >= newHouseParts) turn('front', time)
    dropsSinceRest = 0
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
        contactDirty = frameBoundsDirty = true
        continue
      }
      if (flight.kind === 'slide') {
        const p = ease((time - at) / (end - at))
        model.position.lerpVectors(flight.from, position.fromArray(piece.pos), p)
        model.quaternion.copy(flight.fromTurn).slerp(quat.fromArray(piece.quat), p)
        model.scale.lerpVectors(flight.fromSize, scale.fromArray(piece.size), p)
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
    scheduleFrame()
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
        if (landed.delete(id)) contactDirty = frameBoundsDirty = true
      }
      for (const piece of answer.moved) start(piece, when, 'slide')
      if (showPart) {
        focusPart(showPart, when)
        dropsSinceRest = -Infinity
      }
    } })
    const step = Math.min(slotSeconds, rowSeconds / Math.max(1, answer.pieces.length))
    answer.pieces.forEach((piece, i) => queue.push({
      at: at + i * step,
      run(when) { start(piece, when, 'drop') },
    }))
    nextSlot = at + Math.max(slotSeconds, answer.pieces.length * step)
    for (const refusal of answer.refused ?? []) refuse(refusal)
  }

  function stop() {
    scheduleFrame()
    for (const id of airborne.keys()) finish(id)
    queue.length = 0
    nextSlot = clock
    turns.length = 0
    dropsSinceRest = 0
    powder.clear()
    nudge.visible = false
    bump = undefined
    landed.clear()
    for (const [id, piece] of desired) landed.set(id, piece)
    contactDirty = frameBoundsDirty = true
    stage.key.shadow.needsUpdate = true
  }

  function load(state: State) {
    desired.clear()
    for (const piece of state.pieces) desired.set(piece.id, piece)
    stop()
    snapCamera = true
    focus = undefined
    shown = state.sees
    const angle = frontAngle - sides.indexOf(shown) * Math.PI / 2
    rotation = { from: angle, to: angle, at: clock, duration: .48 }
    stage.board.rotation.y = angle
  }

  function show(where: Side | { id: string }) {
    scheduleFrame()
    if (typeof where === 'string') {
      turn(where, clock)
      return
    }
    const piece = desired.get(where.id)
    if (piece) focusPart(piece, clock)
  }

  function focusPart(piece: Piece, at: number) {
    turn(piece.side, at)
    focus = { from: zoomAt(at), at }
  }

  function zoomAt(time: number) {
    if (!focus) return 0
    const age = time - focus.at
    return THREE.MathUtils.lerp(focus.from, 1, ease(age / cameraSeconds)) *
      (1 - ease((age - 1.75) / cameraSeconds))
  }

  function homeAt(time: number): CameraPose {
    const progress = ease((time - home.at) / cameraSeconds)
    return {
      aim: THREE.MathUtils.lerp(home.from.aim, home.to.aim, progress),
      distance: THREE.MathUtils.lerp(home.from.distance, home.to.distance, progress),
    }
  }

  function frameCamera(time: number) {
    const tangent = stage.halfFovTangent
    if (frameBoundsDirty) {
      frameBoundsDirty = false
      landedFit = fitHouse(houseBounds(landed.values(), definitionFor), aspect, tangent, emptyPose)
      // Start moving for a drop's destination while the piece is still in the air.
      const pending = [...airborne.values()].map(({ piece }) => piece)
      const target = pending.length
        ? fitHouse(houseBounds([...landed.values(), ...pending], definitionFor), aspect, tangent, emptyPose).home
        : landedFit.home
      const change = Math.max(Math.abs(target.distance / home.to.distance - 1),
        Math.abs(target.aim - home.to.aim) / (2 * tangent * home.to.distance))
      if (snapCamera) home = { from: target, to: target, at: time }
      else if (change > .08) home = { from: homeAt(time), to: target, at: time }
      snapCamera = false
    }
    const pose = homeAt(time)
    pose.distance *= 1 - .09 * zoomAt(time)
    if (focus && time - focus.at >= 1.75 + cameraSeconds) focus = undefined
    // A rapid series of drops can outrun the ease. Keep the settled geometry
    // inside the frame even before the camera reaches its new resting pose.
    pose.distance = Math.max(pose.distance, landedFit?.safeDistance(pose.aim) ?? 0)
    if (framed && Math.abs(pose.aim - framed.aim) < 1e-5 && Math.abs(pose.distance - framed.distance) < 1e-5) return
    framed = pose
    stage.frame(pose, aspect, canvas.height, emptyPose.distance)
    cocoa.frame(stage.camera)
  }

  function resize() {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    const cap = Math.min(window.devicePixelRatio || 1, w < 680 || h < 500 ? 1.60 : 1.50)
    maxRatio = cap
    ratio = Math.min(ratio, cap)
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    const layout = stage.layout(w, h)
    if (aspect !== w / h || emptyPose.distance !== layout.empty.distance || emptyPose.aim !== layout.empty.aim) {
      aspect = w / h
      emptyPose = layout.empty
      frameBoundsDirty = snapCamera = true
    }
    framed = undefined
    const landscape = window.matchMedia('(orientation: landscape)').matches
    cocoa.arrange(layout.desk, landscape)
    powder.resize(canvas.height)
    scheduleFrame()
  }

  function govern(ms: number) {
    if (forceWeak) return
    ratios.push(ms)
    ratioWindowMs += ms
    if (ratios.length < 12 || ratioWindowMs < 750) return
    const typical = typicalFrame(ratios)
    ratioWindowMs = 0
    const goal = canvas.clientWidth < 680 || canvas.clientHeight < 500 ? 1000 / 30 : 1000 / 60
    ratios.length = 0
    const before = governor.level
    governor = nextLevel(governor, typical, ratio)
    if (governor.level !== before) {
      stage.setWeak(governor.level === 'weak')
      contactDirty = true
    }
    // A slow device can be CPU-bound. Don't let an inconclusive resolution
    // probe keep it bouncing back to full resolution before it reaches weak.
    const lower = Math.max(minRatio, ratio * .88)
    if (governor.level === 'weak' || typical > slowMs) {
      probe = undefined
      goodWindows = holdWindows = 0
      if (lower < ratio) {
        ratio = lower
        resize()
      }
      return
    }
    if (holdWindows > 0) {
      holdWindows--
      return
    }
    if (typical > goal * 1.16 && lower < ratio && (!probe || probe.steps < 4)) {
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
    if (disposed || contextLost || document.hidden) return { t: clock, js: 0, calls, triangles }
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
    const moving: Piece[] = []
    const movingDrifts: Piece[] = []
    for (const { kind, model, piece } of airborne.values()) {
      if (kind !== 'slide') continue
      const poses = isBoardSnow(piece) ? movingDrifts : moving
      poses.push({ ...piece, pos: model.position.toArray(), size: model.scale.toArray(), quat: model.quaternion.toArray() })
    }
    const sliding = moving.length > 0
    // A single rules answer can reseat most of a house. Budget both opaque
    // batches together while keeping sliding parts out of the contact bake.
    const visible = contactDirty || sliding !== wasSliding || sliding
      ? [...landed.values()].filter(piece => !isBoardSnow(piece) && !isTowerIcing(piece, landed))
      : []
    const dense = sliding ? batches.exceedsTriangleBudget([...visible, ...moving]) : undefined
    if (sliding !== wasSliding || dense !== wasDense) contactDirty = true
    if (contactDirty) {
      batches.update(visible, sliding || governor.level === 'weak', dense)
      piping.refresh(landed)
    }
    if (movingDrifts.length > 0) snow.refresh([...landed.values(), ...movingDrifts])
    else if (contactDirty) snow.refresh(landed.values())
    if (sliding || wasSliding) slides.update(moving, sliding, dense)
    wasSliding = sliding
    wasDense = dense
    if (keyMoves || contactDirty) stage.key.shadow.needsUpdate = true
    frameCamera(time)
    parts.update(time)
    // Fade out the extra flakes and steam before dropping their geometry.
    extra = clamp(extra + (governor.level === 'weak' ? -1 : 1) * Math.min(.2, dt * 2))
    stage.update(time, extra)
    cocoa.update(time, extra)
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

  function scheduleFrame() {
    if (frame === undefined && warmed && !manual && !disposed && !contextLost && !document.hidden) {
      frame = requestAnimationFrame(animate)
    }
  }

  function pauseFrames() {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    clearTimeout(ember)
    ember = undefined
    resting = 0
    stamp = 0
    ratios.length = 0
    ratioWindowMs = 0
    probe = undefined
    samples.length = 0
  }

  function animate(now: number) {
    frame = undefined
    if (disposed || contextLost || document.hidden) return
    const dt = stamp ? (now - stamp) / 1000 : resting
    if (stamp && dt > 0) govern(dt * 1000)
    stamp = now
    resting = 0
    paint(clock + dt, dt)
    const turning = rotation.from !== rotation.to && clock < rotation.at + rotation.duration
    const framing = home.from !== home.to && clock < home.at + cameraSeconds
    if (governor.level === 'normal' || extra > 0 || queue.length || turns.length || airborne.size
      || bump || powder.points.visible || focus || turning || framing || (dropsSinceRest && !drag)) {
      scheduleFrame()
    } else {
      // Rest between single frames, so that the fire goes on burning: a still
      // flame looks like a page that hangs. The next event resumes at this
      // clock, without counting idle time as a slow frame or skipping a landing.
      stamp = 0
      ember ??= window.setTimeout(() => {
        ember = undefined
        if (frame === undefined) resting = emberSeconds
        scheduleFrame()
      }, emberSeconds * 1000)
    }
  }

  function visibilityChanged() {
    if (document.hidden) pauseFrames()
    else scheduleFrame()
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
    scheduleFrame()
  }
  function pointerEnd(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return
    const { moved } = drag
    drag = undefined
    scheduleFrame()
    if (!moved) return
    dropsSinceRest = -Infinity
    const index = Math.round((frontAngle - orient(clock)) / (Math.PI / 2))
    const side = sides[(index % 4 + 4) % 4]!
    const from = orient(clock)
    const old = shown
    shown = side
    rotation = { from, to: from + angleDelta(from, frontAngle - sides.indexOf(side) * Math.PI / 2), at: clock, duration: .48 }
    if (old !== side) onSide?.(side)
  }

  function releaseGpuResources() {
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    stage.world.traverse(object => {
      if (object instanceof THREE.InstancedMesh) object.dispose()
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return
      geometries.add(object.geometry)
      for (const material of [object.material].flat()) materials.add(material)
    })
    // Include the warmed pantry and the shared fallback for unknown saved parts.
    for (const { geometry, material } of [...parts.dripOnRoof, ...parts.redOnTop]) {
      geometries.add(geometry)
      materials.add(material)
    }
    for (const part of [...parts.keys, '']) {
      for (const { geometry, material } of [...parts.prototype(part), ...parts.prototype(part, false)]) {
        geometries.add(geometry)
        materials.add(material)
      }
    }
    const textures = new Set<THREE.Texture>()
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value)
      }
      if (material instanceof THREE.ShaderMaterial) {
        for (const { value } of Object.values(material.uniforms)) {
          if (value instanceof THREE.Texture) textures.add(value)
        }
      }
      material.dispose()
    }
    for (const geometry of geometries) geometry.dispose()
    for (const texture of textures) texture.dispose()
    stage.key.shadow.dispose()
  }

  function lose(event: Event) {
    event.preventDefault()
    contextLost = true
    pauseFrames()
    canvas.dataset.sceneState = 'lost'
    // Release the renderer's old bindings while WebGL is still lost.
    // The CPU-side geometry and textures can be uploaded again on restoration.
    releaseGpuResources()
  }
  function restore() {
    contextLost = false
    contactDirty = true
    stage.key.shadow.needsUpdate = true
    canvas.dataset.sceneState = warmed ? 'ready' : 'warming'
    scheduleFrame()
  }
  document.addEventListener('visibilitychange', visibilityChanged)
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
    get textureBytes() { return textureBytes + stage.textureBytes },
    get pixelRatio() { return ratio },
    get level() { return governor.level },
    get view() {
      return { distance: framed?.distance ?? emptyPose.distance, angle: stage.board.rotation.y }
    },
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
      pauseFrames()
      document.removeEventListener('visibilitychange', visibilityChanged)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', pointerDown)
      canvas.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('pointerup', pointerEnd)
      canvas.removeEventListener('pointercancel', pointerEnd)
      canvas.removeEventListener('webglcontextlost', lose)
      canvas.removeEventListener('webglcontextrestored', restore)
      if (window.scene === api) delete window.scene
      for (const id of airborne.keys()) finish(id)
      batches.dispose()
      slides.dispose()
      piping.dispose()
      nudge.geometry.dispose()
      ghostTint.dispose()
      ghostMaterial.dispose()
      contact.dispose()
      snow.dispose()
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
    frameCamera(clock)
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
    if (!document.hidden && !contextLost) {
      powder.puff(0, position.set(0, 0, 0), 1.4)
      powder.update(.16)
      const tiny = new THREE.WebGLRenderTarget(16, 16)
      renderer.setRenderTarget(tiny)
      renderer.render(stage.world, stage.camera)
      renderer.setRenderTarget(null)
      tiny.dispose()
      powder.clear()
    }
    warmSet.removeFromParent()
    for (const object of warmSet.children) if (object instanceof THREE.InstancedMesh) object.dispose()
    for (const material of copies) material.dispose()
    warmed = true
    paint(0, 0)
    if (!contextLost) canvas.dataset.sceneState = 'ready'
    scheduleFrame()
  }

  return { scene: api, ready: warm(), paint, resetClock() { clock = nextSlot = 0; samples.length = 0 } }
}
