import * as THREE from 'three'
import { blob, merged, pigmented, piping, type PartTools } from './geometry.ts'

const cocoa = '#462622'
const cranberry = '#b7293b'

function scarf(x: number, y: number, z: number, sx: number, sy: number, sz: number) {
  return pigmented(new THREE.TorusGeometry(1, .15, 4, 12)
    .rotateX(Math.PI / 2).scale(sx, sy, sz).translate(x, y, z), cranberry, .15)
}

export function snowman({ register, icing }: PartTools) {
  const ball = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string) =>
    pigmented(blob(x, y, z, sx, sy, sz, 10), color, .075)
  const details = [
    ball(-.015, .235, -.01, .408, .235, .395, '#f3e7d9'),
    ball(.025, .557, .025, .31, .197, .319, '#f6ebdf'),
    ball(.015, .823, .065, .253, .175, .262, '#fff3e4'),
    scarf(.011, .69, .039, .263, .31, .277),
    pigmented(blob(.179, .614, .299, .083, .126, .054, 6).rotateZ(.06), cranberry, .15),
    pigmented(new THREE.ConeGeometry(.065, .19, 7)
      .rotateX(Math.PI / 2).rotateZ(-.16).translate(.012, .829, .373), '#eb783a', .13),
  ]
  for (const [x, y, z, radius] of [
    [-.075, .881, .281, .039], [.107, .869, .283, .035],
    [.021, .564, .337, .034], [0, .476, .315, .029],
  ] as const) {
    details.push(pigmented(blob(x, y, z, radius, radius * .63, .027, 6), cocoa, .1))
  }
  details.push(pigmented(piping([
    [-.093, .795, .295], [-.053, .773, .31], [0, .763, .312],
    [.049, .774, .316], [.101, .795, .307],
  ], .014, 0, 1, 8, 4), cocoa))
  register('snowman', { geometry: merged(details), material: icing })
}
