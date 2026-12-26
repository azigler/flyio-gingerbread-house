import * as THREE from 'three'

export function createPowder() {
  const geometry = new THREE.BufferGeometry()
  const max = 240
  const positions = new Float32Array(max * 3)
  const sizes = new Float32Array(max)
  const fades = new Float32Array(max)
  const origin = new THREE.Vector3()
  const bursts: { origin: THREE.Vector3; at: number; wide: number }[] = []
  const attribute = (values: Float32Array, size: number) =>
    new THREE.BufferAttribute(values, size).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', attribute(positions, 3))
  geometry.setAttribute('particleSize', attribute(sizes, 1))
  geometry.setAttribute('fade', attribute(fades, 1))
  const pixels = { value: 400 }
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { pixels },
    vertexShader: /* glsl */ `
      uniform float pixels;
      attribute float fade, particleSize;
      varying float alpha;
      void main() {
        vec4 view = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * view;
        gl_PointSize = particleSize * pixels / max(12., -view.z);
        alpha = fade;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float alpha;
      void main() {
        float r = length(gl_PointCoord-.5);
        gl_FragColor = vec4(1.,.87,.69,alpha * (1.-smoothstep(.12,.49,r)));
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.visible = false
  points.renderOrder = 7
  return {
    points,
    puff(at: number, pos: THREE.Vector3, wide: number) {
      bursts.push({ origin: pos.clone(), at, wide })
    },
    update(time: number) {
      let used = 0
      while (bursts.length && time - bursts[0]!.at > .64) bursts.shift()
      for (const burst of bursts) {
        const age = Math.max(0, (time - burst.at) / .64)
        if (age >= 1) continue
        const fade = Math.min(1, age * 9) * (1 - age) ** 2 * .72
        for (let i = 0; i < 36 && used < max; i++, used++) {
          const theta = i * 2.39996
          const run = (.35 + ((i * 13) % 19) / 19) * Math.sqrt(age)
          const a = burst.wide * run
          origin.copy(burst.origin)
          origin.x += Math.cos(theta) * a
          origin.z += Math.sin(theta) * a
          origin.y += .24 + (1.8 + (i % 11) * .3) * age - 1.6 * age ** 2
          origin.toArray(positions, used * 3)
          sizes[used] = .35 + (i % 7) * .075 + age * .70
          fades[used] = fade * (.52 + (i % 10) * .048)
        }
      }
      points.visible = used > 0
      geometry.setDrawRange(0, used)
      if (used) {
        for (const field of ['position', 'particleSize', 'fade']) geometry.getAttribute(field).needsUpdate = true
      }
    },
    clear() {
      bursts.length = 0
      points.visible = false
    },
    resize(height: number) { pixels.value = height },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
