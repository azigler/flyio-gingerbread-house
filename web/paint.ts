// Paints a house from its pieces on a plain 2D canvas: for the village, and for a browser without 3D.
import type { Piece, Quat, Vec3 } from '../rules/types.ts'
import { ICING, type Look, lookOf } from './looks.ts'

type Pen = CanvasRenderingContext2D
type Flat = [x: number, y: number]

const TURN = (-32 * Math.PI) / 180
const TILT = (13 * Math.PI) / 180

export function turned([x, y, z]: Vec3, [qx, qy, qz, qw]: Quat): Vec3 {
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx]
}

/** From the world to the eye: x right, y up, z towards the person. */
function seen([x, y, z]: Vec3): Vec3 {
  const a = x * Math.cos(TURN) + z * Math.sin(TURN)
  const b = -x * Math.sin(TURN) + z * Math.cos(TURN)
  return [a, y * Math.cos(TILT) - b * Math.sin(TILT), y * Math.sin(TILT) + b * Math.cos(TILT)]
}

const mix = (hex: string, to: string, t: number): string => {
  const part = (h: string, i: number) => Number.parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  return `rgb(${[0, 1, 2].map((i) => Math.round(part(hex, i) * (1 - t) + part(to, i) * t)).join(' ')})`
}
/** Warm light from the lamp in front, blue dusk from the side. */
const lit = (colour: string, normal: Vec3): string => {
  const [x, y, z] = seen(normal)
  const warm = Math.max(0, z * 0.75 + y * 0.45 - x * 0.2)
  return warm > 0.55 ? mix(colour, '#fff0d0', (warm - 0.55) * 0.35) : mix(colour, '#1c2340', (0.55 - warm) * 0.75)
}

interface Job {
  layer: number
  depth: number
  draw: () => void
}

