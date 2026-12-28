import * as T from 'three'
import { empty } from '../sculpt/index.ts'
import type { Op, State2 } from '../sculpt/types.ts'
import type { Piece } from '../rules/types.ts'
import { outline } from './framing.ts'
import { legacy } from './legacy.ts'
import { type Copy, sculpture } from './model.ts'
import type { createPowder } from './powder.ts'
import type { Landing } from './types.ts'

const ease = (x: number) => T.MathUtils.smoothstep(x, 0, 1)
type Cue = { op: Op; state: State2 }
type Drop = { at: number; fall: number; ripple: number; hit: Landing; landed: number; swap: boolean }

function move(copy: Copy, lift: number, slide: number, scale: number) {
  const center = copy.box.getCenter(new T.Vector3())
  const x = center.x * (1 - scale) + slide
  const y = center.y * (1 - scale) + lift
  const z = center.z * (1 - scale) - slide * .8
  for (const { position, rest, start, end } of copy.ranges) {
    for (let i = start; i < end; i++) {
      position.setXYZ(i, rest[3*i]! * scale + x, rest[3*i + 1]! * scale + y, rest[3*i + 2]! * scale + z)
    }
    position.addUpdateRange(3 * start, 3 * (end - start))
    position.needsUpdate = true
  }
}

function landing(copies: Copy[]): Landing {
  const first = copies[0]!
  const width = first.box.getSize(new T.Vector3()).length()
  const x = first.box.getCenter(new T.Vector3()).x
  return {
    shape: first.look.shape, of: first.look.of, copies: copies.length,
    weight: T.MathUtils.clamp(Math.sqrt(width / 35), .05, 1),
    pan: T.MathUtils.clamp(x / 28, -1, 1),
  }
}

function feet(copies: Map<string, Copy[]>) {
  const seats: Piece[] = []
  for (const [id, line] of copies) for (const { box, look } of line) {
    if (box.isEmpty() || box.min.y > 4 || box.max.y < 0) continue
    const center = box.getCenter(new T.Vector3())
    const size = box.getSize(new T.Vector3())
    seats.push({
      id, part: look.shape === 'window' ? 'sugar window' : 'free', on: 'board', side: 'front', face: 'top',
      quat: [0, 0, 0, 1], pos: [center.x, Math.max(0, box.min.y), center.z], size: size.toArray(),
    })
  }
  return seats
}

