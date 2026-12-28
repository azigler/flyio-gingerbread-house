import * as THREE from 'three'
import type { Side } from '../rules/types.ts'
import { empty } from '../sculpt/index.ts'
import type { State2 } from '../sculpt/types.ts'
import { createCocoa } from './cocoa.ts'
import { createContact } from './contact.ts'
import { type CameraPose, fitSculpture, frontAngle } from './framing.ts'
import { initialGovernor, minRatio, nextLevel, slowMs, typicalFrame, type Governor } from './governor.ts'
import { materialTint } from './legacy.ts'
import { createPowder } from './powder.ts'
import { createShow } from './show.ts'
import { createSnow } from './snow.ts'
import { CLOTH_SINK, CLOTH_Y, createStage } from './stage.ts'
import type { Scene } from './types.ts'

const sides: Side[] = ['front', 'right', 'back', 'left']
const cameraSeconds = .72
const clamp = (x: number) => THREE.MathUtils.clamp(x, 0, 1)
const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t) }
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  const stage = createStage(forceWeak, renderer.capabilities.maxTextureSize)
  const cocoa = createCocoa(CLOTH_Y, CLOTH_SINK)
  const snow = createSnow(stage.board, materialTint)
  const contact = createContact(stage.board, snow.geometry)
  const powder = createPowder()
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const showtime = createShow(stage.board, powder, () => calm.matches, snow.refresh,
    id => show({ id }), () => THREE.MathUtils.clamp(
      canvas.height / (2 * stage.halfFovTangent * (framed?.distance ?? 102)), 6, 22), contact.redraw)
  stage.board.add(powder.points)
  stage.world.add(cocoa.group)
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.localClippingEnabled = true
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.info.autoReset = false
  renderer.setClearColor(0, 0)

  const samples: Sample[] = []
  const ratios: number[] = []
  let pendingView: Side | { id: string } | undefined
  let clock = 0
  let stamp = 0
  let frame: number | undefined
  let warmed = false
  let disposed = false
  let contextLost = false
  let bounds = showtime.bounds
  let snapCamera = true
  let aspect = 1
  let emptyPose = stage.layout(1, 1).empty
  let home = { from: emptyPose, to: emptyPose, at: 0 }
  let fit = fitSculpture(bounds, aspect, stage.halfFovTangent, emptyPose)
  let framed: CameraPose | undefined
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
  let rotation = { from: frontAngle, to: frontAngle, at: 0, duration: .48 }

  function orient(at: number) {
    if (calm.matches) return rotation.to
    return THREE.MathUtils.lerp(rotation.from, rotation.to, ease((at - rotation.at) / rotation.duration))
  }

  function finishView() {
    if (!pendingView || drag || showtime.busy()) return
    const where = pendingView
    pendingView = undefined
    let goal: number
    if (typeof where === 'string') {
      shown = where
      goal = frontAngle - sides.indexOf(where) * Math.PI / 2
    } else {
      const p = showtime.find(where.id)
      if (!p) return
      goal = -Math.atan2(p.x, p.z)
    }
    const from = orient(clock)
    const delta = angleDelta(from, goal)
    rotation = { from, to: from + delta, at: clock, duration: Math.max(.76, Math.abs(delta) / 1.52) }
  }

  function show(where: Side | { id: string }) {
    pendingView = where
    finishView()
    scheduleFrame()
  }

  function load(state: State2) {
    pendingView = undefined
    showtime.stop(state)
    snapCamera = true
    shown = state.sees
    const angle = frontAngle - sides.indexOf(shown) * Math.PI / 2
    rotation = { from: angle, to: angle, at: clock, duration: .48 }
    stage.board.rotation.y = angle
    scheduleFrame()
  }

  function homeAt(time: number): CameraPose {
    const progress = ease((time - home.at) / cameraSeconds)
    return {
      aim: THREE.MathUtils.lerp(home.from.aim, home.to.aim, progress),
      distance: THREE.MathUtils.lerp(home.from.distance, home.to.distance, progress),
    }
  }

  function frameCamera(time: number) {
    if (bounds !== showtime.bounds || snapCamera) {
      bounds = showtime.bounds
      fit = fitSculpture(bounds, aspect, stage.halfFovTangent, emptyPose)
      const target = fit.home
      if (snapCamera || calm.matches) home = { from: target, to: target, at: time }
      else if (Math.abs(target.distance - home.to.distance) > .5 || Math.abs(target.aim - home.to.aim) > .3) {
        home = { from: framed ?? homeAt(time), to: target, at: time }
      }
      snapCamera = false
    }
    const pose = homeAt(time)
    if (!showtime.inAir) pose.distance = Math.max(pose.distance, fit.safeDistance(pose.aim))
    if (framed && Math.abs(pose.aim - framed.aim) < 1e-5 && Math.abs(pose.distance - framed.distance) < 1e-5) return
    framed = pose
    stage.frame(pose, aspect, canvas.height)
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
      snapCamera = true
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
      stage.key.shadow.needsUpdate = true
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
    const moving = showtime.update(time)
    finishView()
    powder.update(time)
    const angle = orient(time)
    if (moving || Math.abs(stage.board.rotation.y - angle) > .00001) stage.key.shadow.needsUpdate = true
    stage.board.rotation.y = angle
    frameCamera(time)
    // Fade out the extra flakes and steam before dropping their geometry.
    extra = clamp(extra + (governor.level === 'weak' ? -1 : 1) * Math.min(.2, dt * 2))
    stage.update(time, extra, calm.matches)
    cocoa.update(time, extra)
    const submittedAt = performance.now()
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
    if (governor.level === 'normal' || extra > 0 || showtime.busy() || powder.points.visible || turning || framing) {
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
    stage.visibilityChanged()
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
    pendingView = undefined
    const index = Math.round((frontAngle - orient(clock)) / (Math.PI / 2))
    const side = sides[(index % 4 + 4) % 4]!
    const from = orient(clock)
    const old = shown
    shown = side
    rotation = { from, to: from + angleDelta(from, frontAngle - sides.indexOf(side) * Math.PI / 2), at: clock, duration: .48 }
    if (old !== side) onSide?.(side)
  }

  async function picture() {
    await showtime.settled()
    if (disposed || contextLost) throw new Error('The kitchen is still warming up.')
    const photo = document.createElement('canvas')
    photo.width = 896
    photo.height = 448
    const ctx = photo.getContext('2d')!
    const angle = stage.board.rotation.y
    const layout = stage.layout(448, 448)
    const pose = fitSculpture(showtime.bounds, 1, stage.halfFovTangent, layout.empty).home
    const visible = powder.points.visible
    try {
      powder.points.visible = false
      renderer.setPixelRatio(1)
      renderer.setSize(448, 448, false)
      stage.frame(pose, 1, 448)
      cocoa.frame(stage.camera)
      for (const [i, yaw] of [frontAngle, Math.PI * .78].entries()) {
        stage.board.rotation.y = yaw
        stage.key.shadow.needsUpdate = true
        renderer.render(stage.world, stage.camera)
        ctx.drawImage(canvas, 448 * i, 0)
      }
    } finally {
      powder.points.visible = visible
      stage.board.rotation.y = angle
      stage.key.shadow.needsUpdate = true
      resize()
      frameCamera(clock)
      renderer.render(stage.world, stage.camera)
    }
    let quality = .88
    let data: string
    do {
      data = photo.toDataURL('image/jpeg', quality).split(',')[1]!
      quality -= .12
    } while (data.length > 300000 && quality > 0)
    return data
  }

  function lose(event: Event) {
    event.preventDefault()
    contextLost = true
    pauseFrames()
    canvas.dataset.sceneState = 'lost'
  }

  function restore() {
    contextLost = false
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
    load, show, resize, picture,
    play(op, state) {
      showtime.play(op, state)
      scheduleFrame()
    },
    stop() {
      showtime.stop()
      scheduleFrame()
    },
    onSide(tell) { onSide = tell },
    onLand: showtime.onLand,
    settled: showtime.settled,
    get partsDrawn() { return showtime.count },
    get partsInAir() { return showtime.inAir },
    get partsQueued() { return showtime.queued },
    get calls() { return calls },
    get triangles() { return triangles },
    get textureBytes() { return showtime.textureBytes + stage.textureBytes + cocoa.textureBytes + contact.textureBytes + snow.textureBytes },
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
      showtime.dispose()
      contact.dispose()
      snow.dispose()
      cocoa.dispose()
      powder.dispose()
      stage.dispose()
      renderer.dispose()
    },
  }
  window.scene = api
  load(empty())
  warmed = true
  paint(0, 0)
  canvas.dataset.sceneState = 'ready'
  scheduleFrame()
  return { scene: api, ready: Promise.resolve(), paint, resetClock() { clock = 0; samples.length = 0 } }
}
