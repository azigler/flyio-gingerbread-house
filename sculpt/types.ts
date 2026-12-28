// The free format as types. The words are in docs/format2.md. Frozen on 2026-12-27; a change goes through lab.
import type { Piece as OldPiece } from '../rules/types.ts'

export type Vec3 = [number, number, number]
export type Vec2 = [number, number]

export const SHAPES = [
  'box', 'cylinder', 'cone', 'pyramid', 'wedge', 'ball', 'dome', 'onion', 'ring', 'lathe', 'cutout', 'tube', 'arch',
  'gumdrop', 'candy cane', 'peppermint', 'marshmallow', 'pretzel', 'lollipop', 'star', 'cinnamon stick',
  'chocolate button', 'sugar pearl', 'snowman', 'ginger person', 'pine tree', 'window', 'door',
] as const
export type Shape = (typeof SHAPES)[number]

export const STUFFS = [
  'gingerbread', 'dark gingerbread', 'shortbread', 'wafer', 'chocolate', 'white chocolate', 'icing', 'candy',
  'candy glass', 'gumdrop', 'marshmallow', 'licorice', 'caramel', 'gold leaf', 'sugar snow',
] as const
export type Stuff = (typeof STUFFS)[number]

export const PATTERNS = ['bricks', 'shingles', 'planks', 'waffle', 'stones', 'scales'] as const
export type Pattern = (typeof PATTERNS)[number]

/** Copies of one line. One of ring, grid, along, spiral, spots; mirror goes with each of them or alone. */
export interface Many {
  ring?: number; radius?: number; arc?: number; from?: number
  grid?: Vec3; step?: Vec3
  along?: Vec3[]; count?: number
  spiral?: number; to?: number; rise?: number; turns?: number
  spots?: Vec3[]
  mirror?: 'x' | 'z' | 'xz'
  grow?: number
  rock?: number
}

/** How one thing looks, without its place. All values are clean: the reader has checked and bounded them. */
export interface Look {
  shape: Shape
  of: Stuff
  /** #rrggbb */
  color?: string
  /** 0 to 1 */
  glow?: number
  pattern?: Pattern
  piped?: boolean
  size?: Vec3
  round?: boolean
  top?: number
  sides?: number
  profile?: Vec2[]
  outline?: Vec2[]
  holes?: Vec2[][]
  smooth?: boolean
  thick?: number
  path?: Vec3[]
  end?: number
  closed?: boolean
}

interface Place {
  at: Vec3
  /** Degrees about x, y, z. */
  turn: Vec3
  /** Only for a line with use. */
  scale?: Vec3
  many?: Many
}
/** A shape in its place, or a part of one's own in its place. */
export type Body = Place & (Look | { use: string })

export type Op =
  | { op: 'add'; id: string; body: Body }
  /** One more piece of a part of one's own. It shows nothing by itself. */
  | { op: 'make'; make: string; body: Body }
  /** The new body, whole. The reader has already mixed the changed fields into the old line. */
  | { op: 'change'; id: string; body: Body }
  | { op: 'remove'; id: string }
  | { op: 'undo' }
  | { op: 'clear' }
  | { op: 'show'; id: string }

export interface Line { id: string; body: Body }

/** What stands on the board. */
export interface Board {
  /** In the order in which it was built. */
  lines: Line[]
  /** Parts of one's own by name. */
  makes: Record<string, Body[]>
  /** Pieces of a house from before the free builder. They are drawn as they were, and can only be removed. */
  old: OldPiece[]
}

export interface State2 {
  v: 2
  board: Board
  /** The boards before each of the last ten wishes, oldest first, for undo. */
  before: Board[]
  sees: 'front' | 'back' | 'left' | 'right'
}

/** One thing to draw: a look at a place. Sweets, sizes and copies are worked out; own parts are taken apart. */
export interface Thing {
  look: Look
  /** Column-major 4 by 4, as three.js reads it. It takes the shape, built with its foot at 0, 0, 0, to the board. It may mirror. */
  matrix: number[]
  /** Which copy of the line this is, from 0. The things of one copy fall together. */
  copy: number
}

export type Why = 'unreadable' | 'no_such_id' | 'no_such_part' | 'outside' | 'full' | 'nothing_to_undo'
export type Answer2 = { ok: true; op: Op; pieces: number } | { ok: false; why: Why; id?: string }

/** The limits. They keep a phone alive and the board in view; none of them is about baking. */
export const LIMITS = {
  /** Centimetres from the middle; higher than this is gone. */
  radius: 34, height: 70,
  /** What stands on the board stays within this. */
  board: 28,
  lines: 160, makeLines: 120, things: 1600, copies: 200, points: 80,
} as const
