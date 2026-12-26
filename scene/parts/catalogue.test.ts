import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PARTS } from '../../rules/parts.ts'
import { createParts } from '../parts.ts'

test('pantry shapes', t => {
  // Texture painting is covered in the browser. Keep this registry check
  // independent of DOM and WebGL by supplying only the canvas methods used.
  const gradient = { addColorStop() {} }
  const context = {
    createRadialGradient: () => gradient,
    createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    fillRect() {},
    putImageData() {},
  }
  const document = globalThis.document
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => context }) },
  })
  try {
    const parts = createParts()
    try {
      const missing = Object.keys(PARTS).filter(name => !parts.keys.includes(name))
      t.diagnostic(`Parts using the neutral sweet (${missing.length}): ${missing.join(', ') || 'none'}`)
      assert.deepEqual(parts.missing, missing)
      assert.notEqual(parts.prototype('future candy'), parts.prototype('plain wall'))
      assert.equal(parts.prototype('future candy'), parts.prototype('another future candy'))
      assert(parts.keys.includes('plain wall'), 'the test sees the wall prototype')
      assert.equal(parts.prototype('wall'), parts.prototype('plain wall'))
      assert.equal(parts.prototype('mouse'), parts.prototype('mouse, red scarf'))
      for (const [name, rule] of Object.entries(PARTS)) {
        const meshes = parts.prototype(name)
        for (const { geometry } of meshes) {
          const positions = geometry.getAttribute('position')
          assert(Array.from(positions.array).every(Number.isFinite), `${name} geometry is finite`)
        }
        if (!missing.includes(name)) continue
        assert.notEqual(meshes, parts.prototype('plain wall'), name)
        assert.equal(meshes.length, 1, name)
        const mesh = meshes[0]
        assert(mesh)
        const { geometry } = mesh
        geometry.computeBoundingBox()
        const bounds = geometry.boundingBox
        assert(bounds)
        const footprint = [
          (bounds.max.x - bounds.min.x) * rule.size[0],
          (bounds.max.y - bounds.min.y) * rule.size[1],
          (bounds.max.z - bounds.min.z) * rule.size[2],
        ]
        assert(footprint.every(value => value > 0 && value < 1.71), `${name} is the size of a small sweet`)
        assert(Math.abs(bounds.min.y) < 1e-6, `${name} rests on its foot`)
      }
      assert.deepEqual(missing, [], 'every pantry entry has an authored shape')
    } finally {
      parts.dispose()
    }
  } finally {
    if (document === undefined) Reflect.deleteProperty(globalThis, 'document')
    else Object.defineProperty(globalThis, 'document', { configurable: true, value: document })
  }
})
