import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Look, Stuff, Vec2, Vec3 } from '../sculpt/types.ts'
import { blob, plate } from './parts/geometry.ts'
import { cinnamonStick, knot, peppermint } from './parts/sweets.ts'
import { snowman } from './parts/figures.ts'

export interface Layer {
  geometry: T.BufferGeometry
  of: Stuff
  color?: string
  glow?: number
  pattern?: Look['pattern']
}

const tau = Math.PI * 2
const point = (p: Vec3) => new T.Vector3(...p)
const spin = (profile: Vec2[], sides: number) => new T.LatheGeometry(profile.map(p => new T.Vector2(...p)), sides)

function fit(g: T.BufferGeometry, [w, h, d]: Vec3) {
  g.computeBoundingBox()
  const size = g.boundingBox!.getSize(new T.Vector3())
  return g.center().scale(w / (size.x || 1), h / (size.y || 1), d / (size.z || 1)).translate(0, h / 2, 0)
}

function contour(points: Vec2[], smooth: boolean, n: number) {
  if (!smooth) return points.map(p => new T.Vector2(...p))
  const curve = new T.CatmullRomCurve3(points.map(([x, y]) => new T.Vector3(x, y, 0)), true)
  return curve.getPoints(points.length * (n < 16 ? 2 : 5)).slice(1).map(p => new T.Vector2(p.x, p.y))
}

function arch(w: number, h: number, leg: number, n: number) {
  const y = Math.max(h - w / 2, h * .46)
  const points: Vec2[] = []
  function bow(r: number, rise: number, sign: number) {
    points.push([sign * r, 0])
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * i / n
      points.push([sign * r * Math.cos(a), y + rise * Math.sin(a)])
    }
    points.push([-sign * r, 0])
  }
  bow(w / 2, h - y, 1)
  if (leg) bow(Math.max(.05, w / 2 - leg), Math.max(.05, h - y - leg), -1)
  return points
}

// Vary the flow along the whole stroke. Close the ends with short domes.
function stroke(path: Vec3[], width: number, end: number, closed: boolean, n: number, flow: boolean) {
  const points = path.map(point).filter((p, i, all) => !i || !p.equals(all[i - 1]!))
  if (closed && points[0]?.equals(points.at(-1)!)) points.pop()
  const start = points[0] ?? new T.Vector3()
  const r = width / 2
  if (points.length < 2) return new T.SphereGeometry(r, 8, 5).translate(...start.toArray())
  const curve = new T.CatmullRomCurve3(points, closed)
  const sides = T.MathUtils.clamp(Math.round(n / 2), 5, 12)
  const length = curve.getLength()
  const steps = Math.min(180, Math.max(Math.ceil(length * (flow ? 1.25 : .45)), points.length * (n < 12 ? 2 : 4)))
  const g = new T.TubeGeometry(curve, steps, r, sides, closed)
  const pos = g.getAttribute('position')
  const offset = new T.Vector3()
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = t * tau * Math.ceil(length * .38)
    const scale = (closed ? 1 : T.MathUtils.lerp(1, end / width, t)) *
      (flow ? 1 + .092 * Math.sin(a) + .049 * Math.sin(2 * a + .4) : 1)
    const center = curve.getPointAt(t)
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j
      offset.fromBufferAttribute(pos, k).sub(center).multiplyScalar(scale).add(center)
      pos.setXYZ(k, offset.x, offset.y, offset.z)
    }
  }
  if (!closed) {
    const index = Array.from(g.index!.array)
    for (const last of [false, true]) {
      const at = last ? steps * (sides + 1) : 0
      const cap = curve.getPointAt(+last).addScaledVector(curve.getTangentAt(+last), last ? end * .26 : -width * .26)
      pos.setXYZ(at + sides, cap.x, cap.y, cap.z)
      // Reuse the seam vertex for the tip and join the last facet to the first.
      for (let i = 0; i < index.length; i++) if (index[i] === at + sides) index[i] = at
      for (let j = 0; j < sides; j++) {
        const next = at + (j + 1) % sides
        if (last) index.push(at + sides, next, at + j)
        else index.push(at + sides, at + j, next)
      }
    }
    g.setIndex(index)
  }
  g.computeVertexNormals()
  return g
}

