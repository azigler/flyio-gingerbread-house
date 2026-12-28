import * as THREE from 'three'
import { blob, merged, type PartTools, pigmented, piping } from './geometry.ts'

const cocoa = '#462622'
const cranberry = '#b7293b'

function scarf(x: number, y: number, z: number, sx: number, sy: number, sz: number) {
  return pigmented(new THREE.TorusGeometry(1, .15, 4, 12)
    .rotateX(Math.PI / 2).scale(sx, sy, sz).translate(x, y, z), cranberry, .15)
}

export function snowman({ register, icing }: Pick<PartTools, 'register' | 'icing'>) {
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

export function mouse({ register, icing }: PartTools) {
  const fur = '#a5806c'
  const details = [
    pigmented(blob(-.025, .287, -.083, .32, .286, .344), fur, .14),
    pigmented(blob(.018, .589, .145, .267, .222, .273), '#bc9985', .13),
    pigmented(blob(.022, .533, .32, .147, .11, .146, 7), '#eed3bc', .1),
    pigmented(blob(.029, .566, .448, .071, .045, .045, 6), '#773e49', .11),
    scarf(-.01, .405, .036, .24, .24, .25),
    pigmented(blob(.172, .321, .251, .056, .129, .062, 6), cranberry, .14),
    pigmented(piping([
      [-.18, .15, -.276], [-.305, .105, -.37], [-.419, .131, -.316],
      [-.46, .198, -.186], [-.423, .242, -.079],
    ], .043, 0, 1, 10, 5), '#c1847d', .1),
    pigmented(piping([
      [-.062, .5, .435], [-.025, .483, .452], [.025, .48, .461], [.083, .492, .438],
    ], .017, 0, 1, 7, 4), cocoa),
  ]
  for (const side of [-1, 1]) {
    const x = side * .206
    const y = side === -1 ? .813 : .793
    details.push(
      pigmented(blob(x, y, .09, .166, .139, .109, 8), fur, .1),
      pigmented(blob(x, y, .154, .113, .097, .051, 7), '#e1a5a0', .08),
      pigmented(blob(side * .113, .657, .37, .047, .034, .044, 6), cocoa),
      pigmented(blob(side * .18, .074, .121, .107, .074, .16, 6), '#b68e7b', .1),
    )
  }
  register('mouse, red scarf', { geometry: merged(details), material: icing })
}