export function paintHouse(canvas: HTMLCanvasElement, pieces: Piece[]): void {
  const pen = canvas.getContext('2d')
  if (!pen) return
  const box = canvas.getBoundingClientRect()
  const ratio = Math.min(globalThis.devicePixelRatio || 1, 2)
  const width = box.width || canvas.width
  const height = box.height || canvas.height
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  if (!pieces.length) return

  // Every corner, to find the frame.
  let [left, right, low, high] = [-14, 14, -6, 20]
  for (const p of pieces) {
    for (const cx of [-0.5, 0.5]) {
      for (const cy of [0, 1]) {
        const at = turned([p.size[0] * cx, p.size[1] * cy, 0], p.quat)
        const [x, y] = seen([p.pos[0] + at[0], p.pos[1] + at[1], p.pos[2] + at[2]])
        left = Math.min(left, x)
        right = Math.max(right, x)
        low = Math.min(low, y)
        high = Math.max(high, y)
      }
    }
  }
  const scale = Math.min((width - 36) / (right - left), (height - 14) / (high - low))
  const middle = (left + right) / 2
  pen.setTransform(ratio, 0, 0, ratio, 0, 0)
  pen.lineJoin = 'round'
  pen.lineCap = 'round'
  const at = (v: Vec3): Flat => {
    const [x, y] = seen(v)
    return [width / 2 + (x - middle) * scale, height - 8 - (y - low) * scale]
  }

  const path = (points: Flat[]) => {
    pen.beginPath()
    points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)))
    pen.closePath()
  }
  const fill = (points: Flat[], colour: string, line?: string, thick = 1) => {
    path(points)
    pen.fillStyle = colour
    pen.fill()
    pen.strokeStyle = line ?? colour
    pen.lineWidth = line ? thick : 0.7
    pen.stroke()
  }
  const ball = (v: Vec3, r: number, colour: string) => {
    const [x, y] = at(v)
    const g = pen.createRadialGradient(x - r * scale * 0.35, y - r * scale * 0.4, 0, x, y, r * scale)
    g.addColorStop(0, mix(colour, '#fffaf0', 0.55))
    g.addColorStop(0.5, colour)
    g.addColorStop(1, mix(colour, '#1c2340', 0.4))
    pen.fillStyle = g
    pen.beginPath()
    pen.arc(x, y, Math.max(0.6, r * scale), 0, 7)
    pen.fill()
  }

  const walls = pieces.filter((p) => lookOf(p.part).kind === 'slab' && p.on === 'board' && p.size[1] > 5)
  const eave = walls.length ? Math.max(...walls.map((p) => p.size[1])) : 0
  const jobs: Job[] = []

  // Soft ground under it all.
  const ground = (p: Piece) => {
    const [x, y] = at([p.pos[0], 0, p.pos[2]])
    const r = (Math.max(p.size[0], p.size[2]) / 2 + 1.5) * scale
    const g = pen.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgb(40 50 90 / .38)')
    g.addColorStop(1, 'rgb(40 50 90 / 0)')
    pen.fillStyle = g
    pen.save()
    pen.translate(0, y * 0.68)
    pen.scale(1, 0.32)
    pen.beginPath()
    pen.arc(x, y, r, 0, 7)
    pen.fill()
    pen.restore()
  }
  for (const p of pieces) if (p.on === 'board') ground(p)

  const round = new Set(pieces.filter(p => p.part === 'round tower' || p.part === 'waffle cone').map(p => p.id))
  for (const p of pieces) {
    const look: Look = lookOf(p.part, p.material)
    const [w, h, d] = p.size
    const put = (v: Vec3): Vec3 => {
      const r = turned(v, p.quat)
      return [p.pos[0] + r[0], p.pos[1] + r[1], p.pos[2] + r[2]]
    }
    const way = (v: Vec3): Vec3 => turned(v, p.quat)
    const depth = seen(put([0, h / 2, 0]))[2]
    const faces = seen(way([0, 0, 1]))[2] > 0.05
    const roof = p.on !== 'board' && (look.kind === 'slab' || look.kind === 'cone') && w > 8
    const house = look.kind === 'gable' || (look.kind === 'slab' && h > 5) || look.kind === 'tube'
    // Paint the far arc first so the body covers it, leaving the ends visible at the silhouette.
    const behind = round.has(p.on) && p.face !== 'top' && !faces
    const layer = behind ? 0 : p.on === 'board' ? (house ? 1 : depth > 3 ? 5 : 0) : roof ? (faces || look.kind === 'cone' ? 2 : 0.5) : 3
    const add = (draw: () => void, more = 0) => jobs.push({ layer, depth: depth + more, draw })

    if (look.kind === 'slab' || look.kind === 'gable') {
      const top = look.kind === 'gable' ? Math.min(h * 0.92, eave || h * 0.55) : h
      const outline: [number, number][] =
        look.kind === 'gable'
          ? p.part === 'stepped front'
            ? [[-w / 2, 0], [w / 2, 0], [w / 2, top], [w / 3.2, top], [w / 3.2, (top + h) / 2], [w / 7, (top + h) / 2], [w / 7, h], [-w / 7, h], [-w / 7, (top + h) / 2], [-w / 3.2, (top + h) / 2], [-w / 3.2, top], [-w / 2, top]]
            : [[-w / 2, 0], [w / 2, 0], [w / 2, top], [0, h], [-w / 2, top]]
          : [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]
      add(() => {
        const front = outline.map(([x, y]) => at(put([x, y, d / 2])))
        const back = outline.map(([x, y]) => at(put([x, y, -d / 2])))
        const edge = mix(look.colour, '#2b1408', 0.45)
        fill(faces ? back : front, edge)
        for (let i = 0; i < outline.length; i++) {
          const j = (i + 1) % outline.length
          fill([front[i], front[j], back[j], back[i]] as Flat[], edge)
        }
        const near = faces ? front : back
        fill(near, lit(look.colour, way([0, 0, faces ? 1 : -1])), look.trim && roof ? ICING : undefined, Math.max(1.2, 1 * scale))
        if (!faces) return
        // The grain of the thing: rows for tiles and logs.
        if (roof || p.part === 'pretzel logs') {
          pen.save()
          path(near)
          pen.clip()
          pen.strokeStyle = mix(look.colour, '#1c0d05', 0.4)
          pen.lineWidth = Math.max(0.6, 0.3 * scale)
          const rows = Math.max(3, Math.round(h / 2.4))
          for (let i = 1; i < rows; i++) {
            pen.beginPath()
            pen.moveTo(...at(put([-w / 2, (h * i) / rows, d / 2])))
            pen.lineTo(...at(put([w / 2, (h * i) / rows, d / 2])))
            pen.stroke()
          }
          if (p.part === 'candy button tiles') {
            const sweets = ['#f0b712', '#5f9d1c', '#fbf4e8', '#e2620f', '#5a1c55']
            for (let i = 0; i < rows; i++) for (let k = 0; k < 7; k++) ball(put([-w / 2 + (w * (k + 0.5)) / 7, (h * (i + 0.5)) / rows, d / 2]), 0.75, sweets[(i * 3 + k) % 5] ?? ICING)
          } else if (roof) {
            for (let i = 0; i < rows; i++) {
              for (let k = 0; k < 8; k++) {
                const x = -w / 2 + (w * (k + (i % 2) / 2)) / 8
                pen.beginPath()
                pen.moveTo(...at(put([x, (h * i) / rows, d / 2])))
                pen.lineTo(...at(put([x, (h * (i + 1)) / rows, d / 2])))
                pen.stroke()
              }
            }
          }
          pen.restore()
          path(near)
          pen.strokeStyle = roof ? ICING : mix(look.colour, '#1c0d05', 0.4)
          pen.lineWidth = Math.max(1.4, 1.1 * scale)
          pen.stroke()
        } else if (p.on === 'board' && look.kind === 'gable') {
          pen.strokeStyle = ICING
          pen.lineWidth = Math.max(1.4, 1.1 * scale)
          pen.beginPath()
          near.slice(2).forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)))
          pen.stroke()
        }
      })
    } else if (look.kind === 'pane' || look.kind === 'door' || look.kind === 'round') {
      // The normal of a thing on a tower or a wall says if we see it.
      if (!faces) continue
      add(() => {
        const shape: [number, number][] = []
        if (look.kind === 'round') for (let i = 0; i < 20; i++) shape.push([(w / 2) * Math.cos((i / 10) * Math.PI), h / 2 + (h / 2) * Math.sin((i / 10) * Math.PI)])
        else if (look.kind === 'door') {
          shape.push([-w / 2, 0], [w / 2, 0])
          for (let i = 0; i <= 10; i++) shape.push([(w / 2) * Math.cos((i / 10) * Math.PI), h - w / 2 + (w / 2) * Math.sin((i / 10) * Math.PI)])
        } else shape.push([-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h])
        const flat = shape.map(([x, y]) => at(put([x, y, d / 2])))
        fill(flat, look.colour, look.trim ?? ICING, Math.max(1.4, 0.9 * scale))
        if (look.colour === '#ffb347') {
          pen.strokeStyle = look.trim ?? ICING
          pen.lineWidth = Math.max(0.8, 0.35 * scale)
          pen.beginPath()
          pen.moveTo(...at(put([0, 0, d / 2])))
          pen.lineTo(...at(put([0, h, d / 2])))
          pen.moveTo(...at(put([-w / 2, h / 2, d / 2])))
          pen.lineTo(...at(put([w / 2, h / 2, d / 2])))
          pen.stroke()
        } else if (p.part === 'barn door') {
          pen.beginPath()
          pen.moveTo(...at(put([-w / 2, 0, d / 2])))
          pen.lineTo(...at(put([w / 2, h, d / 2])))
          pen.moveTo(...at(put([w / 2, 0, d / 2])))
          pen.lineTo(...at(put([-w / 2, h, d / 2])))
          pen.stroke()
        } else if (p.part === 'arched door') ball(put([w * 0.28, h * 0.42, d / 2]), 0.45, '#f0b712')
      }, 1)
    } else if (look.kind === 'tube' || look.kind === 'cone') {
      add(() => {
        const tree = /tree/.test(p.part)
        const [cx, foot] = at(p.pos)
        const head = at([p.pos[0], p.pos[1] + h, p.pos[2]])[1]
        const r = (w / 2) * scale
        const flat = Math.sin(TILT) * r
        const g = pen.createLinearGradient(cx - r, 0, cx + r, 0)
        g.addColorStop(0, mix(look.colour, '#fff0d0', 0.22))
        g.addColorStop(0.45, look.colour)
        g.addColorStop(1, mix(look.colour, '#1c2340', 0.5))
        pen.fillStyle = g
        pen.beginPath()
        if (look.kind === 'tube') {
          pen.moveTo(cx - r, head)
          pen.lineTo(cx - r, foot)
          pen.ellipse(cx, foot, r, flat, 0, Math.PI, 0, true)
          pen.lineTo(cx + r, head)
          pen.ellipse(cx, head, r, flat, 0, 0, Math.PI, true)
          pen.fill()
        } else if (tree) {
          for (let i = 0; i < 4; i++) {
            const base = foot + (head - foot) * (i * 0.21)
            const tip = foot + (head - foot) * Math.min(1, i * 0.21 + 0.46)
            const wide = r * (1 - i * 0.2)
            pen.beginPath()
            pen.moveTo(cx, tip)
            pen.lineTo(cx + wide, base)
            pen.ellipse(cx, base, wide, wide * 0.24, 0, 0, Math.PI)
            pen.closePath()
            pen.fill()
          }
        } else {
          pen.moveTo(cx, head)
          pen.lineTo(cx + r, foot)
          pen.ellipse(cx, foot, r, flat, 0, 0, Math.PI)
          pen.closePath()
          pen.fill()
          pen.save()
          pen.clip()
          pen.strokeStyle = mix(look.colour, '#5a2c08', 0.45)
          pen.lineWidth = Math.max(0.7, 0.3 * scale)
          for (let i = -5; i < 6; i++) {
            pen.beginPath()
            pen.moveTo(cx + (i * r) / 2.5, foot + r)
            pen.lineTo(cx + (i * r) / 2.5 + r, head)
            pen.moveTo(cx + (i * r) / 2.5, foot + r)
            pen.lineTo(cx + (i * r) / 2.5 - r, head)
            pen.stroke()
          }
          pen.restore()
          pen.strokeStyle = ICING
          pen.lineWidth = Math.max(1.4, 1.1 * scale)
          pen.beginPath()
          pen.ellipse(cx, foot, r, flat, 0, 0, Math.PI)
          pen.stroke()
        }
      })
    } else if (look.kind === 'snowman') {
      add(() => {
        const [x, y, z] = p.pos
        ball([x, y + h * 0.24, z], h * 0.27, look.colour)
        ball([x, y + h * 0.56, z], h * 0.2, look.colour)
        ball([x, y + h * 0.82, z], h * 0.14, look.colour)
        const [hx, hy] = at([x, y + h * 0.92, z])
        const u = h * scale
        pen.fillStyle = '#2b2118'
        pen.fillRect(hx - u * 0.13, hy - u * 0.02, u * 0.26, u * 0.035)
        pen.fillRect(hx - u * 0.08, hy - u * 0.14, u * 0.16, u * 0.13)
        pen.strokeStyle = '#a3231f'
        pen.lineWidth = u * 0.055
        pen.beginPath()
        pen.moveTo(hx - u * 0.1, hy + u * 0.2)
        pen.lineTo(hx + u * 0.1, hy + u * 0.2)
        pen.stroke()
      })
    } else if (look.kind === 'figure') {
      add(() => {
        const [x, y, z] = p.pos
        const mouse = /mouse/.test(p.part)
        ball([x, y + h * 0.3, z], h * 0.28, look.colour)
        if (mouse) for (const s of [-1, 1]) ball([x + s * h * 0.17, y + h * 0.9, z], h * 0.12, '#c9a79a')
        ball([x, y + h * 0.7, z], h * 0.21, look.colour)
        const [a, b] = at([x, y + h * 0.5, z])
        pen.strokeStyle = mouse ? '#a3231f' : ICING
        pen.lineWidth = Math.max(1, h * scale * 0.08)
        pen.beginPath()
        pen.moveTo(a - h * scale * 0.16, b)
        pen.lineTo(a + h * scale * 0.16, b)
        pen.stroke()
      })
    } else if (look.kind === 'post') {
      add(() => {
        const [x, y] = at(p.pos)
        const [, top] = at([p.pos[0], p.pos[1] + h * 0.86, p.pos[2]])
        const thick = Math.max(1.6, 0.9 * scale)
        const hook = p.part !== 'birthday candle'
        const line = () => {
          pen.beginPath()
          pen.moveTo(x, y)
          pen.lineTo(x, top)
          if (hook) pen.arc(x + thick * 1.6, top, thick * 1.6, Math.PI, 0)
          pen.stroke()
        }
        pen.lineWidth = thick
        pen.strokeStyle = ICING
        line()
        pen.strokeStyle = look.colour
        pen.setLineDash([thick * 0.9, thick * 1.5])
        line()
        pen.setLineDash([])
        if (p.part !== 'candy cane') {
          const gx = hook ? x + thick * 3.2 : x
          const gy = hook ? top + thick * 1.4 : top - thick
          const g = pen.createRadialGradient(gx, gy, 0, gx, gy, thick * 5)
          g.addColorStop(0, '#fff2c4')
          g.addColorStop(0.2, '#ffc558')
          g.addColorStop(1, 'rgb(255 180 80 / 0)')
          pen.fillStyle = g
          pen.beginPath()
          pen.arc(gx, gy, thick * 5, 0, 7)
          pen.fill()
        }
      })
    } else if (look.kind === 'fence') {
      add(() => {
        pen.strokeStyle = look.colour
        pen.lineWidth = Math.max(1.3, 0.75 * scale)
        for (const s of [-1, 1]) {
          const [x, y] = at(put([(s * w) / 4, h / 2, 0]))
          pen.beginPath()
          pen.ellipse(x, y, (w / 3.4) * scale, (h / 2.1) * scale, 0, 0, 7)
          pen.stroke()
        }
      })
    } else if (look.kind === 'mound') {
      add(() => {
        const [x, y] = at(p.pos)
        pen.fillStyle = look.colour
        pen.beginPath()
        pen.ellipse(x, y, (w / 2) * scale, Math.max(h, d * 0.3) * scale * 0.7, 0, 0, 7)
        pen.fill()
      })
    } else add(() => ball(put([0, h / 2, 0]), Math.max(w, h) / 2, look.colour), 1)
  }
  jobs.sort((a, b) => a.layer - b.layer || a.depth - b.depth)
  for (const job of jobs) job.draw()
}
