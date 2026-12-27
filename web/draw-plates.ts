// Draws web/plates.svg: small plates for Santa's Pantry Book, 8 in a row, each 96 by 80.
// Run it again after a change: node web/draw-plates.ts
import { writeFileSync } from 'node:fs'
import { PARTS } from './pantry.ts'

const ICE = '#fbf4e8'
const BAKED = '#8f5a37'
const EDGE = '#4a2814'
const INK = '#2b2118'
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
const wall = shadow(32) + slab(tile) + pores(24, 20, 44, 46)
const door = (panel: string, boards: string, seams: string, wreath = '') =>
  wall + p('M33 69V42a13 13 0 0 1 26 0v27Z', panel) + l(boards, seams, 1.4)
  + ice('M33 69V42a13 13 0 0 1 26 0v27', 4) + c(54, 53, 1.9, '#e3bd6c') + wreath
const slope = 'M26 20h50l-8 46H16Z'
const roof = (inside: string, fill: string) => shadow(34, 70, 50) + slab(slope, fill) + `<g clip-path="url(#slope)">${inside}</g>`
const rows = (n: number, one: (x: number, y: number, i: number, k: number) => string) => {
  let out = ''
  for (let i = 0; i < n; i++) for (let k = -1; k < 9; k++) out += one(20 + k * 7.6 - i * 1.3 + (i % 2) * 3.8, 21 + i * (46 / n), i, k)
  return out
}
const pane = (d: string, cross: string) => `<g>${p(d, 'url(#glow)')}${l(cross, ICE, 1.8)}${ice(`${d}`, 3.6)}</g>`
const drop = (a: string, b: string, x = 48, y = 66, s = 1) => {
  const grains = [[-12, -8], [-5, -20], [3, -25], [9, -16], [14, -7], [-9, -15], [0, -13], [6, -6], [-4, -5], [-15, -3], [11, -22], [-2, -29]]
  return `<g transform="translate(${x} ${y}) scale(${s})">${p('M-20 0C-21-17-13-33 0-33S21-17 20 0C20 4-20 4-20 0Z', a)}${p('M-13-12C-11-22-6-28 0-28c-3 6-6 10-13 16Z', b, 'opacity=".55"')}${grains.map(([x = 0, y = 0]) => c(x, y, 1.25, 'rgba(255,250,240,.85)')).join('')}</g>`
}
const cane = (d: string, w = 7) => l(d, '#d9cbb8', w + 1.4) + l(d, ICE, w) + `<path d="${d}" fill="none" stroke="${RED}" stroke-width="${w}" stroke-dasharray="4.500 5.500"/>`
const tree = (a: string, b: string, snow: boolean) =>
  shadow(20, 73, 50) +
  r(45, 64, 6, 9, '#5b371f') +
  [[66, 21, 24], [53, 17, 22], [41, 13, 20], [30, 9, 18]].map(([y = 0, w = 0, h = 0], i) => p(`M48 ${y - h}L${48 + w} ${y}Q${48 + w / 2} ${y + 5} 48 ${y + 2}T${48 - w} ${y}Z`, i % 2 ? a : b) + (snow ? l(`M${48 - w + 2} ${y - 1}Q${48 - w / 2} ${y - 4} ${48 - w / 3} ${y - h / 1.6}`, ICE, 3.4) : '')).join('') +
  c(48, 11, 2.4, snow ? ICE : '#f0b712')
const eyes = (x: number, y: number, gap = 5) => c(x - gap, y, 1.5, INK) + c(x + gap, y, 1.5, INK)
const pretzel = (x: number, y: number, s: number, w = 6) =>
  `<g transform="translate(${x} ${y}) scale(${s})">${l('M-13 16C2 8 14-2 14-12c0-10-14-9-14 1 0-10-14-11-14-1 0 10 12 20 27 28', '#6d3614', w + 1.4)}${l('M-13 16C2 8 14-2 14-12c0-10-14-9-14 1 0-10-14-11-14-1 0 10 12 20 27 28', '#a5612c', w - 0.8)}${[[-13, -9], [11, -16], [5, 5], [-6, 7], [13, -6], [-7, -17]].map(([a = 0, b = 0]) => c(a, b, 1.2, ICE)).join('')}</g>`