export function createShow(parent: T.Group, powder: ReturnType<typeof createPowder>, reduced: () => boolean,
  redraw: (pieces: Piece[]) => void, focus: (id: string) => void) {
  const queue: Cue[] = []
  const drops = new Map<string, Drop>()
  const waiters = new Set<() => void>()
  const cache = new Map()
  let current = empty(), last = current
  let old: ReturnType<typeof legacy> | undefined
  let fresh = sculpture(current.board, 'table', 150000, cache)
  let bounds = outline(fresh.group)
  let next = 0, changed = false
  let transition: { cue: Cue; at: number; swapped: boolean } | undefined
  let tell: ((hit: Landing) => void) | undefined
  const busy = () => !!(queue.length || drops.size || transition)

  function finish() {
    if (busy()) return
    for (const resolve of waiters) resolve()
    waiters.clear()
  }

  function place(state: State2) {
    const board = state.board
    if (board.old !== current.board.old) {
      old?.dispose()
      old = board.old.length ? legacy(board.old, false) : undefined
      if (old) parent.add(old.group)
    }
    fresh.dispose()
    fresh = sculpture(board, 'table', 150000 - (old?.triangles ?? 0), cache)
    parent.add(fresh.group)
    bounds = [...outline(fresh.group), ...old?.bounds.all ?? []]
    redraw([...board.old, ...feet(fresh.copies)])
    current = state
    changed = true
  }

  function stop(state = last) {
    queue.length = 0
    drops.clear()
    transition = undefined
    powder.clear()
    next = 0
    place(last = state)
    finish()
  }

  function begin({ op, state }: Cue, at: number) {
    if (op.op === 'show') return focus(op.id)
    if (op.op === 'make') {
      if (state.board.lines.some(line => 'use' in line.body)) place(state)
      return
    }
    if (op.op === 'undo' || op.op === 'clear' || op.op === 'remove') {
      transition = { cue: { op, state }, at, swapped: false }
      next = at + .48
      return
    }
    const swap = op.op === 'change' || fresh.copies.has(op.id)
    place(state)
    const copies = fresh.copies.get(op.id)
    if (!copies?.length) return
    const hit = landing(copies)
    const fall = swap ? .25 : .34 + hit.weight * .33
    const ripple = swap ? 0 : Math.min(.43, (copies.length - 1) * .083, .89 - fall)
    drops.set(op.id, { at, fall, ripple, hit, swap, landed: 0 })
    const pace = queue.length > 60 ? .24 : queue.length > 10 ? .42 : .53
    next = at + (swap ? .34 : pace + .09 * hit.weight + .14 * ripple)
  }

  function fall(time: number) {
    for (const [id, drop] of drops) {
      const copies = fresh.copies.get(id) ?? []
      const { at, fall, ripple, hit, swap } = drop
      for (const [i, copy] of copies.entries()) {
        const age = time - at - ripple * i / Math.max(1, copies.length - 1)
        const t = T.MathUtils.clamp(age / fall, 0, 1)
        const bounce = T.MathUtils.clamp((age - fall) / .17, 0, 1)
        const lift = (5 + 9 * hit.weight) * (1 - t*t) + .35 * Math.sin(bounce * Math.PI) * (1 - bounce)
        if (swap) move(copy, 0, 0, .84 + .16 * ease(t) + .07 * Math.sin(Math.PI * t))
        else move(copy, lift, 3 * (1-t)**2, ease(t * 3.4))
        if (t < 1 || i < drop.landed) continue
        drop.landed = i + 1
        if (!swap && i % Math.max(1, Math.ceil(copies.length / 8)) === 0) {
          const p = copy.box.getCenter(new T.Vector3())
          p.y = Math.max(.25, copy.box.min.y)
          powder.puff(time, p, 1.4 + 5 * hit.weight)
        }
        if (!i) tell?.(hit)
      }
      if (time >= at + fall + ripple + .17) drops.delete(id)
    }
  }

  function edit(time: number) {
    if (!transition) return
    const { cue, at } = transition
    const undo = cue.op.op === 'undo'
    const t = T.MathUtils.clamp((time - at) / .48, 0, 1)
    if (undo && t >= .5 && !transition.swapped) {
      transition.swapped = true
      place(cue.state)
    }
    if (undo) {
      fresh.group.scale.setScalar(1 - .067 * Math.sin(Math.PI * t))
      if (old) old.group.scale.copy(fresh.group.scale)
    } else {
      for (const [id, line] of fresh.copies) {
        if (cue.op.op === 'remove' && cue.op.id !== id) continue
        for (const copy of line) move(copy, t*t*10, t*1.3, 1 - ease(t))
      }
      if (old && current.board.old.length !== cue.state.board.old.length) old.group.position.y = 2 * ease(t)
    }
    if (t === 1) {
      if (!undo) place(cue.state)
      transition = undefined
    }
  }

  function update(time: number) {
    old?.update(time)
    const moving = busy()
    if (moving && reduced()) stop()
    edit(time)
    fall(time)
    while (!transition && queue.length && next <= time) {
      const cue = queue[0]!
      if (drops.size && !['add', 'make'].includes(cue.op.op)) break
      queue.shift()
      begin(cue, Math.max(next, time - .08))
      fall(time)
    }
    finish()
    const dirty = changed || moving
    changed = false
    return dirty
  }

  return {
    play(op: Op, state: State2) {
      last = state
      queue.push({ op, state })
    },
    update, stop, busy,
    onLand(fn: (hit: Landing) => void) { tell = fn },
    settled: () => new Promise<void>(resolve => { waiters.add(resolve); finish() }),
    get bounds() { return bounds },
    get queued() { return queue.length },
    get inAir() { return [...drops.keys()].reduce((n, id) => n + (fresh.copies.get(id)?.length ?? 0), 0) },
    get count() { return fresh.count + current.board.old.length },
    get textureBytes() { return old?.textureBytes ?? 0 },
    find(id: string) {
      const first = fresh.copies.get(id)?.[0]
      if (first) return first.box.getCenter(new T.Vector3())
      const piece = current.board.old.find(p => p.id === id)
      if (piece) return new T.Vector3(...piece.pos)
    },
    dispose() {
      queue.length = 0
      drops.clear()
      transition = undefined
      cache.clear()
      fresh.dispose()
      old?.dispose()
      finish()
    },
  }
}
