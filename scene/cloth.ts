import * as THREE from 'three'
import { randomStream } from './room.ts'

const size = 256
const cream = [247, 220, 183]
const red = [154, 27, 29]

export function createClothMaterial() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.createImageData(size, size)
  const rng = randomStream(8061)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = x < size / 2 ? cream : red
      const weft = y < size / 2 ? cream : red
      const warpAbove = ((x >> 1) + (y >> 1)) % 2 === 0
      const warpWeight = warpAbove ? .64 : .36
      const thread = warpAbove ? Math.cos(x * Math.PI / 2) : Math.cos(y * Math.PI / 2)
      const fleck = thread * 5 + (rng() - .5) * 14
      const offset = (y * size + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        pixels.data[offset + channel] = THREE.MathUtils.lerp(weft[channel]!, warp[channel]!, warpWeight) + fleck
      }
      pixels.data[offset + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)

  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = 4
  map.repeat.set(34, 24)

  const material = new THREE.MeshStandardMaterial({ map, roughness: .96 })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying float clothDepth;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\nclothDepth = uv.y;',
    )
    shader.fragmentShader = 'varying float clothDepth;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight *= mix(1., .19, smoothstep(.84, 1., clothDepth));\n#include <opaque_fragment>',
    )
  }
  return material
}
