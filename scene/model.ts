import * as T from 'three'
import { expand } from '../sculpt/index.ts'
import type { Board, Look, State2, Thing } from '../sculpt/types.ts'
import { pastry, recipe } from './finish.ts'
import { legacy } from './legacy.ts'
import { triangleCount } from './parts/batches.ts'
import { reduction } from './parts/density.ts'
import { type Layer, shape } from './shapes.ts'

type Detail = 'table' | 'village'
type Range = { start: number; end: number; position: T.BufferAttribute; rest: Float32Array }
export type Copy = { box: T.Box3; ranges: Range[]; look: Look; count: number }
type Slice = { layer: Layer; matrix: T.Matrix4; copy: Copy; cane: boolean }
type Template = { layers: Layer[]; triangles: number }
type Cache = Map<string, Template>
type Stamp = { matrix: T.Matrix4; start: number; box: T.Box3; fields: readonly T.BufferAttribute[] }
type Stamps = Map<T.BufferGeometry, Stamp[]>

const reductions = new WeakMap<T.BufferGeometry, ReturnType<typeof reduction> & { costs: number[] }>()

function smaller(source: T.BufferGeometry, share: number) {
  const saved = reductions.get(source)
  if (saved && saved.low <= share && share <= saved.high) return saved.geometry
  const costs = saved?.costs ?? []
  const result = reduction(source, share, [1, 1, 1], costs)
  reductions.set(source, { ...result, costs })
  return result.geometry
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
      const small = smaller(geometry, share)
      if (triangleCount(small) > share) {
        if (i) continue
        geometry.computeBoundingBox()
        const box = geometry.boundingBox!
        geometry = new T.OctahedronGeometry(.5).scale(...box.getSize(new T.Vector3()).toArray())
          .translate(...box.getCenter(new T.Vector3()).toArray())
      } else geometry = small
    }
    result.push({ ...layer, geometry })
    limit -= triangleCount(geometry)
    remaining -= cost
  }
  return result
}

function template(cache: Cache, look: Look, n: number, limit = Infinity, base?: Template) {
  const key = JSON.stringify([look, n, limit])
  const known = cache.get(key)
  if (known) return known
  let layers: Layer[]
  try {
    layers = base ? simplify(base.layers, limit) : shape(look, n)
  } catch {
    // A saved shape can predate the reader's checks. Skip only that stamp.
    layers = []
  }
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

function buffers(slices: Slice[], pool: ArrayBuffer[]) {
  let vertices = 0, indices = 0
  for (const { layer: { geometry: g } } of slices) {
    vertices += g.getAttribute('position').count
    indices += triangleCount(g) * 3
  }
  // Keep the last board intact while copying from it. Reuse the one before that.
  const bytes = Float32Array.BYTES_PER_ELEMENT * (24 * vertices + indices)
  const buffer = pool.length > 1 ? pool.shift() : undefined
  const data = buffer && buffer.byteLength >= bytes ? buffer : new ArrayBuffer(Math.ceil(bytes * 1.1))
  let offset = 0
  const geometry = new T.BufferGeometry()
  geometry.addEventListener('dispose', () => pool.push(data))
  function field(name: string, size: number) {
    const array = new Float32Array(data, offset, vertices * size)
    offset += array.byteLength
    const attr = new T.BufferAttribute(array, size)
    if (name !== 'rest') geometry.setAttribute(name, attr)
    return attr
  }
  const position = field('position', 3)
  const fields = [field('rest', 3), field('normal', 3), field('color', 3), field('localCm', 3),
    field('localAxis', 3), field('accent', 2), field('surface', 4)] as const
  const index = new Uint32Array(data, offset, indices)
  geometry.setIndex(new T.BufferAttribute(index, 1))
  return { geometry, position, index, fields }
}

function copyStamp(last: Stamp, fields: Stamp['fields'], start: number, count: number) {
  for (let k = 0; k < fields.length; k++) {
    const { array, itemSize } = fields[k]!
    const from = last.start * itemSize
    array.set(last.fields[k]!.array.subarray(from, from + count * itemSize), start * itemSize)
  }
  return last.box
}

function painter([rest, normal, colors, cm, axis, accent, surface]: ReturnType<typeof buffers>['fields']) {
  const p = new T.Vector3(), v = new T.Vector3(), scale = new T.Vector3()
  const transform = new T.Matrix3()
  return ({ layer, matrix, cane }: Slice, start: number) => {
    const box = new T.Box3()
    const source = layer.geometry
    const xyz = source.getAttribute('position'), normals = source.getAttribute('normal')
    const tint = source.getAttribute('color'), uv = source.getAttribute('uv')
    const { color, rough, finish, light, stamp } = recipe(layer)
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
      rest.setXYZ(j, p.x, p.y, p.z)
      normal.setXYZ(j, v.x, v.y, v.z)
      if (tint) colors.setXYZ(j, tint.getX(i), tint.getY(i), tint.getZ(i))
      else colors.setXYZ(j, color.r, color.g, color.b)
      surface.setXYZW(j, rough, finish, light, stamp)
      box.expandByPoint(p)
    }
    return box
  }
}