export function shape(look: Look, n: number): Layer[] {
  const { shape, size = [4, 4, 4], thick = 1, piped } = look
  const [w, h, d] = size
  const layers: Layer[] = []
  const edge = Math.min(.24, .07 + Math.max(...size) * .009, Math.min(...size) * .31)
  const add = (geometry: T.BufferGeometry, of?: Stuff, color?: string) =>
    layers.push(of ? { geometry, of, color } : { ...look, geometry })
  const pipe = (path: Vec3[], closed = false, width = edge * 2.1) =>
    add(stroke(path, width, width, closed, Math.min(n, 14), true), 'icing')
  function rim(y: number, x = w / 2, z = d / 2) {
    pipe(Array.from({ length: n }, (_, i) => [x * Math.sin(i * tau / n), y, z * Math.cos(i * tau / n)]), true)
  }
  function biscuit(outline: Vec2[], depth: number, holes: Vec2[][] = [], smooth = false) {
    const outer = contour(outline, smooth, n)
    const face = new T.Shape(outer)
    for (const hole of holes) face.holes.push(new T.Path(contour(hole, smooth, n)))
    const bevel = Math.min(.14, depth * .22)
    const g = plate(face, depth, 0, bevel * .48, bevel, n >= 18 ? 2 : 1)
    if (shape !== 'cutout') fit(g, size)
    add(g)
    if (piped || shape === 'window' || shape === 'door') {
      for (const loop of [outer, ...face.holes.map(hole => hole.getPoints())]) {
        // Put guides near corners so the piping follows long straight edges.
        const guides: Vec3[] = []
        for (const [i, p] of loop.entries()) {
          const q = loop[(i + 1) % loop.length]!
          const distance = p.distanceTo(q)
          guides.push([p.x, p.y, depth / 2])
          if (distance < 1.3 || smooth) continue
          for (const t of [.31 / distance, 1 - .31 / distance]) {
            const v = p.clone().lerp(q, t)
            guides.push([v.x, v.y, depth / 2])
          }
        }
        pipe(guides, true, Math.min(.39, depth * .52, w * .14))
      }
    }
  }
  const lathe = (profile: Vec2[]) => add(spin(profile, n).scale(w, h, d))
  const disc = (height: number) => {
    const g = peppermint().rotateX(Math.PI / 2)
    const colors = g.getAttribute('color')
    const stripe = new T.Color(look.color ?? '#d4213a')
    for (let i = 0; i < colors.count; i++) if (colors.getY(i) < .12) colors.setXYZ(i, stripe.r, stripe.g, stripe.b)
    add(fit(g, [w, height, d]).translate(0, h - height, 0))
  }
  switch (shape) {
    case 'box': {
      const r = look.round ? .24 * Math.min(...size) : edge
      add(new RoundedBoxGeometry(w, h, d, n > 18 ? 2 : 1, r).translate(0, h / 2, 0))
      if (piped) {
        const x = w / 2 - r * .36, z = d / 2 - r * .36
        const corners = [[x, z], [-x, z], [-x, -z], [x, -z]] as const
        for (const [i, [a, b]] of corners.entries()) {
          const [c, e] = corners[(i + 1) % 4]!
          for (const y of [edge, h - edge]) pipe([[a, y, b], [c, y, e]])
          pipe([[a, edge, b], [a, h - edge, b]])
        }
      }
      break
    }
    case 'cylinder': case 'cone': case 'pyramid': {
      const top = shape === 'cylinder' ? look.top ?? 1 : 0
      const sides = shape === 'pyramid' ? 4 : look.sides
      const r = shape === 'pyramid' ? Math.SQRT1_2 : .5
      if (sides) {
        add(new T.CylinderGeometry(top * r, r, 1, sides).rotateY(Math.PI / sides).scale(w, h, d).translate(0, h / 2, 0))
      } else {
        const e = edge / Math.min(w, d), v = edge / h
        lathe([[0, 0], [.5 - e, 0], [.5, v], ...(top ? [[top * .5, 1 - v], [Math.max(.001, top * .5 - e), 1]] as Vec2[] : []), [0, 1]])
      }
      if (piped) {
        if (sides && sides <= 12) {
          const corner = (i: number, s: number, y: number): Vec3 => {
            const a = (i + .5) * tau / sides
            return [w * r * s * Math.sin(a), y, d * r * s * Math.cos(a)]
          }
          for (let i = 0; i < sides; i++) {
            pipe([corner(i, 1, 0), corner(i, top, h)])
            pipe([corner(i, 1, 0), corner(i + 1, 1, 0)])
            if (top) pipe([corner(i, top, h), corner(i + 1, top, h)])
          }
        } else {
          rim(edge)
          if (top) rim(h - edge, w * top / 2, d * top / 2)
        }
      }
      break
    }
    case 'ball': case 'sugar pearl':
      add(new T.SphereGeometry(.5, n, Math.ceil(n * .63)).scale(w, h, d).translate(0, h / 2, 0))
      if (piped) rim(h / 2)
      break
    case 'dome': {
      const profile: Vec2[] = [[0, 0]]
      const rings = Math.ceil(n / 3)
      for (let i = 0; i <= rings; i++) profile.push([.5 * Math.cos(i * Math.PI / (2 * rings)), Math.sin(i * Math.PI / (2 * rings))])
      lathe(profile)
      if (piped) rim(0)
      break
    }
    case 'onion':
      lathe([[0, 0], [.34, 0], [.45, .1], [.50, .24], [.47, .38], [.36, .53], [.18, .69], [.07, .81], [0, 1]])
      if (piped) rim(.24 * h)
      break
    case 'ring': {
      const t = Math.min(h / 2, w * .22)
      add(new T.TorusGeometry(w / 2 - t, t, Math.ceil(n / 2), n * 2).rotateX(Math.PI / 2).scale(1, h / (2 * t), d / w).translate(0, h / 2, 0))
      if (piped) rim(h / 2)
      break
    }
    case 'lathe': {
      const profile = look.profile!
      add(spin(profile, n))
      if (piped) for (const [r, y] of [profile[0]!, profile.at(-1)!]) if (r) rim(y, r, r)
      break
    }
    case 'tube': {
      const g = stroke(look.path!, thick, look.end ?? thick, !!look.closed, n, look.of === 'icing')
      add(g)
      if (piped) pipe(look.path!.map(([x, y, z]) => [x, y, z + thick / 2]), look.closed)
      break
    }
    case 'cutout': biscuit(look.outline!, thick, look.holes, look.smooth); break
    case 'arch': biscuit(arch(w, h, look.thick ?? w / 5, Math.ceil(n / 2)), d); break
    case 'wedge':
      biscuit([[-w / 2, 0], [w / 2, 0], [0, h]], d)
      if (piped) pipe([[0, h, -d / 2], [0, h, d / 2]])
      break
    case 'window': case 'door': {
      biscuit(arch(w, h, 0, Math.ceil(n / 2)), d)
      if (shape === 'window') {
        layers[0]!.glow = look.glow ?? .87
        const width = Math.min(.25, w * .09)
        pipe([[0, 0, d / 2], [0, h, d / 2]], false, width)
        pipe([[-w / 2, h * .54, d / 2], [w / 2, h * .54, d / 2]], false, width)
      } else add(blob(.3 * w, .44 * h, d / 2, .06 * w, .06 * w, .06 * w), 'gold leaf')
      break
    }
    case 'gumdrop': lathe([[0, 0], [.44, 0], [.5, .09], [.47, .42], [.37, .75], [.22, .94], [0, 1]]); break
    case 'marshmallow': lathe([[0, 0], [.4, .01], [.49, .1], [.5, .6], [.48, .91], [.4, .99], [0, 1]]); break
    case 'chocolate button': lathe([[0, 0], [.43, 0], [.5, .13], [.48, .55], [.39, .87], [.21, .97], [0, 1]]); break
    case 'peppermint': disc(h); break
    case 'lollipop':
      add(new T.CylinderGeometry(w * .055, w * .055, h * .8, 8).translate(0, h * .4, 0), 'icing')
      disc(Math.min(w, h * .69))
      break
    case 'pretzel': add(fit(knot().rotateX(Math.PI / 2), size)); break
    case 'cinnamon stick': add(fit(cinnamonStick(), size)); break
    case 'candy cane':
      add(fit(stroke([[0, 0, 0], [0, .65, 0], [.025, .85, 0], [.24, 1, 0], [.46, .91, 0], [.5, .72, 0]], .19, .19, false, n, false), size))
      break
    case 'star':
      biscuit(Array.from({ length: 10 }, (_, i) => {
        const a = i * tau / 10, r = i % 2 ? .23 : .5
        return [w * r * Math.sin(a), h * (.45 + .55 * r * 2 * Math.cos(a))]
      }), d)
      break
    case 'snowman': {
      const icing = new T.MeshStandardMaterial()
      snowman({ icing, register: (_, mesh) => add(fit(mesh!.geometry, size)) })
      icing.dispose()
      break
    }
    case 'ginger person':
      biscuit([[-.17, 0], [-.34, .06], [-.2, .43], [-.49, .47], [-.47, .62], [-.16, .62], [-.23, .81],
        [-.16, .96], [0, 1], [.16, .96], [.23, .81], [.16, .62], [.47, .62], [.49, .47], [.2, .43],
        [.34, .06], [.17, 0], [0, .23]].map(([x, y]) => [x! * w, y! * h]), d, [], true)
      for (const x of [-.09, .09]) add(blob(w * x, h * .83, d / 2, .036 * w, .036 * w, .036 * w), 'chocolate')
      for (const y of [.39, .51]) add(blob(0, h * y, d / 2, .05 * w, .05 * w, .05 * w), 'candy')
      pipe([[-.1 * w, .75 * h, d / 2], [0, .71 * h, d / 2], [.1 * w, .75 * h, d / 2]], false, .04 * w)
      break
    case 'pine tree':
      add(new T.CylinderGeometry(w * .09, w * .11, .26 * h, 8).translate(0, .13 * h, 0), 'chocolate')
      for (let i = 0; i < 4; i++) {
        const s = 1 - .18 * i, y = .14 + i * .18
        const branch = (r: number, rise: number) => spin([[0, 0], [r, 0], [r * .97, .08], [0, 1]], n)
          .scale(w * s, h * rise, d * s).translate(0, h * y, 0)
        add(branch(.5, .32), look.of, look.color ?? '#218251')
        add(branch(.41, .27).translate(0, h * .073, 0), 'sugar snow')
      }
      break
  }
  return layers
}
