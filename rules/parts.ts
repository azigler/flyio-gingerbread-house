import type { Vec3 } from './types.ts'

export const BOARD_RADIUS_CM = 30

export type PartGroup = 'walls' | 'roofs' | 'windows and doors' | 'light' | 'icings' | 'sweets' | 'figures'
export type PartFamily = 'structure' | 'opening' | 'decoration'
export type PartKind =
  | 'wall' | 'gable' | 'tower' | 'roof' | 'cone'
  | 'door' | 'window' | 'chimney'
  | 'snow' | 'light' | 'figure' | 'drip' | 'lantern' | 'sweet' | 'trim' | 'yard'

export interface Part {
  name: string
  look: string
  group: PartGroup
  family: PartFamily
  kind: PartKind
  /** Default [width, height, depth] in centimetres in the part's own axes. */
  size: Vec3
  gravity?: true
  wallMounted?: true
  soft?: true
  interior?: true
}

type Profile = Pick<Part, 'group' | 'family' | 'kind'> &
  Partial<Pick<Part, 'gravity' | 'wallMounted' | 'soft' | 'interior'>>

const wall = { group: 'walls', family: 'structure', kind: 'wall' } as const
const roof = { group: 'roofs', family: 'structure', kind: 'roof' } as const
const opening = { group: 'windows and doors', family: 'opening', kind: 'window', wallMounted: true } as const
const door = { ...opening, kind: 'door' } as const
const light = { group: 'light', family: 'decoration', kind: 'light' } as const
const icing = { group: 'icings', family: 'decoration', kind: 'trim' } as const
const sweet = { group: 'sweets', family: 'decoration', kind: 'sweet' } as const
const figure = { group: 'figures', family: 'decoration', kind: 'figure', gravity: true } as const

type Entry = [name: string, size: Vec3, look: string, profile: Profile]

// The worked house supplies its parts' sizes. The remaining sizes are pantry defaults.
const entries: Entry[] = [
  ['plain wall', [18, 16, 1], 'ginger brown', wall],
  ['gable wall', [24, 28, 1], 'ginger brown', { ...wall, kind: 'gable' }],
  ['stepped front', [24, 22, 1], 'ginger brown', { ...wall, kind: 'gable' }],
  ['pretzel logs', [18, 16, 2], 'toasted brown', wall],
  ['round tower', [8, 22, 8], 'ginger brown', { ...wall, kind: 'tower' }],
  ['leaning chimney', [3, 8, 3], 'brown bricks, white rim', { ...wall, kind: 'chimney', gravity: true }],

  // On sloped panels x runs along the ridge, y runs uphill and z is thickness.
  ['almond slices', [20, 19.09, 1], 'pale gold', roof],
  ['ginger shingles', [20, 19.09, 1], 'brown, white icing', roof],
  ['chocolate squares', [20, 19.09, 1], 'dark brown', roof],
  ['wheat thatch', [20, 19.09, 1.5], 'golden brown', roof],
  ['candy button tiles', [20, 19.09, 1], 'mixed colours including blue', roof],
  ['waffle cone', [9.6, 10, 9.6], 'golden brown', { ...roof, kind: 'cone' }],

  ['sugar window', [4, 5, 1], 'amber, cream frame', opening],
  ['round window', [4, 4, 1], 'amber, cream frame', opening],
  ['shuttered window', [5, 5, 1], 'amber, green shutters', opening],
  ['arched door', [5, 9, 1], 'dark green, cream trim', door],
  ['red door', [5, 9, 1], 'red, with a small wreath of white icing', door],
  ['barn door', [10, 10, 1], 'brick red', door],

  ['fairy lights', [3, 1, 1], 'red gold green blue', light],
  ['sugar lantern', [2, 3, 2], 'amber glow', { ...light, kind: 'lantern', wallMounted: true }],
  ['birthday candle', [0.8, 3, 0.8], 'cream, golden flame', { ...light, gravity: true }],
  ['lamp post', [1.5, 8, 1.5], 'brown, amber light', { ...light, gravity: true }],
  ['hearth glow', [2, 2, 2], 'orange glow', { ...light, interior: true }],

  ['piped shells', [5, 1, 1], 'creamy white', { ...icing, wallMounted: true }],
  ['loops', [6, 1, 1], 'cream', icing],
  ['long drips', [3, 3, 1], 'white', { ...icing, kind: 'drip', gravity: true }],
  ['deep snow', [20, 1, 20], 'white, hidden on board', { ...icing, kind: 'snow', soft: true }],
  ['curls', [3, 1, 1], 'creamy white', icing],
  ['red icing', [6, 1, 1], 'red', icing],

  ['lemon gumdrop', [2, 2, 2], 'yellow', sweet],
  ['cherry gumdrop', [2, 2, 2], 'red', sweet],
  ['lime gumdrop', [2, 2, 2], 'green', sweet],
  ['orange gumdrop', [2, 2, 2], 'orange', sweet],
  ['plum gumdrop', [2, 2, 2], 'purple', sweet],
  ['peppermint', [2.5, 1, 2.5], 'red and white swirl', sweet],
  ['candy cane', [3, 6, 1.5], 'red and white stripes', sweet],
  ['candy buttons', [1, 0.5, 1], 'red', sweet],
  ['pretzel', [4, 1, 2], 'toasty brown', sweet],
  ['marshmallow', [4, 4, 4], 'creamy white', sweet],
  ['cinnamon stick', [1, 9, 1], 'warm brown', sweet],
  ['licorice twist', [1, 5, 1], 'dark purple', sweet],
  ['chocolate pebbles', [4, 1, 8], 'dark brown', sweet],
  ['sugar pearls', [1, 1, 1], 'pearly white', sweet],

  ['ginger baker', [3, 6, 2], 'brown, red buttons', figure],
  ['mouse, red scarf', [2, 3, 2], 'brown, red scarf', figure],
  ['snowman', [6, 10, 6], 'white, red scarf', figure],
  ['pine tree', [4, 10, 4], 'green', figure],
  ['snowy tree', [4, 10, 4], 'green with white snow', figure],
  ['pretzel fence', [8, 4, 1], 'brown', { ...figure, kind: 'yard' }],
]

export const PARTS: Readonly<Record<string, Part>> = Object.freeze(Object.fromEntries(
  entries.map(([name, size, look, profile]) => [name, { name, size, look, ...profile }]),
))

const aliases = new Map([
  ['wall', 'plain wall'],
  ['roof slope', 'ginger shingles'],
  ['chocolate tiles', 'chocolate squares'],
  ['piped edge', 'piped shells'],
  ['icicle drip', 'long drips'],
  ['icicle drips', 'long drips'],
  ['mouse', 'mouse, red scarf'],
  ['mouse with a red scarf', 'mouse, red scarf'],
  ['mouse red scarf', 'mouse, red scarf'],
  ['gumdrop lemon', 'lemon gumdrop'],
  ['gumdrop cherry', 'cherry gumdrop'],
  ['gumdrop lime', 'lime gumdrop'],
  ['gumdrop orange', 'orange gumdrop'],
  ['gumdrop plum', 'plum gumdrop'],
])

export function getPart(name: string): Part | undefined {
  const key = name.toLowerCase().trim().replace(/\s+/g, ' ').replace(/,\s*/g, ', ')
  const canonical = aliases.get(key.replace(/,/g, '')) ?? key
  return Object.hasOwn(PARTS, canonical) ? PARTS[canonical] : undefined
}