const DRAW: Record<string, () => string> = {
  'plain wall': () => wall,
  'gable wall': () => shadow(30) + slab('M22 36 48 9l26 27v34H22Z') + pores(27, 32, 42, 34),
  'stepped front': () => shadow(30) + slab('M22 70V40h7V29h8V18h22v11h8v11h7v30Z') + pores(28, 34, 40, 34),
  'pretzel logs': () => shadow(36) + [0, 1, 2, 3, 4].map((i) => `<rect x="12" y="${18 + i * 10.5}" width="72" height="10" rx="5" fill="#a5612c" stroke="#5e2f12" stroke-width="1.500"/>` + c(17, 23 + i * 10.5, 2.6, '#d99a58') + c(79, 23 + i * 10.5, 2.6, '#d99a58') + [30, 44, 60].map((x) => c(x + i * 2, 22 + i * 10.5, 1, ICE)).join('')).join(''),
  'round tower': () => shadow(24) + p('M30 18v50c0 6 36 6 36 0V18Z', 'url(#tube)') + `<ellipse cx="48" cy="18" rx="18" ry="5" fill="${EDGE}"/>` + p('M43 44v-9a5 5 0 0 1 10 0v9Z', 'url(#glow)') + ice('M43 44v-9a5 5 0 0 1 10 0v9Z', 2),
  'leaning chimney': () => `${shadow(18, 73, 46)}<g transform="rotate(9 46 70)">${[0, 1, 2, 3, 4].map((i) => [0, 1].map((k) => `<rect x="${33 + k * 14 - (i % 2) * 2}" y="${60 - i * 9.6}" width="13" height="8.600" rx="2.500" fill="${(i + k) % 2 ? '#6a3a22' : '#54301f'}"/>`).join('')).join('')}${p('M27 21c0-9 38-9 38 0 0 5-3 3-4 7-1 5-4 4-5-1-1-3-3-3-4 1-1 8-5 7-6 0-1-4-3-3-4 1s-5 4-5-1c-1-4-10-1-10-7Z', ICE)}</g>`,
  'almond slices': () => roof(rows(6, (x, y) => `<ellipse cx="${x}" cy="${y + 4}" rx="4" ry="6" fill="#ecd3a8" stroke="#b98f57" stroke-width="1"/>`), '#d9b680'),
  'ginger shingles': () => roof(rows(6, (x, y) => `<path d="M${x - 3.8} ${y}h7.600v5a3.800 3.800 0 0 1-7.600 0Z" fill="#8a4f2b" stroke="#4a2411" stroke-width="1.100"/>`), '#6f3f24'),
  'chocolate squares': () => roof(rows(5, (x, y) => `<rect x="${x - 3.4}" y="${y + 0.5}" width="6.800" height="8" rx="1" fill="#54301f"/><path d="M${x - 3} ${y + 7.6}v-6.800h6" fill="none" stroke="#8a5a3e" stroke-width="1"/>`), '#2f1a11'),
  'wheat thatch': () => roof(Array.from({ length: 60 }, (_, i) => l(`M${14 + ((i * 29) % 66)} ${20 + (i % 4) * 11}l${-2 + (i % 3)} 13`, i % 2 ? '#e6bd66' : '#a8762c', 1.6)).join(''), '#cf9b45'),
  'candy button tiles': () => roof(rows(5, (x, y, i, k) => c(x, y + 4.5, 3, ['#e2b11a', '#b3211f', '#5f9d1c', '#e2620f', '#5a1c55', ICE][(i * 2 + k + 6) % 6] ?? ICE)), '#6b3a20'),
  'waffle cone': () => shadow(22) + `<g>${p('M48 8 70 66c-6 7-38 7-44 0Z', '#dba155', 'stroke="#a06a28" stroke-width="2" stroke-linejoin="round"')}${l('M44 20 66 56M40 31l22 36M35 44l16 26M30 56l9 13M52 20 30 56M56 31 34 68M61 43 45 70M66 55l-9 14', '#a06a28', 1.4)}</g>`,
  'sugar window': () => wall + pane('M33 28h26v28H33Z', 'M46 28v28M33 42h26') + ice('M30 58h32M36 59v3M46 59v5M56 59v3', 3.6),
  'round window': () => wall + pane('M46 28a14.500 14.500 0 1 1-.1 0Z', 'M46 28v29M31.500 42.500h29'),
  'shuttered window': () => wall + r(23, 28, 9, 28, GREEN, 1.5) + r(60, 28, 9, 28, GREEN, 1.5) + l('M25.500 34h4M25.500 40h4M25.500 46h4M62.500 34h4M62.500 40h4M62.500 46h4', '#40594c', 1.6) + pane('M35 28h22v28H35Z', 'M46 28v28M35 42h22'),
  'arched door': () => door(GREEN, 'M41.500 32v37M50.500 32v37', '#40594c'),
  'red door': () => door('#b32a24', 'M39.500 32v37M46 31v38M52.500 32v37', '#7c1a1b', ice('M46 36a4.500 4.500 0 1 1 0 9a4.500 4.500 0 1 1 0-9', 2.4)),
  'barn door': () => shadow(30) + slab('M22 14h50v56H22Z', '#7a3220') + ice('M26 18h42v48H26ZM26 18l42 48M68 18 26 66', 3.2),
  'fairy lights': () => wall + l('M18 24q14 16 28 4t28 4', '#2f4a3c', 1.6) + [[22, 28], [29, 32], [37, 32], [45, 29], [53, 27], [61, 30], [68, 32]].map(([x = 0, y = 0]) => c(x, y + 2, 6, 'rgba(255,205,110,.35)') + c(x, y + 2, 2.6, '#fff0bd')).join(''),
  'sugar lantern': () => shadow(18) + l('M48 8a5 5 0 1 1-.1 0', '#3f2318', 2.4) + p('M32 28 48 16l16 12Z', '#3f2318') + r(35, 28, 26, 34, 'url(#glow)') + l('M36 28v34M44 28v34M52 28v34M60 28v34', '#3f2318', 2.4) + r(31, 61, 34, 7, '#3f2318', 2),
  'birthday candle': () => shadow(13) + c(48, 14, 11, 'rgba(255,190,90,.35)') + p('M48 5c5 7 5 13 0 14-5-1-5-7 0-14Z', '#ffb629') + l('M48 18v6', INK, 1.4) + cane('M48 70V25', 8) + p('M37 72c0-6 22-6 22 0Z', ICE),
  'lamp post': () => shadow(16, 73, 44) + cane('M42 71V22a10 10 0 0 1 20 0', 6) + c(62, 34, 14, 'rgba(255,190,90,.35)') + c(62, 34, 8, 'url(#glow)') + p('M54 29a8 8 0 0 1 16 0Z', '#3f2318'),
  'hearth glow': () => wall + p('M31 69V48a15 15 0 0 1 30 0v21Z', 'url(#hearth)') + ice('M31 69V48a15 15 0 0 1 30 0v21', 4),
  'piped shells': () => wall + [27, 41, 55].map((y) => [27, 35, 43, 51, 59, 66].map((x) => `<ellipse cx="${x + 0.7}" cy="${y + 1.6}" rx="5" ry="4" fill="rgba(50,22,8,.45)"/><ellipse cx="${x}" cy="${y}" rx="5" ry="4" fill="${ICE}" stroke="#dccdb6" stroke-width=".8"/>`).join('')).join(''),
  loops: () => wall + [27, 41, 55].map((y) => ice(`M23 ${y}q6 11 11.500 0t11.500 0 11.500 0 11.500 0`, 3)).join(''),
  'long drips': () => wall + p('M18 14h56v9c-2 4-4 2-5 0-1 14-5 14-6 0-2-4-4-3-5 1-1 21-6 21-7 0-1-5-3-4-4 0-1 12-5 12-6 0-1-4-3-4-4 0-1 26-6 26-7 0-1-5-3-3-4 0-1 10-8 7-8-10Z', ICE, 'stroke="#dccdb6" stroke-width="1"'),
  'deep snow': () => shadow(36, 71, 48) + p('M10 68c2-13 12-9 17-19 6-12 18-8 23-2 7-6 17-2 19 7 8-1 16 5 17 14 0 5-76 5-76 0Z', '#fdf9f2', 'stroke="#cfd3e2" stroke-width="1.500"') + p('M14 66c14-5 28 1 40-4 10-4 20 0 28 4-12 5-56 5-68 0Z', '#dbe0ee'),
  curls: () => wall + ice('M34 30c-8 0-8 12 1 11 7-1 6-9 0-8M58 30c8 0 8 12-1 11-7-1-6-9 0-8M34 62c-8 0-8-12 1-11 7 1 6 9 0 8M58 62c8 0 8-12-1-11-7 1-6 9 0 8', 3),
  'red icing': () => wall + ice('M24 30h44', 7, RED) + ice('M24 47h44', 7, RED) + l('M27 28.500h16M27 45.500h16', 'rgba(255,220,210,.6)', 1.6),
  'lemon gumdrop': () => shadow(22, 69) + drop('#e9ad0c', '#fff0a8'),
  'cherry gumdrop': () => shadow(22, 69) + drop('#b80d18', '#ff9a9a'),
  'lime gumdrop': () => shadow(22, 69) + drop('#5f9d1c', '#d4f39a'),
  'orange gumdrop': () => shadow(22, 69) + drop('#e2620f', '#ffcf9a'),
  'plum gumdrop': () => shadow(22, 69) + drop('#6a2464', '#d9a0d3'),
  peppermint: () => shadow(24, 70) + c(48, 40, 27, '#d9cbb8') + c(48, 40, 26, ICE) + Array.from({ length: 6 }, (_, i) => `<path d="M48 40Q${48 + 17} ${40 - 14} ${48 + 25.5} ${40 - 4}A26 26 0 0 1 ${48 + 22.5} ${40 + 13}Q${48 + 12} ${40 - 2} 48 40Z" fill="${RED}" transform="rotate(${i * 60} 48 40)"/>`).join('') + l('M33 24q6-6 14-6.500', 'rgba(255,255,255,.7)', 3),
  'candy cane': () => shadow(14, 73, 46) + cane('M42 71V24a11 11 0 0 1 22 0v5', 8),
  'candy buttons': () => shadow(30, 66, 48) + [[30, 56, RED], [47, 60, '#5f9d1c'], [64, 57, '#e2620f'], [39, 45, '#e2b11a'], [56, 44, '#5a1c55']].map(([x, y, f]) => `<ellipse cx="${x}" cy="${y}" rx="11" ry="7.500" fill="${f}"/><path d="M${Number(x) - 6} ${Number(y) - 2}q4-4 9-3" stroke="rgba(255,255,255,.6)" stroke-width="2" fill="none" stroke-linecap="round"/>`).join(''),
  pretzel: () => shadow(24, 72, 48) + pretzel(48, 45, 1.55, 6),
  marshmallow: () => shadow(28, 68, 50) + [[24, 40], [46, 34]].map(([x = 0, y = 0]) => `<path d="M${x} ${y + 6}v18c0 7 25 7 25 0V${y + 6}Z" fill="#f3e6d8"/><ellipse cx="${x + 12.5}" cy="${y + 6}" rx="12.500" ry="5.500" fill="#fffaf1"/>`).join(''),
  'cinnamon stick': () => shadow(32, 66, 50) + [[34, 0], [45, 2], [56, -2]].map(([y = 0, x = 0]) => `<g transform="rotate(-6 48 ${y})"><rect x="${15 + x}" y="${y - 5}" width="66" height="10" rx="4" fill="#9a552a" stroke="#5e2f12" stroke-width="1.400"/>${l(`M${22 + x} ${y - 1}h50M${26 + x} ${y + 2}h36`, '#6d3614', 1)}<path d="M${80 + x} ${y - 4}a4 4 0 1 1-3 6" fill="none" stroke="#5e2f12" stroke-width="1.600"/></g>`).join(''),
  'licorice twist': () => shadow(34, 58, 50) + `<g transform="rotate(-10 48 46)">${r(10, 39, 76, 13, '#2c2023', 6.5)}${Array.from({ length: 9 }, (_, i) => l(`M${15 + i * 8} 51q1-7 6-11`, '#66535a', 2)).join('')}</g>`,
  'chocolate pebbles': () => shadow(30, 66, 48) + [[28, 57, '#5b3524'], [44, 61, '#7a5a44'], [61, 58, '#4a2a1c'], [36, 47, '#8a6a52'], [53, 47, '#5b3524'], [70, 49, '#6d4a35']].map(([x, y, f]) => `<ellipse cx="${x}" cy="${y}" rx="9.500" ry="7" fill="${f}"/><path d="M${Number(x) - 5} ${Number(y) - 2}q3-3.500 8-3" stroke="rgba(255,240,220,.45)" stroke-width="1.700" fill="none" stroke-linecap="round"/>`).join(''),
  'sugar pearls': () => shadow(30, 66, 48) + Array.from({ length: 19 }, (_, i) => { const row = i < 8 ? 0 : i < 14 ? 1 : 2; const k = i - [0, 8, 14][row]!; return c(23 + k * 7.4 + row * 5, 60 - row * 7.5, 4.6, ['#f3d9dc', '#e9f0e4', '#fffaf1', '#dfe6f2'][i % 4]!) + c(21.8 + k * 7.4 + row * 5, 58.6 - row * 7.5, 1.3, '#fff') }).join(''),
  'ginger baker': () => shadow(18, 74, 50) + p('M48 6c8 0 13 6 13 12 0 5-2 7-4 9l15 2c7 1 7 11 0 11l-12 1 7 24c2 8-9 11-12 4l-7-15-7 15c-3 7-14 4-12-4l7-24-12-1c-7 0-7-10 0-11l15-2c-2-2-4-4-4-9 0-6 5-12 13-12Z', 'url(#bake)', 'stroke="#4a2814" stroke-width="2"') + eyes(48, 16) + l('M43 21q5 4 10 0', ICE, 1.6) + c(48, 35, 2, RED) + c(48, 43, 2, RED) + ice('M25 32v6M71 32v6M33 66l8 3M63 66l-8 3', 2.2),
  'mouse, red scarf': () => shadow(20, 72, 50) + l('M60 66c16 4 20-6 15-12', '#c08f84', 2.4) + c(38, 17, 8, '#94806f') + c(58, 17, 8, '#94806f') + c(38, 17, 4.6, '#dcb0a4') + c(58, 17, 4.6, '#dcb0a4') + `<ellipse cx="48" cy="56" rx="15" ry="16" fill="#a08a78"/><ellipse cx="48" cy="60" rx="8" ry="10" fill="#cdbba9"/><ellipse cx="48" cy="29" rx="13" ry="11.500" fill="#a99381"/>` + eyes(48, 27, 5.5) + c(48, 34, 2, '#3a2320') + p('M35 39q13 7 26 0l1 6q-14 7-28 0Z', RED) + p('M55 44l7 1 2 13-7 1Z', '#8f1815'),
  snowman: () => shadow(20, 73, 50) + c(48, 57, 15.5, '#fdf9f2') + c(48, 37, 11, '#fdf9f2') + c(48, 23, 8, '#fdf9f2') + '<path d="M62 50a15.500 15.500 0 0 1-22 20c14 2 24-6 22-20ZM58 32a11 11 0 0 1-13 15c10 1 15-6 13-15Z" fill="#cfd6e8"/>' + r(37, 14, 22, 3.4, INK, 1) + r(41, 3, 14, 12, INK, 1.5) + r(41, 11, 14, 3, RED) + eyes(48, 21, 3) + p('M48 23l9 2.500-9 1.500Z', '#e2620f') + p('M39 29q9 5 18 0v4q-9 5-18 0Z', RED) + c(48, 40, 1.4, INK) + c(48, 52, 1.6, INK) + c(48, 60, 1.6, INK) + l('M37 38 25 30M59 38l12-8', '#5b371f', 2),
  'pine tree': () => tree('#3c7044', '#2f5a39', false),
  'snowy tree': () => tree('#6f9a80', '#55826a', true),
  'pretzel fence': () => shadow(40, 66, 48) + [0, 1, 2, 3].map((i) => pretzel(16 + i * 21.500, 50, 0.72, 6)).join(''),
}

