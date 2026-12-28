// Draws web/plates.svg: small plates for Santa's Pantry Book, 8 in a row, each 96 by 80.
// Run it again after a change: node web/draw-plates.ts
import { writeFileSync } from 'node:fs'
import { STUFFS, type Stuff } from '../sculpt/types.ts'

const ICE = '#fbf4e8'
const BAKED = '#8f5a37'
const EDGE = '#4a2814'
const RED = '#b3211f'
const GREEN = '#5d7f6d'

const p = (d: string, fill: string, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`
const l = (d: string, colour: string, w = 3) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const c = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const r = (x: number, y: number, w: number, h: number, fill: string, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`
/** Icing has a little shadow of its own. */
const ice = (d: string, w = 3.4, colour = ICE) => `<g transform="translate(.7 1.300)">${l(d, 'rgba(50,22,8,.45)', w)}</g>${l(d, colour, w)}`
const shadow = (w = 30, y = 72, x = 52) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="4.500" fill="#5a3a1c" opacity=".26"/>`
const pores = (x: number, y: number, w: number, h: number) =>
  Array.from({ length: 9 }, (_, i) => c(x + ((i * 37) % 97) * 0.01 * w, y + ((i * 61) % 89) * 0.0112 * h, 0.9, 'rgba(60,28,10,.4)')).join('')
/** A baked slab: the edge first, then the face. */
const slab = (d: string, fill = 'url(#bake)') => `<g transform="translate(4 -2.500)">${p(d, EDGE, `stroke="${EDGE}" stroke-width="3" stroke-linejoin="round"`)}</g>${p(d, fill, 'stroke="#6b3c20" stroke-width="2" stroke-linejoin="round"')}`
const tile = 'M20 16h52v54H20Z'
const drop = (a: string, b: string, x = 48, y = 66, s = 1) => {
  const grains = [[-12, -8], [-5, -20], [3, -25], [9, -16], [14, -7], [-9, -15], [0, -13], [6, -6], [-4, -5], [-15, -3], [11, -22], [-2, -29]]
  return `<g transform="translate(${x} ${y}) scale(${s})">${p('M-20 0C-21-17-13-33 0-33S21-17 20 0C20 4-20 4-20 0Z', a)}${p('M-13-12C-11-22-6-28 0-28c-3 6-6 10-13 16Z', b, 'opacity=".55"')}${grains.map(([x = 0, y = 0]) => c(x, y, 1.25, 'rgba(255,250,240,.85)')).join('')}</g>`
}
const chocolate = (face: string, edge: string) => shadow(34) +
  r(15, 15, 66, 51, edge, 4) + Array.from({ length: 6 }, (_, i) => {
    const x = 17 + i % 3 * 21, y = 17 + Math.floor(i / 3) * 23
    return r(x, y, 19, 20, face, 3) + l(`M${x+3} ${y+15}v-12h12`, '#fff5', 2)
  }).join('')

const DRAW: Record<Stuff, () => string> = {
  gingerbread: () => shadow() + slab(tile) + pores(24, 20, 44, 46),
  'dark gingerbread': () => shadow() + slab(tile, '#74371f') + pores(24, 20, 44, 46),
  shortbread: () => shadow() + c(50, 43, 29, '#ab6439') + c(48, 40, 29, '#efc77d') + pores(30, 21, 37, 39),
  wafer: () => shadow() + slab(tile, '#e4a959') + [24,32,40,48,56,64].map(n => l(`M${n} 19v48M23 ${n}h46`, '#b07033', 2)).join(''),
  chocolate: () => chocolate('#663724', '#411c13'),
  'white chocolate': () => chocolate('#fff0cf', '#c39861'),
  icing: () => shadow(34) + ice('M16 61Q46 70 78 60Q87 52 62 51L33 48Q10 45 28 39L62 35Q76 33 64 23L49 10', 11),
  candy: () => shadow(34) + c(27, 45, 15, GREEN) + c(63, 37, 20, RED) + c(47, 57, 14, '#e5a311') + c(21,39,4, '#fff9') + c(56,29,5,'#fff9') + c(41,51,4,'#fff9'),
  'candy glass': () => shadow() + p('M17 65L23 19L72 7L66 53Z', '#52c8ceaa', 'stroke="#18838e" stroke-width="2"') + l('M26 48L49 17M36 44L53 21', '#fff9', 4),
  gumdrop: () => shadow(36) + drop(GREEN, '#d7feab', 30, 52) + drop(RED, '#ffaaa3', 65, 50) + drop('#e9ad0c', '#fff0a8'),
  marshmallow: () => shadow(28, 68, 50) + [[24, 40], [46, 34]].map(([x = 0, y = 0]) => `<path d="M${x} ${y + 6}v18c0 7 25 7 25 0V${y + 6}Z" fill="#f3e6d8"/><ellipse cx="${x + 12.5}" cy="${y + 6}" rx="12.500" ry="5.500" fill="#fffaf1"/>`).join(''),
  licorice: () => shadow(34, 58, 50) + `<g transform="rotate(-10 48 46)">${r(10, 39, 76, 13, '#2c2023', 6.5)}${Array.from({ length: 9 }, (_, i) => l(`M${15 + i * 8} 51q1-7 6-11`, '#66535a', 2)).join('')}</g>`,
  caramel: () => shadow() + r(19, 20, 58, 46, '#9d4916', 11) + r(19, 16, 58, 42, '#da7824', 11) + l('M26 39Q24 21 42 23H64','#ffc76b', 4),
  'gold leaf': () => shadow() + p('M11 51L30 11L86 28L60 70Z','#c4820a') + p('M11 51L30 11L55 36L86 28L60 70Z','#ffc725') + p('M30 11L55 36L86 28Z','#ffeb80'),
  'sugar snow': () => shadow(36, 71, 48) + p('M10 68c2-13 12-9 17-19 6-12 18-8 23-2 7-6 17-2 19 7 8-1 16 5 17 14 0 5-76 5-76 0Z', '#fdf9f2', 'stroke="#cfd3e2" stroke-width="1.500"') + p('M14 66c14-5 28 1 40-4 10-4 20 0 28 4-12 5-56 5-68 0Z', '#dbe0ee'),
}

const W = 96
const H = 80
const cells = STUFFS.map((name, i) => {
  const draw = DRAW[name]
  if (!draw) throw new Error(`no plate for ${name}`)
  return `<g transform="translate(${(i % 8) * W} ${Math.floor(i / 8) * H})"><title>${name}</title>${draw()}</g>`
})
const defs = `<defs><linearGradient id="bake" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#a56a41"/><stop offset=".6" stop-color="${BAKED}"/><stop offset="1" stop-color="#70401f"/></linearGradient></defs>`
const rounded = (svg: string) => svg.replace(/\d+\.\d{3,}/g, (n) => String(Math.round(Number(n) * 10) / 10))
const height = H * Math.ceil(cells.length / 8)
writeFileSync(new URL('./plates.svg', import.meta.url), rounded(`<svg xmlns="http://www.w3.org/2000/svg" width="${W * 8}" height="${height}" viewBox="0 0 ${W * 8} ${height}">${defs}${cells.join('')}</svg>\n`))
