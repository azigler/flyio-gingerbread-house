// Paints a house from its pieces on a plain 2D canvas: for the village, and for a browser without 3D.
import type { Piece, Quat, Vec3 } from '../rules/types.ts'
import { ICING, lookOf, tinted } from './looks.ts'

type Pen = CanvasRenderingContext2D
type Flat = [x: number, y: number]

// Same front corner and elevation as scene/framing, with an orthographic lens.
const TURN = -.31
const TILT = Math.asin(.32)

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
const samples = (count: number, point: (t: number) => Vec3) =>
  Array.from({ length: count + 1 }, (_, i) => point(i / count))
const tau = 2 * Math.PI
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function cutout(p: Piece) {
  const look = lookOf(p.part)
  const [w, h, d] = p.size
  const base = seen(p.pos)
  const across = seen(turned([w, 0, 0], p.quat))
  const up = seen(turned([0, h, 0], p.quat))
  const normal = seen(turned([0, 0, 1], p.quat))
  // Like the scene prototypes, coordinates run from foot to head and are
  // centred across the width and thickness. Keep depth until the last step.
  const project = ([x, y, z]: Vec3): Vec3 => [
    base[0] + x * across[0] + y * up[0] + z * d * normal[0],
    base[1] + x * across[1] + y * up[1] + z * d * normal[1],
    base[2] + x * across[2] + y * up[2] + z * d * normal[2],
  ]
  const centre = project([0, .5, 0])
  const panel = look.kind === 'gable' || look.kind === 'slab'
  return { p, look, project, normal, centre, panel, across, up }
}

type Cutout = ReturnType<typeof cutout>

