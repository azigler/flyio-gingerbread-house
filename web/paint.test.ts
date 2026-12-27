import assert from 'node:assert/strict'
import test from 'node:test'
import { openHouse } from '../rules/index.ts'
import { PARTS } from '../rules/parts.ts'
import type { Piece, Vec2 } from '../rules/types.ts'
import { paintHouse } from './paint.ts'

function piece(part: string, fields: Partial<Piece> = {}): Piece {
  const entry = PARTS[part]
  assert.ok(entry)
  return {
    id: part,
    part,
    on: 'board',
    face: 'top',
    side: 'front',
    size: entry.size,
    pos: [0, 0, 0],
    quat: [0, 0, 0, 1],
    ...fields,
  }
}

// At 316 x 284 the minimum frame is 28 x 26 cm at 10 pixels/cm.
function record(...pieces: Piece[]) {
  const marks: {
    colour: string
    path: Vec2[]
    width: number
    alpha: number
  }[] = []
  let path: Vec2[] = []
  const ink = { addColorStop() {} }
  const gradient = () => ink
  const pen = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    beginPath() {
      path = []
    },
    moveTo(x: number, y: number) {
      path.push([x, y])
    },
    lineTo(x: number, y: number) {
      path.push([x, y])
    },
    ellipse(x: number, y: number, rx: number, ry: number) {
      path.push([x - rx, y - ry], [x + rx, y + ry])
    },
    arc(x: number, y: number, r: number) {
      this.ellipse(x, y, r, r)
    },
    fillRect(x: number, y: number, w: number, h: number) {
      const previous = path
      path = [
        [x, y],
        [x + w, y + h],
      ]
      this.fill()
      path = previous
    },
    fill() {
      marks.push({
        colour: typeof this.fillStyle === 'string' ? this.fillStyle : 'gradient',
        path,
        width: 0,
        alpha: this.globalAlpha,
      })
    },
    stroke() {
      marks.push({
        colour: this.strokeStyle,
        path,
        width: this.lineWidth,
        alpha: this.globalAlpha,
      })
    },
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    setLineDash() {},
    setTransform() {},
    translate() {},
    scale() {},
    save() {},
    restore() {},
    closePath() {},
    clip() {},
  }
  paintHouse(
    {
      getContext: () => pen,
      getBoundingClientRect: () => ({ width: 316, height: 284 }),
    } as unknown as HTMLCanvasElement,
    pieces,
  )
  return marks
}

function span(points: Vec2[], axis: 0 | 1) {
  const values = points.map((p) => p[axis])
  return Math.max(...values) - Math.min(...values)
}

test('the pretzel strand follows its long axis and turns with the biscuit', () => {
  for (const yaw of [0, Math.PI / 2]) {
    const marks = record(
      piece('pretzel', {
        size: [6, 1.8, 2],
        quat: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
      }),
    )
    const strand = marks.find((m) => m.colour === '#a45b34')
    assert.ok(strand && strand.width > 0 && strand.width < 10 && strand.path.length >= 12)
    assert.ok(yaw ? span(strand.path, 0) < 36 : span(strand.path, 0) > 44)
    assert.ok(span(strand.path, 1) < 30)
  }
})

test('a path has six low stones across its depth', () => {
  const stones = record(piece('chocolate pebbles')).filter((m) => m.colour !== 'gradient' && !m.width)
  assert.equal(stones.length, 6)
  assert.ok(stones.every((m) => span(m.path, 0) < 27 && span(m.path, 1) < 16))
  assert.ok(
    span(
      stones.flatMap((m) => m.path),
      1,
    ) > 20,
  )
})

test('the door has a full green arch, a framed lantern and a thin red and white strip', () => {
  const marks = record(
    piece('arched door'),
    piece('red icing', {
      on: 'arched door',
      face: 'front',
      pos: [0, 6, 1],
      size: [5, 1, 1],
    }),
    piece('sugar lantern', { pos: [5, 0, 0] }),
  )
  const arch = marks.find((m) => m.colour === '#466355')
  assert.ok(arch && span(arch.path, 1) > 72 && span(arch.path, 0) > 32)
  assert.ok(marks.some((m) => m.colour === '#f3a74f' && m.path.length >= 4))
  for (const colour of ['#dc2636', '#fffdf7']) {
    const strip = marks.find((m) => m.colour === colour && m.width > 0)
    assert.ok(strip && strip.width < 6 && span(strip.path, 0) > 44 && span(strip.path, 1) < 9)
    assert.ok(marks.indexOf(strip) > marks.indexOf(arch))
  }
})

