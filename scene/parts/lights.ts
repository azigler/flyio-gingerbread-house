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
