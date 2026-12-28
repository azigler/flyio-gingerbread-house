import * as T from 'three'
import { expand } from '../sculpt/index.ts'
import type { Board, Look, State2, Thing } from '../sculpt/types.ts'
import { pastry, recipe } from './finish.ts'
import { legacy } from './legacy.ts'
import { triangleCount } from './parts/batches.ts'
import { reduceGeometry } from './parts/density.ts'
import { type Layer, shape } from './shapes.ts'

type Detail = 'table' | 'village'
type Range = { start: number; end: number; position: T.BufferAttribute; rest: Float32Array }
export type Copy = { box: T.Box3; ranges: Range[]; look: Look; count: number }
type Slice = { layer: Layer; matrix: T.Matrix4; copy: Copy; cane: boolean }
type Template = { layers: Layer[]; triangles: number }
type Cache = Map<string, Template>

// Reduction clusters vertices. Only copy the survivors to the board, even
// when the original stamp contained thousands of points.
function compact(source: T.BufferGeometry) {
  const lookup = new Map<number, number>()
  const result = new T.BufferGeometry()
  const indices = Array.from(source.index!.array, i => {
    if (!lookup.has(i)) lookup.set(i, lookup.size)
    return lookup.get(i)!
  })
  result.setIndex(indices)
  for (const [name, attr] of Object.entries(source.attributes)) {
    const field = new T.BufferAttribute(new Float32Array(lookup.size * attr.itemSize), attr.itemSize)
    for (const [from, to] of lookup) field.copyAt(to, attr as T.BufferAttribute, from)
    result.setAttribute(name, field)
  }
  return result
}

function simplify(layers: Layer[], limit: number) {
  const result: Layer[] = []
  let remaining = layers.reduce((sum, l) => sum + triangleCount(l.geometry), 0)
  for (const [i, layer] of layers.entries()) {
    let geometry = layer.geometry
    const cost = triangleCount(geometry)
    // Keep the body before spending the rest on extra details and piping.
    const share = Math.min(limit, Math.max(12, Math.floor(limit * Math.max(i ? 0 : .38, cost / remaining))))
    if (share < 8) break
    if (cost > share) {
      const small = reduceGeometry(geometry, share, [1, 1, 1])
      if (triangleCount(small) > share) {
        if (i) continue
        geometry.computeBoundingBox()
        const box = geometry.boundingBox!
        geometry = new T.OctahedronGeometry(.5).scale(...box.getSize(new T.Vector3()).toArray())
          .translate(...box.getCenter(new T.Vector3()).toArray())
      } else geometry = compact(small)
    }
    result.push({ ...layer, geometry })
    limit -= triangleCount(geometry)
    remaining -= cost
  }
  return result
}

function template(cache: Cache, look: Look, n: number, limit = Infinity) {
  const key = JSON.stringify([look, n, limit])
  const known = cache.get(key)
  if (known) return known
  const source = shape(look, n)
  const layers = limit === Infinity ? source : simplify(source, limit)
  const triangles = layers.reduce((sum, l) => sum + triangleCount(l.geometry), 0)
  const result = { layers, triangles }
  cache.set(key, result)
  return result
}

function diameter(look: Look) {
  if (look.size) return Math.max(...look.size)
  if (look.shape === 'tube') return 3 * (look.thick ?? 1)
  return Math.max(3, ...(look.profile ?? look.outline ?? []).map(([x, y]) => Math.max(Math.abs(x * 2), Math.abs(y))))
}

function segments(thing: Thing, detail: Detail, pixelsPerCm: number) {
  const scale = new T.Matrix4().fromArray(thing.matrix).getMaxScaleOnAxis()
  const pixels = diameter(thing.look) * scale * pixelsPerCm
  return T.MathUtils.clamp(Math.round(1.8 * Math.sqrt(pixels) / 4) * 4, 8, detail === 'village' ? 12 : 36)
}

