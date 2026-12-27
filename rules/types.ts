// The agreed format as types. The words are in docs/format.md.

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]
export type Size = number | Vec3
export type Face = 'top' | 'front' | 'back' | 'left' | 'right'
export type Side = 'front' | 'back' | 'left' | 'right'
/** Two points are [across, up] on a face, or [left-right, front-back] on the board. */
export type Along = 'ridge' | 'eave' | 'edge' | 'lower edge' | 'gable edge'
  | 'upper edge' | 'arch' | 'top' | Side | [Vec2, Vec2]

export interface Fields {
  part?: string
  material?: string
  /** 'board' or the id of a part. */
  on?: string
  face?: Face
  at?: Vec2
  turn?: number
  size?: Size
  text?: string
}

export type Order =
  | ({ op: 'add'; id: string; part: string; on: string } & Fields)
  | {
      op: 'row'
      id: string
      part: string | string[]
      material?: string
      on: string
      face?: Face
      along: Along
      count?: number
      gap?: number
      turn?: number
      size?: Size
    }
  | ({ op: 'change'; id: string } & Fields)
  | { op: 'remove'; id: string }
  | { op: 'undo' }
  | { op: 'clear' }
  | { op: 'show'; id: string }

/** One thing that stands on the board, with its real place. */
export interface Piece {
  id: string
  /** The id of the row that made it, when a row did. */
  row?: string
  part: string
  material?: string
  on: string
  face: Face
  pos: Vec3
  quat: Quat
  size: Vec3
  side: Side
}

export type Why =
  | 'off_board'
  | 'through'
  | 'floating'
  | 'too_big'
  | 'no_such_part'
  | 'wrong_roof'
  | 'id_taken'
  | 'no_parent'
  | 'no_such_id'
  | 'not_yet'
  | 'full'
  | 'bad_order'

export interface Refusal {
  status: 'refused'
  op: Order['op'] | '?'
  id?: string
  why: Why
  /** The id of the part in the way. */
  by?: string
  /** Put these fields into the same order and it is placed. */
  nearest?: Pick<Fields, 'at' | 'turn' | 'size' | 'face'>
  /** A short fallback for when the agent cannot send a closing line. */
  line: string
}

export type PlacementNote = { part: string; why: 'limit' | 'room' | 'unchanged' }

export type Answer =
  | {
      status: 'placed'
      op: Order['op']
      /** The id of the order. undo and clear have none. */
      id?: string
      /** New pieces, or pieces that look different now. They fall into place. */
      pieces: Piece[]
      /** Pieces that this order pushed to another place. They slide. */
      moved: Piece[]
      /** Ids that are no longer there. */
      gone: string[]
      /** Individual orders that could not land in a partially placed row. */
      refused?: Refusal[]
      note?: PlacementNote
    }
  | Refusal

export interface State {
  v: 1
  /** The wishes in order, so that undo works after a load. */
  wishes: {
    wish: number
    orders: Order[]
    seesBefore?: Side
    /** Initial orders restored under the rules that produced a legacy save. */
    legacyOrders?: number
    /** End of the prefix restored with the placement rules before the small-house fit. */
    previousFitOrders?: number
    /** End of the prefix that used flat faces on towers and cones. */
    flatRoundOrders?: number
    /** End of the prefix fitted by the foot alone on a gable. */
    looseGableOrders?: number
  }[]
  /** Placements for drawing. Load reconstructs the house and undo from its wishes. */
  pieces: Piece[]
  /** The side that the person sees now. */
  sees: Side
}

export interface StopAnswer {
  landed: string[]
  discarded: string[]
}

export interface House {
  /** Never throws. An order that makes no sense is refused with bad_order. */
  apply(list: unknown[], wish: number): Answer[]
  undo(): Answer
  clear(wish: number): Answer
  stop(): StopAnswer
  show(id: string): Answer
  load(saved: State): State
  state(): State
  /** The page tells which side the person has turned to. */
  look(side: Side): void
}

/** rules/index.ts exports this. A saved state opens the house again, with its undo. */
export type OpenHouse = (saved?: State) => House
