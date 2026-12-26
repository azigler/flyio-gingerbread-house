import * as THREE from 'three'
import { blob, box, merged, pigmented, piping, type PartTools } from './geometry.ts'

const chocolate = '#593330'
const caramel = '#b97848'
const amber = '#f3a74f'

function lanternCore(y: number, size: number) {
  return pigmented(new THREE.CylinderGeometry(.326 * size, .255 * size, .48 * size, 4)
    .rotateY(Math.PI / 4).translate(0, y, 0), amber)
}

function lanternFrame(y: number, size: number) {
  const frame = [
    pigmented(new THREE.CylinderGeometry(.13 * size, .43 * size, .155 * size, 4)
      .rotateY(Math.PI / 4).translate(0, y + .308 * size, 0), chocolate, .13),
    pigmented(box(0, y + .254 * size, 0, .65 * size, .064 * size, .65 * size), caramel, .12),
    pigmented(box(0, y - .245 * size, 0, .535 * size, .058 * size, .535 * size), chocolate, .16),
  ]
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      frame.push(pigmented(new THREE.CylinderGeometry(.043 * size, .033 * size, .5 * size, 4)
        .rotateZ(-x * .105).rotateX(z * .105).translate(x * .205 * size, y, z * .205 * size), chocolate, .12))
    }
  }
  return frame
}

export function group1Lights({ register, icing, glow }: PartTools) {
  const cord = pigmented(piping([
    [-.483, .685, -.039], [-.24, .531, .018], [0, .442, .074], [.25, .534, -.01], [.48, .655, -.027],
  ], .036, 0, 1.8, 12, 4), '#435845', .08)
  const bulbs = [
    [-.36, .476, -.001, '#ef806c'],
    [-.115, .292, .079, '#fdbb60'],
    [.126, .291, .065, '#a1d994'],
    [.359, .47, -.02, '#8fdce8'],
  ] as const
  register('fairy lights', { geometry: cord, material: icing }, {
    geometry: merged(bulbs.map(([x, y, z, color]) =>
      pigmented(blob(x, y, z, .081, .196, .172, 6), color, .07))),
    material: glow,
  })

  register('sugar lantern', {
    geometry: merged([
      ...lanternFrame(.436, 1.15),
      pigmented(new THREE.TorusGeometry(.119, .034, 5, 8).translate(0, .882, -.02), chocolate, .12),
      pigmented(box(0, .133, -.01, .26, .1, .26), caramel, .15),
    ]), material: icing,
  }, { geometry: lanternCore(.436, 1.15), material: glow })
}

interface FlameClock { value: number }

class FlameMaterial extends THREE.MeshStandardMaterial {
  clock: FlameClock = { value: 0 }

  constructor() {
    super({ color: '#fff0ce', emissive: '#ff9a2b', emissiveIntensity: 1.7, vertexColors: true, roughness: .58 })
  }

  override copy(source: this) {
    super.copy(source)
    this.clock = source.clock
    return this
  }

  override onBeforeCompile(shader: Parameters<THREE.MeshStandardMaterial['onBeforeCompile']>[0]) {
    shader.uniforms.flameTime = this.clock
    shader.vertexShader = 'uniform float flameTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float tip = smoothstep(.77, .99, position.y);
      transformed.x += tip * (.16 * sin(8.7 * flameTime) + .06 * cos(16.2 * flameTime));
      transformed.z += tip * .10 * cos(7.3 * flameTime);
      transformed.y += tip * .035 * sin(12.8 * flameTime);`,
    )
  }
}

export function group2Lights({ register, icing, glow }: PartTools) {
  register('lamp post', {
    geometry: merged([
      pigmented(new THREE.CylinderGeometry(.32, .5, .073, 8).translate(0, .0365, 0), chocolate, .10),
      pigmented(new THREE.CylinderGeometry(.113, .157, .69, 7).translate(0, .385, 0), chocolate, .16),
      pigmented(new THREE.CylinderGeometry(.198, .171, .055, 8).translate(0, .65, 0), caramel, .11),
      ...lanternFrame(.815, .375).map(mesh => mesh.scale(2.45, 1, 2.45)),
    ]), material: icing,
  }, { geometry: lanternCore(.815, .375).scale(2.45, 1, 2.45), material: glow })

  const wax = pigmented(new THREE.CylinderGeometry(.46, .43, .73, 12).translate(0, .365, 0),
    (x, y, z) => (Math.atan2(z, x) * 2.55 + y * 8) % 1 > .35 ? '#c54e65' : '#f9dbad', .10)
  const wick = pigmented(new THREE.CylinderGeometry(.055, .069, .084, 5).translate(0, .753, 0), chocolate)
  const flame = new FlameMaterial()
  const drop = new THREE.LatheGeometry([
    [0, .765], [.12, .777], [.206, .824], [.172, .877], [.082, .93], [0, .988],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 10)
  register('birthday candle', { geometry: merged([wax, wick]), material: icing }, {
    geometry: pigmented(drop, (_x, y) => y < .806 ? '#ed8d2d' : '#ffe8a6'), material: flame,
  })
  return flame
}

export function hearthGlow({ register, icing, glow }: PartTools) {
  const coal = [
    pigmented(blob(-.25, .17, .15, .24, .17, .2, 7), '#604038', .23),
    pigmented(blob(.23, .14, -.04, .25, .14, .23, 7), '#573936', .20),
    pigmented(blob(-.07, .18, -.22, .25, .18, .23, 7), '#735145', .24),
  ]
  const tongues = [
    pigmented(blob(-.2, .36, 0, .139, .3, .136, 7).rotateZ(.15), '#e17d38', .12),
    pigmented(blob(.04, .538, .018, .163, .425, .191, 8).rotateZ(-.12), '#efab48', .12),
    pigmented(blob(.222, .34, .092, .122, .265, .122, 6).rotateZ(-.18), '#ec8d37', .12),
  ]
  register('hearth glow', { geometry: merged(coal), material: icing }, {
    geometry: merged(tongues), material: glow,
  })
}
