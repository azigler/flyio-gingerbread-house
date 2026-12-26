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
const light = { group: 'light', family: 'decoration', kind: 'light' } as const
const icing = { group: 'icings', family: 'decoration', kind: 'trim' } as const
const sweet = { group: 'sweets', family: 'decoration', kind: 'sweet' } as const
const figure = { group: 'figures', family: 'decoration', kind: 'figure', gravity: true } as const

type Entry = [name: string, size: Vec3, profile: Profile]

// Spoken names are the 48 pantry entries agreed by Lab and Studio. The worked
// house supplies its parts' sizes. The remaining sizes are pantry defaults.
const entries: Entry[] = [
  ['plain wall', [18, 16, 1], wall],
  ['gable wall', [24, 28, 1], { ...wall, kind: 'gable' }],
  ['stepped front', [24, 22, 1], { ...wall, kind: 'gable' }],
  ['pretzel logs', [18, 16, 2], wall],
  ['round tower', [8, 22, 8], { ...wall, kind: 'tower' }],
  ['leaning chimney', [3, 8, 3], { ...wall, kind: 'chimney', gravity: true }],

  // On sloped panels x runs along the ridge, y runs uphill and z is thickness.
  ['almond slices', [20, 19.09, 1], roof],
  ['ginger shingles', [20, 19.09, 1], roof],
  ['chocolate squares', [20, 19.09, 1], roof],
  ['wheat thatch', [20, 19.09, 1.5], roof],
  ['candy button tiles', [20, 19.09, 1], roof],
  ['waffle cone', [9.6, 10, 9.6], { ...roof, kind: 'cone' }],

  ['sugar window', [4, 5, 1], opening],
  ['round window', [4, 4, 1], opening],
  ['shuttered window', [5, 5, 1], opening],
  ['arched door', [5, 9, 1], { ...opening, kind: 'door' }],
  ['barn door', [10, 10, 1], { ...opening, kind: 'door' }],

  ['fairy lights', [3, 1, 1], light],
  ['sugar lantern', [2, 3, 2], { ...light, kind: 'lantern', wallMounted: true }],
  ['birthday candle', [0.8, 3, 0.8], { ...light, gravity: true }],
  ['lamp post', [1.5, 8, 1.5], { ...light, gravity: true }],
  ['hearth glow', [2, 2, 2], { ...light, interior: true }],

  ['piped shells', [5, 1, 1], { ...icing, wallMounted: true }],
  ['loops', [6, 1, 1], icing],
  ['long drips', [3, 3, 1], { ...icing, kind: 'drip', gravity: true }],
  ['deep snow', [20, 1, 20], { ...icing, kind: 'snow', soft: true }],
  ['curls', [3, 1, 1], icing],
  ['red icing', [6, 1, 1], icing],

  ['lemon gumdrop', [2, 2, 2], sweet],
  ['cherry gumdrop', [2, 2, 2], sweet],
  ['lime gumdrop', [2, 2, 2], sweet],
  ['orange gumdrop', [2, 2, 2], sweet],
  ['plum gumdrop', [2, 2, 2], sweet],
  ['peppermint', [2.5, 1, 2.5], sweet],
  ['candy cane', [3, 6, 1.5], sweet],
  ['candy buttons', [1, 0.5, 1], sweet],
  ['pretzel', [4, 1, 2], sweet],
  ['marshmallow', [4, 4, 4], sweet],
  ['cinnamon stick', [1, 9, 1], sweet],
  ['licorice twist', [1, 5, 1], sweet],
  ['chocolate pebbles', [4, 1, 8], sweet],
  ['sugar pearls', [1, 1, 1], sweet],

  ['ginger baker', [3, 6, 2], figure],
  ['mouse, red scarf', [2, 3, 2], figure],
  ['snowman', [6, 10, 6], figure],
  ['pine tree', [4, 10, 4], figure],
  ['snowy tree', [4, 10, 4], figure],
  ['pretzel fence', [8, 4, 1], { ...figure, kind: 'yard' }],
]

export const PARTS: Readonly<Record<string, Part>> = Object.freeze(Object.fromEntries(
  entries.map(([name, size, profile]) => [name, { name, size, ...profile }]),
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
