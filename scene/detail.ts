import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js'
import type { PartMesh } from './parts.ts'

/** Cache a lighter, attribute-preserving mesh for accessories in crowded houses. */
export function createDetail() {
  const modifier = new SimplifyModifier()
  const versions = new Map<readonly PartMesh[], readonly PartMesh[]>()
  let disposed = false

  return {
    async prepare(definition: readonly PartMesh[]) {
      if (versions.has(definition)) return
      versions.set(definition, definition)
      const low = await Promise.all(definition.map(async (mesh) => {
        const { geometry } = mesh
        const vertices = geometry.getAttribute('position').count
        const corners = geometry.index?.count ?? vertices
        if (corners <= 240) return mesh
        // Thin meshes and trim keep their source normals, UVs and vertex colors.
        const ratio = Math.max(.18, 240 / corners)
        const simplified = await modifier.modify(geometry, Math.floor(vertices * (1 - ratio)))
          .catch(() => undefined)
        if (!simplified) return mesh
        if (disposed || !simplified.index?.count || simplified.index.count >= corners) {
          simplified.dispose()
          return mesh
        }
        return { ...mesh, geometry: simplified }
      }))
      if (!disposed) versions.set(definition, low)
    },
    select(definition: readonly PartMesh[]) {
      return versions.get(definition) ?? definition
    },
    dispose() {
      disposed = true
      for (const [base, low] of versions) {
        for (const [i, mesh] of low.entries()) {
          if (mesh !== base[i]) mesh.geometry.dispose()
        }
      }
      versions.clear()
    },
  }
}
