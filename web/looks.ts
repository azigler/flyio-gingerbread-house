// Base pigments from scene/parts. The cut-outs use the midtone of each baked surface.
export type Kind =
  | 'slab'
  | 'gable'
  | 'tube'
  | 'cone'
  | 'chimney'
  | 'pane'
  | 'round'
  | 'door'
  | 'post'
  | 'lights'
  | 'lantern'
  | 'candle'
  | 'fire'
  | 'piping'
  | 'mound'
  | 'shells'
  | 'drop'
  | 'ball'
  | 'tablet'
  | 'cane'
  | 'knot'
  | 'pillow'
  | 'stick'
  | 'stones'
  | 'mouse'
  | 'figure'
  | 'snowman'
  | 'tree'
  | 'fence'

export interface Look {
  kind: Kind
  colour: string
  trim?: string
}

export const BAKED = '#b86a3c'
export const ICING = '#fffdf7'
const cream = '#f3ddbd'

const LOOKS: Record<string, Look> = {
  'plain wall': { kind: 'slab', colour: BAKED },
  'gable wall': { kind: 'gable', colour: BAKED },
  'stepped front': { kind: 'gable', colour: '#b97146' },
  'pretzel logs': { kind: 'slab', colour: '#ab5028' },
  'round tower': { kind: 'tube', colour: '#a45d36' },
  'leaning chimney': { kind: 'chimney', colour: '#975137' },
  'almond slices': { kind: 'slab', colour: '#f0d1a2', trim: ICING },
  'ginger shingles': { kind: 'slab', colour: '#be794c', trim: ICING },
  'chocolate squares': { kind: 'slab', colour: '#522a23', trim: ICING },
  'wheat thatch': { kind: 'slab', colour: '#d29851', trim: ICING },
  'candy button tiles': { kind: 'slab', colour: '#b0754f', trim: ICING },
  'waffle cone': { kind: 'cone', colour: '#e2ad62' },
  'sugar window': { kind: 'pane', colour: '#ffcf79', trim: '#f6dac6' },
  'round window': { kind: 'round', colour: '#fed685', trim: cream },
  'shuttered window': { kind: 'pane', colour: '#f5a95a', trim: cream },
  'arched door': { kind: 'door', colour: '#466355', trim: '#f7e6d2' },
  'red door': { kind: 'door', colour: '#b32a24', trim: '#f7e6d2' },
  'barn door': { kind: 'door', colour: '#a83936', trim: cream },
  'fairy lights': { kind: 'lights', colour: '#435845' },
  'sugar lantern': { kind: 'lantern', colour: '#f3a74f' },
  'birthday candle': { kind: 'candle', colour: '#c54e65' },
  'lamp post': { kind: 'post', colour: '#f3a74f' },
  'hearth glow': { kind: 'fire', colour: '#efab48' },
  'piped shells': { kind: 'shells', colour: '#f9e9d4' },
  loops: { kind: 'piping', colour: '#ffe4bc' },
  'long drips': { kind: 'piping', colour: '#fff0dc' },
  'deep snow': { kind: 'mound', colour: '#f1f4fa' },
  curls: { kind: 'piping', colour: '#f9e9d4' },
  'red icing': { kind: 'piping', colour: '#dc2636' },
  'lemon gumdrop': { kind: 'drop', colour: '#ecb727' },
  'cherry gumdrop': { kind: 'drop', colour: '#ce3f49' },
  'lime gumdrop': { kind: 'drop', colour: '#8fb74c' },
  'orange gumdrop': { kind: 'drop', colour: '#ed813b' },
  'plum gumdrop': { kind: 'drop', colour: '#a3659c' },
  peppermint: { kind: 'tablet', colour: '#fff3dc' },
  'candy cane': { kind: 'cane', colour: '#a92331' },
  'candy buttons': { kind: 'tablet', colour: '#db5656' },
  pretzel: { kind: 'knot', colour: '#a45b34' },
  marshmallow: { kind: 'pillow', colour: '#fff2e1' },
  'cinnamon stick': { kind: 'stick', colour: '#a15e37' },
  'licorice twist': { kind: 'stick', colour: '#51253d' },
  'chocolate pebbles': { kind: 'stones', colour: '#65392f' },
  'sugar pearls': { kind: 'ball', colour: '#e8d4df' },
  'ginger baker': { kind: 'figure', colour: BAKED },
  'mouse, red scarf': { kind: 'mouse', colour: '#a5806c' },
  snowman: { kind: 'snowman', colour: '#f3e7d9' },
  'pine tree': { kind: 'tree', colour: '#537d49' },
  'snowy tree': { kind: 'tree', colour: '#eee9de' },
  'pretzel fence': { kind: 'fence', colour: '#a45b34' },
}

const tints = new Map([
  ['red icing', '#ee5761'],
  ['pink icing', '#ff91ae'],
  ['green icing', '#96c78c'],
  ['chocolate', '#935e49'],
  ['white chocolate', '#ffe4bd'],
])

// The kitchen multiplies the pigment by the material, including custom swatches.
export function tinted(colour: string, material?: string): string {
  if (!material) return colour
  const key = material.trim().toLowerCase()
  const tint = tints.get(key) ?? key
  if (!/^#[0-9a-f]{6}$/.test(tint)) return colour
  return `#${[1, 3, 5]
    .map((i) => {
      const channel = (hex: string) => parseInt(hex.slice(i, i + 2), 16)
      return Math.round((channel(colour) * channel(tint)) / 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}

export function lookOf(part: string, material?: string): Look {
  const look = (Object.hasOwn(LOOKS, part) ? LOOKS[part] : undefined) ?? {
    kind: 'pillow',
    colour: '#c5a58b',
  }
  return material ? { ...look, colour: tinted(look.colour, material) } : look
}