test('a roof chimney behind the front gable is painted before it, even in reverse order', () => {
  const house = openHouse()
  const answers = house.apply(
    [
      {
        op: 'add',
        id: 'front',
        part: 'gable wall',
        on: 'board',
        at: [0, -7],
        size: [14, 32, 1],
      },
      {
        op: 'add',
        id: 'left',
        part: 'plain wall',
        on: 'board',
        at: [-7, 0],
        turn: 90,
        size: [14, 18, 1],
      },
      { op: 'add', id: 'roof', part: 'ginger shingles', on: 'left', turn: 90 },
      {
        op: 'add',
        id: 'chimney',
        part: 'leaning chimney',
        on: 'roof',
        at: [2, 11],
        size: [3, 11, 3],
      },
      {
        op: 'add',
        id: 'window',
        part: 'round window',
        on: 'front',
        at: [0, 18],
      },
    ],
    1,
  )
  assert.ok(
    answers.every((a) => a.status === 'placed'),
    JSON.stringify(answers),
  )
  const { pieces } = house.state()
  const chimney = pieces.find((p) => p.id === 'chimney')
  assert.ok(chimney)
  const lastFill = record(chimney).findLast((m) => !m.width)?.colour
  assert.ok(lastFill)
  for (const order of [pieces, pieces.toReversed()]) {
    const marks = record(...order)
    const gable = marks.findIndex((m) => m.path.length === 5 && !m.width && span(m.path, 1) > 160)
    const cap = marks.findLastIndex((m) => m.colour === lastFill && !m.width)
    assert.ok(cap >= 0 && gable > cap)
    assert.ok(marks.findIndex((m) => m.colour === '#fed685') > gable)
  }
})

test('shallow board snow adds no shadow or opaque foreground and leaves the door in place', () => {
  const door = piece('arched door')
  const drift = piece('deep snow', { pos: [0, 0, 12], size: [14, 0.6, 12] })
  const alone = record(door)
  assert.ok(alone.length > 0)
  assert.deepEqual(
    record(door, drift).filter((m) => m.alpha > 0.15),
    alone,
  )
  assert.ok(record({ ...drift, on: 'roof' }).some((m) => m.alpha > 0.15))
})

test('every pantry part paints at least one mark above the board', () => {
  for (const name of Object.keys(PARTS)) {
    const marks = record(piece(name, { on: 'support' }))
    assert.ok(
      marks.some((m) => m.path.length >= 2),
      name,
    )
    assert.ok(
      marks.every((m) => m.path.flat().every(Number.isFinite)),
      name,
    )
  }
})

test('piping follows a turned edge, while shells remain five separate dollops', () => {
  const q = Math.SQRT1_2
  for (const name of ['loops', 'curls', 'red icing', 'long drips']) {
    const marks = record(
      piece(name, {
        on: 'wall',
        face: 'front',
        size: [6, 1, 1],
        quat: [0, 0, q, q],
      }),
    )
    const lines = marks.filter((m) => m.width > 0)
    assert.ok(lines.length && lines.every((m) => m.width < 7), name)
    const path = lines.flatMap((m) => m.path)
    assert.ok(span(path, 1) > 47 && span(path, 0) < 16, name)
  }
  const shells = record(piece('piped shells', { on: 'wall', face: 'front' }))
  assert.equal(shells.length, 5)
  assert.ok(shells.every((m) => span(m.path, 0) < 12))
})

test('the red door is painted red, with its small wreath and the golden knob', () => {
  const marks = record(piece('red door'))
  const arch = marks.find((m) => m.colour === '#b32a24')
  assert.ok(arch && span(arch.path, 1) > 72)
  assert.ok(!marks.some((m) => m.colour === '#466355'))
  const wreath = marks.find((m) => m.width > 0 && m.colour === '#fffdf7' && m.path.length > 12)
  assert.ok(wreath && marks.indexOf(wreath) > marks.indexOf(arch) && span(wreath.path, 0) < 20)
  assert.ok(marks.some((m) => m.colour === '#e2af58'))
})
