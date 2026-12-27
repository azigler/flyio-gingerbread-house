import {
  BufferGeometry, CircleGeometry, Color, CubicBezierCurve3, Float32BufferAttribute,
  Group, LatheGeometry, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial,
  TubeGeometry, Vector2, Vector3, type PerspectiveCamera,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

function paint(geometry: BufferGeometry, colorAt: (x: number, y: number, z: number) => Color): BufferGeometry {
  const positions = geometry.getAttribute('position')
  const colors = new Float32Array(positions.count * 3)
  for (let i = 0; i < positions.count; i++) {
    colorAt(positions.getX(i), positions.getY(i), positions.getZ(i)).toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function merge(sources: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(sources)
  for (const source of sources) source.dispose()
  return geometry
}

function stoneware() {
  // Profile starts under the foot, rolls over the rim, and finishes inside the cup.
  const profile = [
    [0, 0], [2.85, 0], [3.06, 0.04], [3.24, 0.16], [3.37, 0.34],
    [3.57, 0.78], [3.75, 1.55], [3.89, 2.58],
    [3.91, 2.75], [3.92, 2.78], [3.92, 2.84], [3.93, 2.87],
    [3.95, 3.10], [3.95, 3.13], [3.95, 3.21], [3.96, 3.24],
    [4.04, 4.40], [4.12, 6.1], [4.20, 7.7], [4.25, 8.62], [4.27, 8.81],
    [4.24, 8.94], [4.16, 9.01], [4.03, 8.99], [3.96, 8.87], [3.94, 8.62],
    [3.88, 7.7], [3.77, 6.1], [3.64, 4.4], [3.52, 2.5], [3.14, 1.08], [0, 1.08],
  ].map(([radius = 0, height = 0]) => new Vector2(radius, height))
  const body = new LatheGeometry(profile, 48)
  const curve = new CubicBezierCurve3(
    new Vector3(3.83, 7.35, 0), new Vector3(8.13, 8.24, 0.06),
    new Vector3(7.60, 2.48, 0.20), new Vector3(3.68, 2.52, 0.05),
  )
  const handle = new TubeGeometry(curve, 28, 0.47, 10)

  const cream = new Color('#d4a366')
  const toast = new Color('#78412b')
  const stripe = new Color('#7d4027')
  const glaze = new Color()
  paint(body, (x, y, z) => {
    const band = (y >= 2.78 && y <= 2.84) || (y >= 3.13 && y <= 3.21)
    const edge = y > 8.68 ? Math.min(1, (y - 8.68) * 3.6) : 0
    const toe = Math.max(0, 1 - y / 1.02)
    const ripple = 0.97 + 0.023 * Math.sin(x * 8.2 + z * 3.8) * Math.cos(y * 12.9 - z * 7.6)
    return glaze.copy(cream).lerp(toast, Math.max(toe, edge)).lerp(stripe, band ? 0.55 : 0).multiplyScalar(ripple)
  })
  paint(handle, (x, y, z) => glaze.copy(cream).multiplyScalar(0.91 + 0.04 * Math.sin(x + y * 0.42 + z)))
  return new Mesh(merge([body, handle]), new MeshStandardMaterial({
    vertexColors: true, roughness: 0.65, metalness: 0,
  }))
}

function cocoaSurface() {
  const surface = new CircleGeometry(3.94, 40).rotateX(-Math.PI / 2).translate(0, 8.49, 0)
  const cocoa = new Color('#5d321e')
  const meniscus = new Color('#3e2418')
  const shade = new Color()
  paint(surface, (x, _y, z) => shade.copy(cocoa).lerp(meniscus, Math.min(1, Math.hypot(x, z) / 4)))
  return new Mesh(surface, new MeshStandardMaterial({ vertexColors: true, roughness: 0.39 }))
}

function marshmallows() {
  const mounds = [
    { x: -1.54, z: 1.05, r: 0.56, y: 8.72, tilt: -0.27, turn: -0.29, color: '#fff2df' },
    { x: -0.63, z: -0.64, r: 0.65, y: 8.77, tilt: 0.24, turn: 0.39, color: '#fbeddc' },
    { x: 0.83, z: 0.56, r: 0.61, y: 8.74, tilt: -0.16, turn: 0.72, color: '#fff4ea' },
    { x: 1.75, z: -1.04, r: 0.50, y: 8.67, tilt: 0.23, turn: -0.46, color: '#f3e2cc' },
  ]
  const geometry = merge(mounds.map(({ x, z, r, y, tilt, turn, color }) => {
    const pillow = new RoundedBoxGeometry(r * 2.15, r * 1.34, r * 1.93, 1, r * 0.43)
      .rotateX(tilt).rotateY(turn).translate(x, y, z)
    const tint = new Color(color)
    return paint(pillow, () => tint)
  }))
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.90 }))
}