// One indexed mesh for opaque layers, another for glass. Bake reflection into
// winding as well as vertices. Three's instance matrices cannot reflect.
function merge(slices: Slice[], material: T.MeshStandardMaterial, previous: Stamps, next: Stamps, pool: ArrayBuffer[]) {
  const { geometry, fields, position, index } = buffers(slices, pool)
  const paint = painter(fields)
  const rest = fields[0].array as Float32Array
  let start = 0, cursor = 0
  for (const slice of slices) {
    const { layer: { geometry: source }, matrix, copy } = slice
    const vertices = source.getAttribute('position').count
    const stamps = next.get(source) ?? []
    const last = previous.get(source)?.[stamps.length]
    const box = last?.matrix.equals(matrix) ? copyStamp(last, fields, start, vertices) : paint(slice, start)
    stamps.push({ matrix, start, box, fields })
    next.set(source, stamps)
    copy.box.union(box)
    const reverse = matrix.determinant() < 0
    const indices = source.index?.array
    const count = indices?.length ?? vertices
    if (reverse) {
      for (let i = 0; i < count; i++) {
        const j = i + 2 - 2 * (i % 3)
        index[cursor++] = start + (indices?.[j] ?? j)
      }
    } else if (indices) {
      for (let i = 0; i < count; i++) index[cursor++] = start + indices[i]!
    } else {
      for (let i = 0; i < count; i++) index[cursor++] = start + i
    }
    copy.ranges.push({ start, end: start + vertices, position, rest })
    start += vertices
  }
  position.array.set(rest)
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  mesh.castShadow = !material.transparent
  mesh.frustumCulled = false
  return mesh
}

export function bakery() {
  const cache: Cache = new Map()
  const solid = pastry(false), glass = pastry(true)
  return {
    cache, solid, glass, stamps: new Map() as Stamps, opaque: [] as ArrayBuffer[], clear: [] as ArrayBuffer[],
    dispose() {
      cache.clear()
      this.stamps.clear()
      this.opaque.length = this.clear.length = 0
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
  const used = new Set<Template>()
  const batches = new Map<Template, { look: Look; n: number; copy: Copy; matrix: T.Matrix4 }[]>()
  let expected = 0, left = 0
  for (const { id, body } of board.lines) {
    const line: Copy[] = []
    copies.set(id, line)
    const byIndex = new Map<number, Copy>()
    for (const thing of expand(body, board)) {
      const { look, matrix, copy: i } = thing
      const n = segments(thing, detail, pixelsPerCm)
      const draft = template(cache, look, n)
      used.add(draft)
      if (!draft.triangles) continue
      let copy = byIndex.get(i)
      if (!copy) {
        copy = { box: new T.Box3(), ranges: [], look, count: 0 }
        byIndex.set(i, copy)
        line.push(copy)
      }
      const batch = batches.get(draft) ?? []
      batch.push({ copy, look, matrix: new T.Matrix4().fromArray(matrix), n })
      batches.set(draft, batch)
      expected += draft.triangles
      left++
    }
  }
  let triangles = 0, count = 0
  // Treat every repeat of a stamp alike, even when the last one is mirrored.
  const ratio = Math.min(1, Math.sqrt(budget / Math.max(1, expected)))
  for (const [draft, batch] of [...batches].sort(([a], [b]) => a.triangles - b.triangles)) {
    const { look, n } = batch[0]!
    const limit = Math.max(12, Math.floor((budget - triangles) / left))
    const resolution = Math.max(6, Math.round(n * ratio / 2) * 2)
    let chosen = draft
    if (draft.triangles > limit) {
      const base = template(cache, look, resolution)
      used.add(base)
      chosen = template(cache, look, resolution, limit, base)
    }
    used.add(chosen)
    left -= batch.length
    if (!chosen.triangles) continue
    count += batch.length
    triangles += chosen.triangles * batch.length
    for (const { matrix, copy } of batch) {
      copy.count++
      for (const layer of chosen.layers) {
        const bucket = layer.of === 'candy glass' ? clear : solid
        bucket.push({ layer, copy, matrix, cane: look.shape === 'candy cane' })
      }
    }
  }
  for (const [id, line] of copies) copies.set(id, line.filter(copy => copy.count))
  for (const [key, entry] of cache) if (!used.has(entry)) cache.delete(key)
  const meshes: ReturnType<typeof merge>[] = []
  const stamps: Stamps = new Map()
  if (solid.length) meshes.push(merge(solid, kitchen.solid, kitchen.stamps, stamps, kitchen.opaque))
  else kitchen.opaque.length = 0
  if (clear.length) meshes.push(merge(clear, kitchen.glass, kitchen.stamps, stamps, kitchen.clear))
  else kitchen.clear.length = 0
  kitchen.stamps = stamps
  for (const mesh of meshes) group.add(mesh)
  return {
    group, triangles, copies, count,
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
  kitchen.stamps.clear()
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
