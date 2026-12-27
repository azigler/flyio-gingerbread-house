// How a part looks in a simple drawing: for the painted houses of the village, and for the stand-in kitchen.
export type Kind = 'slab' | 'gable' | 'tube' | 'cone' | 'ball' | 'pane' | 'round' | 'door' | 'snowman' | 'figure' | 'post' | 'fence' | 'mound'
export interface Look {
  kind: Kind
  colour: string
  /** The line around it, usually icing. */
  trim?: string
}

export const BAKED = '#86583a'
export const ICING = '#fbf4e8'
const GLOW = '#ffb347'

const LOOKS: Record<string, Look> = {
  'plain wall': { kind: 'slab', colour: '#8f5a37' },
  'gable wall': { kind: 'gable', colour: '#8f5a37' },
  'stepped front': { kind: 'gable', colour: '#875233' },
  'pretzel logs': { kind: 'slab', colour: '#9a5426' },
  'round tower': { kind: 'tube', colour: '#8f5a37' },
  'leaning chimney': { kind: 'slab', colour: '#5d3422', trim: ICING },
  'almond slices': { kind: 'slab', colour: '#e3c79b', trim: ICING },
  'ginger shingles': { kind: 'slab', colour: '#6f3f24', trim: ICING },
  'chocolate squares': { kind: 'slab', colour: '#3f2318', trim: ICING },
  'wheat thatch': { kind: 'slab', colour: '#cf9b45', trim: ICING },
  'candy button tiles': { kind: 'slab', colour: '#c2463c', trim: ICING },
  'waffle cone': { kind: 'cone', colour: '#dba155' },
  'sugar window': { kind: 'pane', colour: GLOW, trim: ICING },
  'round window': { kind: 'round', colour: GLOW, trim: ICING },
  'shuttered window': { kind: 'pane', colour: GLOW, trim: '#5d7f6d' },
  'arched door': { kind: 'door', colour: '#5d7f6d', trim: ICING },
  'red door': { kind: 'door', colour: '#b32a24', trim: ICING },
  'barn door': { kind: 'pane', colour: '#6b2d1d', trim: ICING },
  'fairy lights': { kind: 'ball', colour: '#ffe9a8' },
  'sugar lantern': { kind: 'ball', colour: GLOW },
  'birthday candle': { kind: 'post', colour: '#d8333a' },
  'lamp post': { kind: 'post', colour: '#d8333a' },
  'hearth glow': { kind: 'door', colour: '#ff9a2e', trim: ICING },
  'piped shells': { kind: 'ball', colour: ICING },
  loops: { kind: 'ball', colour: ICING },
  'long drips': { kind: 'ball', colour: ICING },
  'deep snow': { kind: 'mound', colour: '#f4f1ee' },
  curls: { kind: 'ball', colour: ICING },
  'red icing': { kind: 'ball', colour: '#a3121d' },
  'lemon gumdrop': { kind: 'ball', colour: '#f0b712' },
  'cherry gumdrop': { kind: 'ball', colour: '#b80d18' },
  'lime gumdrop': { kind: 'ball', colour: '#5f9d1c' },
  'orange gumdrop': { kind: 'ball', colour: '#e2620f' },
  'plum gumdrop': { kind: 'ball', colour: '#5a1c55' },
  peppermint: { kind: 'round', colour: '#d8333a', trim: ICING },
  'candy cane': { kind: 'post', colour: '#d8333a' },
  'candy buttons': { kind: 'ball', colour: '#e2620f' },
  pretzel: { kind: 'ball', colour: '#8a4a1e' },
  marshmallow: { kind: 'ball', colour: '#fbf4e8' },
  'cinnamon stick': { kind: 'slab', colour: '#8a4a1e' },
  'licorice twist': { kind: 'slab', colour: '#241a1c' },
  'chocolate pebbles': { kind: 'ball', colour: '#4a2a1c' },
  'sugar pearls': { kind: 'ball', colour: '#f3d9dc' },
  'ginger baker': { kind: 'figure', colour: '#8f5a37' },
  'mouse, red scarf': { kind: 'figure', colour: '#a08a78' },
  snowman: { kind: 'snowman', colour: '#fbf8f2' },
  'pine tree': { kind: 'cone', colour: '#3c7044' },
  'snowy tree': { kind: 'cone', colour: '#a9c7b2' },
  'pretzel fence': { kind: 'fence', colour: '#8a4a1e' },
}

export function lookOf(part: string, material?: string): Look {
  const look = LOOKS[part] ?? { kind: 'ball', colour: ICING }
  if (material && /red/.test(material)) return { ...look, colour: '#a3121d' }
  return look
}