function clothShadow(clothY: number) {
  const material = new ShaderMaterial({
    uniforms: { tint: { value: new Color('#301308') } },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 carpet;
      void main() {
        carpet = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 carpet;
      uniform vec3 tint;
      void main() {
        float radius = length(carpet);
        float soft = .56 * exp(-5.5 * radius * radius);
        float contact = .36 * (1.0 - smoothstep(.30, .59, radius));
        float alpha = (soft + contact) * (1.0 - smoothstep(.73, 1.0, radius));
        gl_FragColor = vec4(tint, alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const geometry = new PlaneGeometry(14.4, 12.8).rotateX(-Math.PI / 2)
  const shadow = new Mesh(geometry, material)
  shadow.position.set(0.53, clothY + 0.018, -0.21)
  shadow.renderOrder = 2
  return shadow
}

function steam() {
  // Three narrow, camera-facing ribbons share a single material and draw call.
  const ribbons = (strands: number[], segments: number) =>
    merge(strands.map(strand => new PlaneGeometry(1, 1, 1, segments).translate(0, 0, strand)))
  const full = ribbons([0, 1, 2], 25)
  const light = ribbons([0, 2], 19)
  const material = new ShaderMaterial({
    uniforms: { time: { value: 0 }, vapor: { value: new Color('#fff5e8') }, extra: { value: 1 } },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      uniform float time;
      varying vec2 ribbon;
      varying float strand;
      void main() {
        ribbon = uv;
        strand = position.z;
        float rise = uv.y;
        float spread = rise * (1.0 - rise * .22);
        float phase = time * 1.8 - rise * 8.5 + strand * 2.1;
        float sway = .35 * sin(phase) + .46 * sin(phase * .64 + .85);
        vec3 spine = vec3(
          (strand - 1.0) * (.54 + 1.9 * spread) + sway * (0.60 + 2.3 * spread) - 1.1 * rise * rise,
          rise * (12.8 - strand * 1.1),
          (strand - 1.0) * .76 + spread * sin(phase + .6)
        );
        vec4 view = modelViewMatrix * vec4(spine, 1.0);
        view.x += position.x * (.57 + 2.3 * spread);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform vec3 vapor;
      uniform float extra;
      varying vec2 ribbon;
      varying float strand;
      void main() {
        float bend = .09 * sin(7.0 * ribbon.y + strand * 2.3 - time * .7);
        float middle = abs((ribbon.x - .5 + bend) * 2.0);
        float blur = pow(max(0.0, 1.0 - middle), 1.7);
        float life = smoothstep(0.0, .11, ribbon.y) * (1.0 - smoothstep(.63, 1.0, ribbon.y));
        float flow = .68 + .32 * sin(15.0 * ribbon.y - 2.2 * time + strand * 1.5);
        // Two outer wisps at 75% strength give half the original steam.
        float strength = strand == 1.0 ? extra : mix(.75, 1., extra);
        gl_FragColor = vec4(vapor, .42 * life * blur * flow * strength);
        #include <colorspace_fragment>
      }
    `,
  })
  const wisps = new Mesh(full, material)
  wisps.frustumCulled = false
  wisps.renderOrder = 4
  return { wisps, material, full, light }
}

export function createCocoa(clothY: number, sink: number) {
  const group = new Group()
  group.name = 'Hot cocoa'
  const base = -sink
  const mug = stoneware()
  mug.geometry.computeBoundingBox()
  const bounds = mug.geometry.boundingBox
  const projected = new Vector3()
  const drink = cocoaSurface()
  const sweets = marshmallows()
  const shadow = clothShadow(0)
  const { wisps, material, full, light } = steam()
  for (const mesh of [mug, drink, sweets]) mesh.position.y = base
  wisps.position.set(0.18, base + 8.55, 0)
  const meshes = [shadow, mug, drink, sweets, wisps]
  group.add(...meshes)
  return {
    group,
    textureBytes: 0,
    arrange(wide: number, landscape: boolean) {
      const size = MathUtils.lerp(landscape ? .83 : .78, 1, wide)
      // Sit beside the far right of the board so the close camera can still
      // see the handle and rim with room around them.
      const x = MathUtils.lerp(landscape ? 26 : 32, 36, wide)
      const z = MathUtils.lerp(landscape ? -25 : -17, -18, wide)
      group.position.set(x, clothY, z)
      group.scale.setScalar(size)
      group.rotation.y = MathUtils.lerp(-.36, -.14, wide)
    },
    frame(camera: PerspectiveCamera) {
      if (!bounds) return
      mug.updateWorldMatrix(true, false)
      group.visible = true
      for (const x of [bounds.min.x, bounds.max.x]) {
        for (const y of [bounds.min.y, bounds.max.y]) {
          for (const z of [bounds.min.z, bounds.max.z]) {
            projected.set(x, y, z).applyMatrix4(mug.matrixWorld).project(camera)
            if (Math.abs(projected.x) > .94 || Math.abs(projected.y) > .94 || Math.abs(projected.z) > 1) {
              group.visible = false
              return
            }
          }
        }
      }
    },
    update(timeSeconds: number, extra: number) {
      material.uniforms.time!.value = timeSeconds
      material.uniforms.extra!.value = extra
      wisps.geometry = extra === 0 ? light : full
    },
    dispose() {
      if (wisps.geometry === full) light.dispose()
      else full.dispose()
      for (const mesh of meshes) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      group.removeFromParent()
    },
  }
}
