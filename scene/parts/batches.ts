import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { getPart } from '../../rules/parts.ts'
import type { Piece } from '../../rules/types.ts'
import { reduceGeometry } from './density.ts'
import type { PartMesh } from './geometry.ts'

// A landing can draw the same surfaces for the contact bake, key shadow, and
// camera. Leave room for the kitchen and the pieces still in the air.
const maxLandedSurfaces = 20
const maxLandedTriangles = 42_000
const denseTrianglesPerPart = 168
const maxPieces = 250

export function triangleCount(geometry: THREE.BufferGeometry) {
  return (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
}

type Batch = { surface: PartMesh; pieces: Piece[] }

export function createPartBatches(
  board: THREE.Group,
  prototype: (piece: Piece) => readonly PartMesh[],
  materialTint: (name?: string) => string,
) {
  const instances = new Map<PartMesh, THREE.InstancedMesh>()
  const combined = new Map<THREE.Material, THREE.Mesh<THREE.BufferGeometry, THREE.Material>>()
  const reduced = new Map<readonly PartMesh[], readonly PartMesh[]>()
  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const turn = new THREE.Quaternion()
  const tint = new THREE.Color()

  function pose(piece: Piece) {
    return matrix.compose(position.fromArray(piece.pos), turn.fromArray(piece.quat), scale.fromArray(piece.size))
  }

  function add(mesh: THREE.Mesh) {
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    board.add(mesh)
  }

  function lowerDetail(surfaces: readonly PartMesh[], piece: Piece) {
    const existing = reduced.get(surfaces)
    if (existing) return existing
    const total = surfaces.reduce((sum, surface) => sum + triangleCount(surface.geometry), 0)
    if (total <= denseTrianglesPerPart) return surfaces

    // The point of a waffle cone folds over when its corners are merged. It is
    // the top of the picture and a house has few of them, so it stays whole.
    if (getPart(piece.part)?.kind === 'cone') return surfaces
    const size = getPart(piece.part)?.size ?? piece.size
    const budget = denseTrianglesPerPart - surfaces.length * 30
    const lower = surfaces.map(surface => {
      const triangles = triangleCount(surface.geometry)
      const target = 30 + Math.floor(budget * triangles / total)
      if (triangles <= target) return surface
      return { ...surface, geometry: reduceGeometry(surface.geometry, target, size) }
    })
    reduced.set(surfaces, lower)
    return lower
  }

  function drawInstances({ surface, pieces }: Batch) {
    let mesh = instances.get(surface)
    if (!mesh) {
      mesh = new THREE.InstancedMesh(surface.geometry, surface.material, maxPieces)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      instances.set(surface, mesh)
      add(mesh)
    }
    for (const [index, piece] of pieces.entries()) {
      mesh.setMatrixAt(index, pose(piece))
      mesh.setColorAt(index, tint.set(materialTint(piece.material)))
    }
    mesh.count = pieces.length
    mesh.visible = true
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  function drawCombined(material: THREE.Material, batches: Batch[]) {
    const transformed: THREE.BufferGeometry[] = []
    for (const { surface, pieces } of batches) {
      for (const piece of pieces) {
        const source = surface.geometry
        const geometry = (source.index ? source.toNonIndexed() : source.clone()).applyMatrix4(pose(piece))
        const originalColor = material.vertexColors ? geometry.getAttribute('color') : undefined
        const color = new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3), 3)
        tint.set(materialTint(piece.material))
        for (let i = 0; i < color.count; i++) {
          color.setXYZ(i, (originalColor?.getX(i) ?? 1) * tint.r,
            (originalColor?.getY(i) ?? 1) * tint.g, (originalColor?.getZ(i) ?? 1) * tint.b)
        }
        geometry.setAttribute('color', color)
        transformed.push(geometry)
      }
    }
    const geometry = mergeGeometries(transformed)
    for (const copy of transformed) copy.dispose()
    let mesh = combined.get(material)
    if (mesh) {
      mesh.geometry.dispose()
      mesh.geometry = geometry
    } else {
      const surfaceMaterial = material.clone()
      surfaceMaterial.vertexColors = true
      mesh = new THREE.Mesh(geometry, surfaceMaterial)
      combined.set(material, mesh)
      add(mesh)
    }
    mesh.visible = true
  }

  function exceedsTriangleBudget(pieces: Iterable<Piece>) {
    let total = 0
    for (const piece of pieces) {
      for (const { geometry } of prototype(piece)) total += triangleCount(geometry)
      if (total > maxLandedTriangles) return true
    }
    return false
  }

  function update(placed: Iterable<Piece>, compact = false, dense?: boolean) {
    for (const mesh of instances.values()) {
      mesh.count = 0
      mesh.visible = false
    }
    for (const mesh of combined.values()) mesh.visible = false

    const pieces = [...placed]
    const lower = dense ?? exceedsTriangleBudget(pieces)
    const surfaceLimit = compact ? maxLandedSurfaces / 2 : maxLandedSurfaces

    const bySurface = new Map<PartMesh, Piece[]>()
    for (const piece of pieces) {
      const surfaces = prototype(piece)
      const selected = lower ? lowerDetail(surfaces, piece) : surfaces
      for (const surface of selected) {
        const bucket = bySurface.get(surface)
        if (bucket) bucket.push(piece)
        else bySurface.set(surface, [piece])
      }
    }

    if (bySurface.size <= surfaceLimit) {
      for (const [surface, members] of bySurface) drawInstances({ surface, pieces: members })
      return
    }

    const byMaterial = new Map<THREE.Material, Batch[]>()
    for (const [surface, members] of bySurface) {
      const batch = { surface, pieces: members }
      const bucket = byMaterial.get(surface.material)
      if (bucket) bucket.push(batch)
      else byMaterial.set(surface.material, [batch])
    }
    for (const [material, batches] of byMaterial) {
      const first = batches[0]
      if (!first) continue
      if (batches.length === 1) drawInstances(first)
      else drawCombined(material, batches)
    }
  }

  return {
    exceedsTriangleBudget,
    update,
    dispose() {
      for (const mesh of instances.values()) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      for (const mesh of combined.values()) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      for (const [original, lower] of reduced) {
        for (const surface of lower) if (!original.includes(surface)) surface.geometry.dispose()
      }
    },
  }
}