const W = 96
const H = 80
const cells = PARTS.map((name, i) => {
  const draw = DRAW[name]
  if (!draw) throw new Error(`no plate for ${name}`)
  return `<g transform="translate(${(i % 8) * W} ${Math.floor(i / 8) * H})"><title>${name}</title>${draw()}</g>`
})
const defs = `<defs><linearGradient id="bake" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#a56a41"/><stop offset=".6" stop-color="${BAKED}"/><stop offset="1" stop-color="#70401f"/></linearGradient><linearGradient id="tube"><stop offset="0" stop-color="#a56a41"/><stop offset=".5" stop-color="${BAKED}"/><stop offset="1" stop-color="#5a3018"/></linearGradient><radialGradient id="glow"><stop offset="0" stop-color="#fff0b8"/><stop offset="1" stop-color="#ffb23e"/></radialGradient><radialGradient id="hearth" cy=".95"><stop offset="0" stop-color="#fff0a8"/><stop offset=".5" stop-color="#ff9a2e"/><stop offset="1" stop-color="#8a2a0c"/></radialGradient><clipPath id="slope"><path d="${slope}"/></clipPath></defs>`
const rounded = (svg: string) => svg.replace(/\d+\.\d{3,}/g, (n) => String(Math.round(Number(n) * 10) / 10))
const height = H * Math.ceil(cells.length / 8)
writeFileSync(new URL('./plates.svg', import.meta.url), rounded(`<svg xmlns="http://www.w3.org/2000/svg" width="${W * 8}" height="${height}" viewBox="0 0 ${W * 8} ${height}">${defs}${cells.join('')}</svg>\n`))