// One indexed mesh for opaque layers, another for glass. Bake reflection into
// winding as well as vertices. Three's instance matrices cannot reflect.
function merge(slices: Slice[], material: T.MeshStandardMaterial) {
  let vertices = 0, indices = 0
  for (const { layer: { geometry: g } } of slices) {
    vertices += g.getAttribute('position').count
    indices += triangleCount(g) * 3
  }
  const g = new T.BufferGeometry()
  function field(name: string, size: number) {
    const attr = new T.BufferAttribute(new Float32Array(vertices * size), size)
    g.setAttribute(name, attr)
    return attr
  }
  const position = field('position', 3), normal = field('normal', 3), colors = field('color', 3)
  const cm = field('localCm', 3), axis = field('localAxis', 3), accent = field('accent', 2), surface = field('surface', 4)
  const rest = new Float32Array(vertices * 3)
  const index = new Uint32Array(indices)
  const p = new T.Vector3(), v = new T.Vector3(), scale = new T.Vector3()
  const transform = new T.Matrix3()
  let start = 0, cursor = 0
  for (const { layer, matrix, copy, cane } of slices) {
    const source = layer.geometry
    const xyz = source.getAttribute('position'), normals = source.getAttribute('normal')
    const tint = source.getAttribute('color'), uv = source.getAttribute('uv')
    const { color, rough, finish, light, stamp } = recipe(layer)
    const reverse = matrix.determinant() < 0
    transform.getNormalMatrix(matrix)
    scale.setFromMatrixScale(matrix)
    for (let i = 0; i < xyz.count; i++) {
      const j = start + i
      p.fromBufferAttribute(xyz, i)
      v.fromBufferAttribute(normals, i)
      cm.setXYZ(j, p.x * scale.x, p.y * scale.y, p.z * scale.z)
      axis.setXYZ(j, v.x, v.y, v.z)
      const crust = 1 - Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z))
      accent.setXY(j, cane ? 7 * uv.getX(i) + uv.getY(i) : -1, crust)
      if (finish === 1) {
        const wave = Math.sin(2.54*p.x + 3.1*p.y) * Math.cos(2.37*p.z - p.y)
        p.addScalar(.032 * wave)
      }
      p.applyMatrix4(matrix)
      v.applyNormalMatrix(transform)
      position.setXYZ(j, p.x, p.y, p.z)
      normal.setXYZ(j, v.x, v.y, v.z)
      if (tint) colors.setXYZ(j, tint.getX(i), tint.getY(i), tint.getZ(i))
      else colors.setXYZ(j, color.r, color.g, color.b)
      surface.setXYZW(j, rough, finish, light, stamp)
      copy.box.expandByPoint(p)
    }
    const count = triangleCount(source) * 3
    for (let i = 0; i < count; i++) {
      const j = reverse ? i + 2 - 2 * (i % 3) : i
      index[cursor++] = start + (source.index?.getX(j) ?? j)
    }
    copy.ranges.push({ start, end: start + xyz.count, position, rest })
    start += xyz.count
  }
  rest.set(position.array)
  g.setIndex(new T.BufferAttribute(index, 1))
  const mesh = new T.Mesh(g, material)
  mesh.receiveShadow = true
  mesh.castShadow = !material.transparent
  mesh.frustumCulled = false
  return mesh
}

export function bakery() {
  const cache: Cache = new Map()
  const solid = pastry(false), glass = pastry(true)
  return {
    cache, solid, glass,
    dispose() {
      cache.clear()
      solid.dispose()
      glass.dispose()
    },
  }
}

export function sculpture(board: Board, detail: Detail, budget: number, kitchen: ReturnType<typeof bakery>,
  pixelsPerCm = detail === 'village' ? 2 : 14) {
  const { cache } = kitchen
  const group = new T.Group()
  const copies = new Map<string, Copy[]>()
  const solid: Slice[] = [], clear: Slice[] = []
  const items = board.lines.flatMap(({ id, body }) => {
    const line: Copy[] = []
    copies.set(id, line)
    const byIndex = new Map<number, Copy>()
    return expand(body, board).map(thing => {
      const { look, matrix, copy: i } = thing
      let copy = byIndex.get(i)
      if (!copy) {
        copy = { box: new T.Box3(), ranges: [], look, count: 0 }
        byIndex.set(i, copy)
        line.push(copy)
      }
      copy.count++
      return { copy, look, matrix: new T.Matrix4().fromArray(matrix), n: segments(thing, detail, pixelsPerCm) }
    })
  })
  let triangles = 0
  const used = new Set<Template>()
  // Treat every repeat of a stamp alike, even when the last one is mirrored.
  const batches = new Map<Template, typeof items>()
  let expected = 0
  for (const item of items) {
    const draft = template(cache, item.look, item.n)
    expected += draft.triangles
    const batch = batches.get(draft)
    if (batch) batch.push(item)
    else batches.set(draft, [item])
  }
  const ratio = Math.min(1, Math.sqrt(budget / Math.max(1, expected)))
  let left = items.length
  for (const [draft, batch] of [...batches].sort(([a], [b]) => a.triangles - b.triangles)) {
    const { look, n } = batch[0]!
    const limit = Math.max(12, Math.floor((budget - triangles) / left))
    const resolution = Math.max(6, Math.round(n * ratio / 2) * 2)
    const chosen = draft.triangles <= limit ? draft : template(cache, look, resolution, limit)
    used.add(draft).add(chosen)
    left -= batch.length
    triangles += chosen.triangles * batch.length
    for (const { matrix, copy } of batch) {
      for (const layer of chosen.layers) {
        const bucket = layer.of === 'candy glass' ? clear : solid
        bucket.push({ layer, copy, matrix, cane: look.shape === 'candy cane' })
      }
    }
  }
  for (const [key, entry] of cache) if (!used.has(entry)) cache.delete(key)
  const meshes: ReturnType<typeof merge>[] = []
  if (solid.length) meshes.push(merge(solid, kitchen.solid))
  if (clear.length) meshes.push(merge(clear, kitchen.glass))
  for (const mesh of meshes) group.add(mesh)
  return {
    group, triangles, copies, count: items.length,
    dispose() {
      group.removeFromParent()
      for (const mesh of meshes) mesh.geometry.dispose()
    },
  }
}

export function model(state: State2, detail: Detail) {
  const group = new T.Group()
  const old = state.board.old.length ? legacy(state.board.old, detail === 'village') : undefined
  if (old) group.add(old.group)
  const budget = detail === 'village' ? 26000 : 150000 - (old?.triangles ?? 0)
  const kitchen = bakery()
  const fresh = sculpture(state.board, detail, budget, kitchen)
  kitchen.cache.clear()
  group.add(fresh.group)
  return {
    group, triangles: fresh.triangles + (old?.triangles ?? 0),
    dispose() {
      kitchen.dispose()
      old?.dispose()
      fresh.dispose()
      group.removeFromParent()
    },
  }
}