// Split at the most face-on biscuit first. A high chimney can have a nearer
// centre than the middle of a gable while still lying behind its entire plane.
function paintInOrder(parts: Cutout[], draw: (part: Cutout) => void) {
  let plane: Cutout | undefined
  for (const part of parts) {
    if (part.panel && (!plane || Math.abs(part.normal[2]) > Math.abs(plane.normal[2]))) plane = part
  }
  if (!plane) {
    for (const part of parts) draw(part)
    return
  }
  const far: Cutout[] = [], near: Cutout[] = []
  const { normal, centre } = plane
  for (const part of parts) {
    if (part === plane) continue
    const side = (dot(normal, part.centre) - dot(normal, centre)) * normal[2]
    const closer = Math.abs(side) < .001 ? part.centre[2] > centre[2] : side > 0
    if (closer) near.push(part)
    else far.push(part)
  }
  paintInOrder(far, draw)
  draw(plane)
  paintInOrder(near, draw)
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

  const byId = new Map(pieces.map(p => [p.id, p]))
  // At the table a drift is part of the white board. It casts no separate
  // shadow and shouldn't move the house in its frame.
  const parts = pieces.filter(p => p.part !== 'deep snow' || p.on !== 'board').map(cutout)
  let [left, right, low, high] = [-14, 14, -6, 20]
  for (const part of parts) {
    for (const cx of [-.5, .5]) for (const cy of [0, 1]) for (const cz of [-.5, .5]) {
      const [x, y] = part.project([cx, cy, cz])
      left = Math.min(left, x)
      right = Math.max(right, x)
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
  }
  const scale = Math.max(.01, Math.min((width - 36) / (right - left), (height - 14) / (high - low)))
  const middle = (left + right) / 2
  const screen = ([x, y]: Vec3): Flat => [width / 2 + (x - middle) * scale, height - 8 - (y - low) * scale]
  pen.setTransform(ratio, 0, 0, ratio, 0, 0)
  pen.lineJoin = 'round'
  pen.lineCap = 'round'

  for (const { p } of parts) {
    if (p.on !== 'board') continue
    const [x, y] = screen(seen([p.pos[0], 0, p.pos[2]]))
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

  // On a round wall compare at the height of the decoration, not halfway
  // up the tower. Tangent backs on the far arc disappear behind the body.
  const depth = (part: Cutout) => {
    const parent = byId.get(part.p.on)
    if (part.p.face !== 'top' && (parent?.part === 'round tower' || parent?.part === 'waffle cone')) {
      return seen([parent.pos[0], parent.pos[1] + parent.size[1] / 2, parent.pos[2]])[2]
        + part.normal[2] * parent.size[0] / 2
    }
    return part.centre[2]
  }
  parts.sort((a, b) => depth(a) - depth(b))
  paintInOrder(parts, part => drawPart(pen, part, byId.get(part.p.on), parts, screen, scale))
}

function drawPart(pen: Pen, part: Cutout, parent: Piece | undefined, parts: Cutout[],
  screen: (point: Vec3) => Flat, scale: number) {
  const { p, project, look, normal, across, up } = part
  const [w, h, d] = p.size
  const { kind, colour } = look
  const at = (point: Vec3) => screen(project(point))
  const ink = (c: string) => tinted(c, p.material)
  const path = (points: Vec3[]) => {
    pen.beginPath()
    points.forEach((v, i) => i ? pen.lineTo(...at(v)) : pen.moveTo(...at(v)))
  }
  const fill = (points: Vec3[], c: string | CanvasGradient) => {
    path(points)
    pen.closePath()
    pen.fillStyle = typeof c === 'string' ? ink(c) : c
    pen.fill()
  }
  const line = (points: Vec3[], c: string, thickness: number) => {
    path(points)
    pen.strokeStyle = ink(c)
    pen.lineWidth = Math.max(.45, thickness * scale)
    pen.stroke()
  }
  const rect = (x: number, y: number, width: number, height: number, z: number, c: string) =>
    fill([[x, y, z], [x + width, y, z], [x + width, y + height, z], [x, y + height, z]], c)
  const disk = (x: number, y: number, z: number, rx: number, ry: number, c: string) =>
    fill(samples(20, t => [x + rx * Math.cos(tau * t), y + ry * Math.sin(tau * t), z]), c)
  const ring = (y: number, r: number, start = 0, end = tau) => samples(20, t => {
    const a = start + t * (end - start)
    return [r * Math.sin(a), y, r * Math.cos(a)]
  })
  // Project the three radii separately. A pebble can be broad, low and deep.
  const oval = (v: Vec3, rx: number, ry: number, rz: number, c: string | CanvasGradient) => {
    const [x, y] = at(v)
    const radius = (i: 0 | 1) => scale * Math.hypot(rx * across[i], ry * up[i], rz * d * normal[i])
    pen.fillStyle = typeof c === 'string' ? ink(c) : c
    pen.beginPath()
    pen.ellipse(x, y, radius(0), radius(1), 0, 0, tau)
    pen.fill()
  }
  const glaze = (v: Vec3, radius: number, c: string) => {
    const [x, y] = at(v)
    const r = scale * radius
    const g = pen.createRadialGradient(x - r * .35, y - r * .4, 0, x, y, r)
    g.addColorStop(0, mix(ink(c), '#fffaf0', .48))
    g.addColorStop(.5, ink(c))
    g.addColorStop(1, mix(ink(c), '#1c2340', .4))
    return g
  }
  const faces = normal[2] > 0

  if (part.panel) {
    const logs = p.part === 'pretzel logs'
    const roof = !!look.trim
    const outline: Flat[] = [[-.5, 0], [.5, 0]]
    if (p.part === 'stepped front') {
      const steps: Flat[] = [[.5, .57], [.375, .57], [.375, .67], [.25, .67], [.25, .77],
        [.14, .77], [.14, .88], [.07, .88], [.07, 1]]
      outline.push(...steps, ...steps.toReversed().map(([x, y]): Flat => [-x, y]))
    } else if (kind === 'gable') outline.push([.5, .562], [0, 1], [-.5, .562])
    else outline.push([.5, 1], [-.5, 1])
    const side = faces ? .5 : -.5
    const face = (z: number) => outline.map(([x, y]): Vec3 => [x, y, z])
    const near = face(side), back = face(-side)
    const edge = mix(colour, '#542312', .52)
    fill(back, edge)
    for (let i = 0; i < near.length; i++) {
      const j = (i + 1) % near.length
      fill([near[i]!, near[j]!, back[j]!, back[i]!], edge)
    }
    fill(near, faces ? mix(colour, '#421b18', .34 * (1 - normal[2])) : edge)
    if (roof) {
      if (faces) {
        pen.save()
        path(near)
        pen.clip()
        const buttons = ['#c44256', '#ebad42', '#88a947', '#8755a7', '#427f95']
        const chocolate = p.part === 'chocolate squares'
        const almond = p.part === 'almond slices'
        const rows = chocolate ? 4 : p.part === 'ginger shingles' ? 7 : p.part === 'wheat thatch' ? 3 : 5
        const cols = almond ? 8 : rows
        for (let row = 0; row < rows; row++) {
          const y = (row + .5) / rows
          if (rows === 3) {
            for (let k = 0; k < 32; k++) {
              const x = k / 32 - .5
              line([[x, y - .17, side], [x + .012, y + .14, side]], k % 2 ? '#ecbc77' : '#ba7c3d', .23)
            }
          } else if (p.part === 'candy button tiles') {
            for (let k = 0; k < 5; k++) disk((k - 2) * .194, y, side, .075, .068, buttons[(k * 3 + row * 2) % 5]!)
          } else {
            for (let k = 0; k <= cols; k++) {
              const x = (k + (chocolate || row % 2 === 0 ? .5 : 0)) / cols - .5
              if (almond) disk(x, y, side, .071, .115, k % 2 ? '#f6dcac' : '#e8c18c')
              else {
                const tile = chocolate ? '#633529' : '#c59065'
                rect(x - .46 / cols, y - .46 / rows, .92 / cols, .92 / rows, side, (row + k) % 3 ? tile : colour)
                line([[x - .5 / cols, y + .5 / rows, side], [x - .5 / cols, y - .5 / rows, side],
                  [x + .5 / cols, y - .5 / rows, side]], edge, .19)
              }
            }
          }
        }
        pen.restore()
      }
      if (!parent || !lookOf(parent.part).trim || lookOf(parent.part).kind !== 'slab') {
        line([...near, near[0]!], ICING, .9)
        for (const x of [-.37, -.14, .14, .33]) line([[x, 0, side], [x, -.7 / h, side - .56 / d]], ICING, .42)
      }
    } else {
      if (logs) {
        for (let i = 1; i < 7; i++) line([[-.5, i / 7, side], [.5, i / 7, side]], edge, .24)
      }
      // The kitchen pipes vertical seams only where perpendicular walls meet.
      if (p.on === 'board') for (const x of [-.5, .5]) {
        const foot = project([x, 0, 0])
        const joint = parts.some(other => other.panel && other.p.on === 'board' && Math.abs(dot(normal, other.normal)) < .1
          && [-.5, .5].some(end => {
            const v = other.project([end, 0, 0])
            return Math.hypot(v[0] - foot[0], v[1] - foot[1], v[2] - foot[2]) < (d + other.p.size[2]) / 2 + .2
          }))
        if (joint) line([[x, 0, side], [x, kind === 'gable' ? 4 / 7 : 1, side]], ICING, .44 + .65 * d)
      }
    }
  } else if (kind === 'chimney') {
    const course = (y: number, x: number, z: number): Vec3 => [x + .27 * y, y, z]
    const side = across[2] > 0 ? 1 : -1
    const front = faces ? .42 : -.42
    for (let i = 0; i < 7; i++) {
      const y = .117 * i, r = .44 - .0125 * i
      const a = course(y, side * r, front), b = course(y + .117, side * r, front)
      fill([a, b, course(y + .117, side * r, -front), course(y, side * r, -front)], colour)
      fill([a, b, course(y + .117, -side * r, front), course(y, -side * r, front)], i % 2 ? '#aa6141' : '#a45537')
      line([course(y, -side * r, front), a, course(y, side * r, -front)], '#c5936a', .12)
    }
    const rim = [course(.88, -.38, front), course(.88, .38, front), course(.88, .38, -front), course(.88, -.38, -front)]
    fill(rim, '#4e2c26')
    line([...rim, rim[0]!], '#f7e6d2', .13 * w)
  } else if (kind === 'door' || kind === 'round' || kind === 'pane') {
    if (!faces) return
    const trim = look.trim!
    if (p.part === 'arched door') {
      const arch = (width: number, low: number, high: number, z: number, c: string) => {
        const rise = .27 * (high - low)
        fill([[-width / 2, low, z], [width / 2, low, z], ...samples(16, t =>
          [width * (.5 - t * t * (3 - 2 * t)), high - rise + 3 * t * (1 - t) * rise, z])], c)
      }
      arch(.985, .012, 1.045, .62, '#883d22')
      arch(.88, .025, 1.022, .71, trim)
      arch(.745, .028, .938, .74, colour)
      for (const x of [-.187, 0, .187]) line([[x, .05, .743], [x, .79, .743]], '#2f463e', .016 * w)
      disk(.216, .44, .818, .047, .027, '#e2af58')
    } else if (p.part === 'barn door') {
      rect(-.48, .018, .96, .96, .27, '#61352c')
      for (let k = 0; k < 6; k++) rect(-.45 + k * .15, .06, .14, .86, .38, k % 2 ? colour : '#b14e3f')
      for (const s of [-1, 1]) {
        for (const x of [.047, .428]) line([[s * x, .107, .41], [s * (.475 - x), .876, .41]], trim, .064 * w)
        line([[s * .428, .085, .4], [s * .428, .906, .4]], trim, .07 * w)
        line([[-.44, .5 + s * .42, .42], [.44, .5 + s * .42, .42]], trim, .077 * h)
        disk(s * .094, .54, .47, .045, .045, '#603229')
      }
    } else {
      const shutter = p.part === 'shuttered window'
      const rx = shutter ? .182 : .338, ry = shutter ? .308 : kind === 'round' ? .338 : .36
      const z = p.part === 'sugar window' ? .85 : .45
      if (kind === 'round') {
        disk(0, .5, .25, .5, .5, '#995130')
        disk(0, .5, .36, .442, .442, trim)
        disk(0, .5, z, rx, ry, colour)
      } else {
        const half = shutter ? .27 : .48
        rect(-half, .025, 2 * half, .94, z - .22, '#914b31')
        rect(-half * .88, .06, 1.76 * half, .887, z - .10, trim)
        rect(-rx, .5 - ry, 2 * rx, 2 * ry, z, colour)
        line([[-half, .1, z], [half, .1, z]], trim, .068 * h)
        if (shutter) for (const s of [-1, 1]) {
          rect(s * .375 - .112, .13, .225, .725, .26, '#234d41')
          for (let k = 0; k < 5; k++) rect(s * .375 - .09, .23 + k * .11, .18, .078, .385, '#558368')
        }
      }
      line([[-rx, .5, z], [rx, .5, z]], trim, .055 * h)
      line([[0, .5 - ry, z], [0, .5 + ry, z]], trim, .055 * w)
    }
  } else if (kind === 'tube' || kind === 'cone') {
    const angle = Math.atan2(across[2] / w, normal[2])
    const arc = (y: number, r: number) => ring(y, r, angle - Math.PI / 2, angle + Math.PI / 2)
    const [cx] = at([0, 0, 0])
    const g = pen.createLinearGradient(cx - w * scale / 2, 0, cx + w * scale / 2, 0)
    g.addColorStop(0, mix(ink(colour), '#fff0d0', .22))
    g.addColorStop(.45, ink(colour))
    g.addColorStop(1, mix(ink(colour), '#1c2340', .5))
    if (kind === 'tube') {
      fill([...arc(0, .44), ...arc(1, .44).reverse()], g)
      for (const y of [0, .92]) fill([...arc(y, .49), ...arc(y + .07, .49).reverse()], '#8d4d30')
      fill(ring(.99, .475), '#b57543')
      if (faces) {
        rect(-.05, .57, .1, .19, .435, '#502b22')
        rect(-.07, .56, .14, .022, .45, '#f0c593')
      }
    } else {
      fill([...arc(0, .494), [0, 1, 0]], g)
      pen.save()
      pen.clip()
      for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) {
        const stripe = samples(16, t => {
          const a = angle + (i + s * 6 * t) * Math.PI / 5
          const r = .494 - .463 * t
          return [r * Math.sin(a), t, r * Math.cos(a)]
        })
        for (let j = 1; j < stripe.length; j++) {
          const a = stripe[j - 1]!, b = stripe[j]!
          if (a[0] * Math.sin(angle) + a[2] * Math.cos(angle) > 0) line([a, b], '#9e5927', .14)
        }
      }
      pen.restore()
      line(arc(.012, .49), ICING, .76)
    }
  } else if (kind === 'piping') {
    if (p.part === 'red icing') {
      const top = p.face === 'top'
      for (const [height, radius, c] of [[.34, .23, colour], [.727, .135, ICING]] as const) {
        line(samples(24, t => {
          const y = height + .085 * Math.cos(2 * tau * t)
          if (top) return [t - .5, radius, .5 - y]
          if (parent?.part === 'round tower') {
            const r = Math.hypot(p.pos[0] - parent.pos[0], p.pos[2] - parent.pos[2]) - d / 2
            const a = Math.atan2((t - .5) * w, r)
            const raised = r + radius * d
            return [Math.sin(a) * raised / w, y, (Math.cos(a) * raised - r) / d - .5]
          }
          return [t - .5, y, radius - .5]
        }), c, 2 * radius * (top ? d : h))
      }
    } else if (p.part === 'long drips') {
      const offset = parent && p.face === 'top' && lookOf(parent.part).trim === ICING ? -.74 : 0
      line([[-.46, .89 + offset, 0], [0, .92 + offset, 0], [.46, .89 + offset, 0]], colour, .126 * h)
      for (const [x, y, r] of [[-.29, .32, .101], [-.06, .05, .139], [.29, .45, .128]] as const) {
        fill([[x - r, .9 + offset, 0], [x, y + offset, .13], [x + r, .9 + offset, 0]], colour)
      }
    } else if (p.part === 'loops') {
      line(samples(48, t => [.92 * t - .46 + .08 * Math.sin(3 * tau * t),
        .48 - .36 * Math.cos(3 * tau * t), .062 * Math.sin(3 * tau * t)]), colour, .082 * w)
    } else {
      for (const s of [-1, 1]) line(samples(16, t => {
        const a = -.43 + t * 1.91 * Math.PI, r = .22 - t * .18
        return [s * (.245 + r * Math.cos(a)), .53 + r * 1.84 * Math.sin(a), .16]
      }), colour, .096 * w)
      line([[-.47, .33, 0], [-.23, .15, 0], [0, .25, 0], [.22, .15, 0], [.47, .37, 0]], '#f1d2b8', .1 * w)
    }
  } else if (kind === 'shells') {
    for (let i = 0; i < 5; i++) oval([-.39 + i * .193, .44, 0], .097, .44, .4, colour)
  } else if (kind === 'mound') {
    oval([0, .29, 0], .46, .61, .44, colour)
  } else if (kind === 'knot' || kind === 'fence') {
    // The same crossed strand lies flat on a tray or stands up three times in a fence.
    const knot: Vec3[] = [[-.26, .64, -.22], [-.07, .61, .04], [.13, .64, .28], [.32, .56, .38],
      [.43, .45, .21], [.43, .43, -.13], [.27, .4, -.36], [0, .36, -.39], [-.28, .42, -.35],
      [-.43, .47, -.12], [-.43, .49, .22], [-.29, .53, .38], [-.11, .5, .27], [.08, .52, .04], [.28, .65, -.22]]
    for (const offset of kind === 'knot' ? [0] : [-.325, 0, .325]) {
      const strand = knot.map(([x, y, z]): Vec3 => kind === 'knot' ? [x, (y - .305) * 2.25, z]
        : [offset + .36 * x, .46 + .93 * z, .35 - .77 * (y - .305) * 2.25])
      const thick = kind === 'knot' ? .116 * w : .042 * w
      line(strand, '#814127', thick * 1.25)
      line(strand, colour, thick)
    }
  } else if (kind === 'stones') {
    for (const [x, z, rx, height, rz, c] of [
      [-.22, -.34, .24, .78, .14, '#704133'], [.2, -.19, .27, .96, .16, '#4c2923'],
      [-.17, -.01, .29, .83, .16, colour], [.21, .15, .23, .78, .14, '#885439'],
      [-.15, .3, .28, .9, .17, '#552b26'], [.25, .39, .2, .63, .095, '#733f30'],
    ] as const) oval([x, height / 2, z], rx, height / 2, rz, c)
  } else if (kind === 'lantern') {
    const post = p.part === 'lamp post'
    const frame = '#593330'
    const y = post ? .815 : .436, sy = post ? .375 : 1.15, sx = post ? .919 : 1.15
    if (post) {
      oval([0, .036, 0], .5, .036, .5, frame)
      line([[0, .04, 0], [0, .73, 0]], frame, .28 * w)
    } else {
      line(samples(16, t => [.119 * Math.cos(t * tau), .882 + .119 * Math.sin(t * tau), 0]), frame, .068 * w)
    }
    const base = y - .24 * sy, top = y + .24 * sy
    for (const s of [-1, 1]) {
      const pane: Vec3[] = [[-.18 * sx, base, s * .18 * sx], [.18 * sx, base, s * .18 * sx],
        [.23 * sx, top, s * .23 * sx], [-.23 * sx, top, s * .23 * sx]]
      fill(pane, colour)
      line([pane[0]!, pane[3]!], frame, .07 * sx * w)
      line([pane[1]!, pane[2]!], frame, .07 * sx * w)
    }
    rect(-.28 * sx, base - .03 * sy, .56 * sx, .06 * sy, .24 * sx, frame)
    fill([[-.33 * sx, top, .23 * sx], [.33 * sx, top, .23 * sx], [.09 * sx, top + .15 * sy, 0],
      [-.09 * sx, top + .15 * sy, 0]], frame)
    line([[-.33 * sx, top, .25 * sx], [.33 * sx, top, .25 * sx]], '#b97848', .06 * h * sy)
  } else if (kind === 'lights') {
    line([[-.48, .685, 0], [-.24, .53, 0], [0, .44, .074], [.25, .53, 0], [.48, .655, 0]], colour, .072 * w)
    for (const [x, y, c] of [[-.36, .476, '#ef806c'], [-.115, .292, '#fdbb60'],
      [.126, .291, '#a1d994'], [.359, .47, '#8fdce8']] as const) oval([x, y, 0], .081, .196, .172, c)
  } else if (kind === 'cane' || kind === 'candle' || kind === 'stick') {
    const cane = kind === 'cane', candle = kind === 'candle'
    const twist = p.part === 'licorice twist'
    const rod: Vec3[] = cane ? [[-.3, .1, 0], [-.31, .7, 0], [-.23, .86, 0], [0, .89, 0], [.23, .81, 0], [.31, .66, 0]]
      : [[0, .05, 0], [0, candle ? .69 : .95, 0]]
    const thick = (cane ? .34 : .9) * w
    line(rod, colour, thick)
    if (cane || candle || twist) {
      pen.setLineDash([thick * .85 * scale, thick * .8 * scale])
      line(rod, twist ? '#793d52' : candle ? '#f9dbad' : '#fff0d7', thick)
      pen.setLineDash([])
    } else fill(ring(.98, .45), '#593023')
    if (candle) oval([0, .87, 0], .2, .11, .2, '#ffe8a6')
  } else if (kind === 'fire') {
    for (const s of [-1, 1]) {
      oval([s * .24, .16, 0], .24, .16, .2, '#604038')
      oval([s * .21, .35, 0], .13, .3, .13, '#e17d38')
    }
    oval([.04, .54, 0], .16, .425, .19, colour)
  } else if (kind === 'tablet') {
    const mint = p.part === 'peppermint'
    oval([0, .5, 0], .5, .5, .5, mint ? '#eed0ad' : '#a33349')
    fill(ring(.95, .45), colour)
    if (mint) for (let i = 0; i < 5; i++) {
      const a = tau * i / 5
      fill([[0, 1, 0], ...ring(.96, .45, a, a + .35)], '#d63b46')
    }
    else for (const x of [-.14, .14]) oval([x, .98, .05], .058, .029, .064, '#843146')
  } else if (kind === 'pillow') {
    rect(-.48, .02, .96, .96, faces ? .46 : -.46, colour)
    const x = across[2] > 0 ? .48 : -.48
    fill([[x, .02, -.46], [x, .98, -.46], [x, .98, .46], [x, .02, .46]], '#fae3d4')
    fill([[-.48, .98, -.46], [.48, .98, -.46], [.48, .98, .46], [-.48, .98, .46]], colour)
  } else if (kind === 'drop') {
    const a = Math.atan2(across[2] / w, normal[2])
    const profile = [[.41, 0], [.5, .23], [.46, .49], [.36, .755], [.22, .925], [0, 1]] as const
    const half = (s: number) => profile.map(([r, y]): Vec3 => [s * r * Math.cos(a), y, -s * r * Math.sin(a)])
    fill([...half(1), ...half(-1).reverse()], glaze([0, .48, 0], .56 * w, colour))
  } else if (kind === 'ball') {
    oval([0, .5, 0], .49, .5, .49, glaze([0, .5, 0], w / 2, colour))
  } else if (kind === 'tree') {
    line([[0, .02, 0], [0, .19, 0]], '#7a4a32', .2 * w)
    for (let i = 0; i < 6; i++) {
      const y = .16 + i * .143, r = .465 - i * .069
      const tip: Vec3 = [0, Math.min(1, y + .27), 0]
      fill([...ring(y, r), tip], '#304f39')
      for (let k = 0; k < 7; k++) {
        const a = tau * k / 7 + i * 2.4
        fill([tip, ...samples(4, t => [r * Math.sin(a + .9 * t), y - .035 * Math.sin(Math.PI * t),
          r * Math.cos(a + .9 * t)])], (i + k) % 3 ? colour : '#62834c')
      }
    }
  } else if (kind === 'snowman' || p.part === 'mouse, red scarf') {
    const mouse = kind === 'figure'
    const scarf = '#b7293b'
    if (mouse) {
      oval([-.025, .287, -.083], .32, .286, .344, colour)
      for (const s of [-1, 1]) {
        oval([s * .206, .81, .09], .166, .139, .109, colour)
        disk(s * .206, .81, .154, .113, .097, '#e1a5a0')
      }
      oval([.018, .589, .145], .267, .222, .273, '#bc9985')
      oval([.022, .533, .32], .147, .11, .146, '#eed3bc')
      disk(.029, .566, .448, .071, .045, '#773e49')
    } else {
      oval([-.015, .235, -.01], .408, .235, .395, glaze([0, .235, 0], w * .42, colour))
      oval([.025, .557, .025], .31, .197, .319, '#f6ebdf')
      oval([.015, .823, .065], .253, .175, .262, '#fff3e4')
      fill([[-.06, .83, .28], [.07, .83, .28], [.012, .8, .47]], '#eb783a')
      for (const y of [.476, .564]) disk(0, y, .33, .034, .02, '#462622')
    }
    const y = mouse ? .405 : .69
    line([[.17, y, .26], [.18, y - .16, .27]], scarf, .115 * w)
    oval([0, y, .04], .3, .05, .31, scarf)
    for (const s of [-1, 1]) disk(s * .1, mouse ? .657 : .876, mouse ? .37 : .28, .04, .026, '#462622')
  } else if (kind === 'figure') {
    disk(0, .8, 0, .29, .18, colour)
    rect(-.17, .24, .34, .4, 0, colour)
    for (const s of [-1, 1]) {
      line([[s * .1, .58, 0], [s * .4, .52, 0]], colour, .22 * w)
      line([[s * .06, .28, 0], [s * .26, .07, 0]], colour, .28 * w)
      disk(s * .12, .79, .4, .04, .027, '#3a231e')
    }
    for (const y of [.35, .45, .55]) disk(0, y, .38, .056, .032, '#a93338')
    line([[-.1, .72, .4], [0, .69, .4], [.13, .73, .4]], ICING, .04 * w)
  }
}
