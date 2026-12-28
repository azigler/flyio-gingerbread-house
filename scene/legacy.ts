// Keep the original pastry, aliases, roof seams and tower icing for saved houses.
import * as T from 'three'
import { getPart } from '../rules/parts.ts'
import type { Piece } from '../rules/types.ts'
import { isBoardSnow } from './drifts.ts'
import { houseBounds } from './framing.ts'
import { createPiping, isTowerIcing } from './icing.ts'
import { finishPastry } from './materials.ts'
import { createParts } from './parts.ts'
import { createPartBatches, triangleCount } from './parts/batches.ts'

const tints = new Map([
  ['red icing', '#ee5761'], ['pink icing', '#ff91ae'], ['green icing', '#96c78c'],
  ['chocolate', '#935e49'], ['white chocolate', '#ffe4bd'], ['royal icing', '#ffffff'],
])

export function materialTint(name?: string) {
  const label = name?.trim().toLowerCase() ?? ''
  return tints.get(label) ?? (/^#[0-9a-f]{6}$/.test(label) ? label : '#ffffff')
}

export function legacy(pieces: Piece[], village: boolean) {
  const group = new T.Group()
  const parts = finishPastry(createParts())
  const byId = new Map(pieces.map(p => [p.id, p]))
  const piping = createPiping(group, parts.royalIcing, name => parts.prototype(name, false)[0]?.geometry)
  function definition(piece: Piece) {
    const kind = getPart(piece.part)?.kind
    const parent = byId.get(piece.on)
    if (piece.part === 'red icing' && piece.face === 'top') return parts.redOnTop
    if (kind === 'drip' && parent && getPart(parent.part)?.kind === 'roof' && piece.face === 'top') return parts.dripOnRoof
    return parts.prototype(piece.part, kind === 'cone')
  }
  const batches = createPartBatches(group, definition, materialTint)
  batches.update(pieces.filter(p => (village || !isBoardSnow(p)) && !isTowerIcing(p, byId)), village, village || undefined)
  piping.refresh(byId)
  let triangles = 0
  group.traverseVisible(mesh => {
    if (mesh instanceof T.Mesh) triangles += triangleCount(mesh.geometry) * (mesh instanceof T.InstancedMesh ? mesh.count : 1)
  })
  return {
    group, triangles, bounds: houseBounds(pieces, definition), textureBytes: parts.textureBytes,
    update: parts.update,
    dispose() {
      group.removeFromParent()
      batches.dispose()
      piping.dispose()
      parts.dispose()
    },
  }
}
