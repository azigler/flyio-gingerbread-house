import * as THREE from 'three'
import { BOARD_RADIUS_CM } from '../rules/parts.ts'

export const CONTACT_LAYER = 2
const size = 256

/** Sample the nearest underside in board coordinates, then soften the result. */
export function createContact(board: THREE.Group, surface: THREE.BufferGeometry) {
  const shadow = new THREE.WebGLRenderTarget(size, size)
  const scratch = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false })
  const radius = BOARD_RADIUS_CM
  const camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, .1, 100)
  camera.position.set(0, -10, 0)
  camera.up.set(0, 0, 1)
  camera.lookAt(0, 0, 0)
  camera.layers.set(CONTACT_LAYER)
  board.add(camera)

  const depth = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying float height;
      void main() {
        vec4 p = vec4(position, 1.);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        vec4 view = modelViewMatrix * p;
        height = max(0., -view.z - 10.);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float height;
      void main() {
        float stain = .62 * exp(-height * .47) + .19 * exp(-height * .12);
        gl_FragColor = vec4(stain, 0., 0., 1.);
      }
    `,
  })
  const blur = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { image: { value: shadow.texture }, direction: { value: new THREE.Vector2() } },
    vertexShader: /* glsl */ `
      varying vec2 tex;
      void main() { tex = uv; gl_Position = vec4(position.xy, 0., 1.); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 tex;
      uniform sampler2D image;
      uniform vec2 direction;
      void main() {
        float a = .32 * texture2D(image, tex).r;
        a += .235 * (texture2D(image, tex + direction).r + texture2D(image, tex - direction).r);
        a += .105 * (texture2D(image, tex + 2.*direction).r + texture2D(image, tex - 2.*direction).r);
        gl_FragColor = vec4(a,0.,0.,1.);
      }
    `,
  })
  const screen = new THREE.PlaneGeometry(2, 2)
  const blurWorld = new THREE.Scene()
  const quad = new THREE.Mesh(screen, blur)
  quad.frustumCulled = false
  blurWorld.add(quad)
  const blurCamera = new THREE.Camera()
  const composite = new THREE.ShaderMaterial({
    depthWrite: false, transparent: true, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { image: { value: shadow.texture }, diameter: { value: 2 * radius } },
    vertexShader: /* glsl */ `
      varying vec2 mapUv;
      uniform float diameter;
      void main() {
        mapUv = position.xz / diameter + .5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 mapUv;
      uniform sampler2D image;
      void main() {
        float a = texture2D(image, mapUv).r;
        gl_FragColor = vec4(.14,.11,.13,a * .84);
        #include <colorspace_fragment>
      }
    `,
  })
  const imprint = new THREE.Mesh(surface, composite)
  imprint.renderOrder = 1
  imprint.visible = false
  board.add(imprint)

  return {
    redraw(world: THREE.Scene, renderer: THREE.WebGLRenderer, filled: boolean) {
      imprint.visible = filled
      if (!filled) return
      const override = world.overrideMaterial
      const shadows = renderer.shadowMap.enabled
      renderer.shadowMap.enabled = false
      world.overrideMaterial = depth
      renderer.setRenderTarget(shadow)
      renderer.render(world, camera)
      world.overrideMaterial = override
      const uniforms = blur.uniforms
      uniforms.image!.value = shadow.texture
      uniforms.direction!.value.set(1.5 / size, 0)
      renderer.setRenderTarget(scratch)
      renderer.render(blurWorld, blurCamera)
      uniforms.image!.value = scratch.texture
      uniforms.direction!.value.set(0, 1.5 / size)
      renderer.setRenderTarget(shadow)
      renderer.render(blurWorld, blurCamera)
      renderer.setRenderTarget(null)
      renderer.shadowMap.enabled = shadows
    },
    dispose() {
      imprint.removeFromParent()
      camera.removeFromParent()
      shadow.dispose()
      scratch.dispose()
      composite.dispose()
      depth.dispose()
      blur.dispose()
      screen.dispose()
    },
    textureBytes: 2 * size ** 2 * 4,
  }
}
