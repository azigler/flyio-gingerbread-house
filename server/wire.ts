// What goes between the page and the server. Both sides import this file.
import type { Op, State2 } from '../sculpt/types.ts'

/** Every request carries the header x-guest: a random id that the page makes once and keeps. */
export const GUEST_HEADER = 'x-guest'

/** POST /api/houses {from?: id of a village house}, and GET /api/houses/:id */
export interface HouseReply {
  id: string
  /** The number of the state of the house. It grows with each order that changes the house. */
  rev: number
  state: State2
  /** False when the money for thinking is gone: the village stays open, building stops. */
  open: boolean
  /** What Santa says when the page opens. */
  line?: string
}

/**
 * POST /api/houses/:id/say, with sound (audio/webm, audio/mp4, audio/ogg, up to 1 MB) or SayText as JSON.
 * With sound, the side is in the header x-sees. The answer is one JSON object for each line, until done.
 */
export interface SayText {
  text: string
  sees?: State2['sees']
}

/** POST /api/houses/:id/look once after done.look. A base64 JPEG, without a data URL prefix. */
export interface LookRequest {
  rev: number
  picture: string
}

export type SayLine =
  /** The words that Santa has heard. slept: seconds that the Sprite was asleep before this, when it was. */
  | { t: 'heard'; rev: number; text: string; slept?: number }
  /** The next bit of what Santa says. */
  | { t: 'say'; rev: number; text: string }
  | { t: 'part'; rev: number; op: Op }
  /** The last line, always. line: a closing sentence of Santa, about what stayed refused or what went wrong. */
  | { t: 'done'; rev: number; pieces: number; refused: number; line?: string; open: boolean; look: boolean }

/** An error before the first line has a status of 400 or more and this body. */
export interface Trouble {
  error: 'too_many' | 'too_big' | 'too_long' | 'not_found' | 'closed' | 'bad_request'
  /** Santa's own words for it. The page shows them as they are. */
  line: string
  /** Seconds until it is worth another try. */
  again?: number
}

/** POST /api/village */
export interface SetOut {
  house: string
  /** The name of the house, 40 letters at most. */
  name: string
  /** The name of the builder, 24 letters at most. */
  by: string
}

export interface VillageHouse {
  id: string
  name: string
  by: string
  /** ISO time. */
  at: string
  pieces: number
}

/** POST /api/village replies only to the person who filled in the slip. */
export interface SetOutReply extends VillageHouse {
  changed: ('name' | 'by')[]
}

/** GET /api/village?after=<id> */
export interface VillagePage {
  houses: VillageHouse[]
  /** Ask with after=<next> for more. Missing when this was all. */
  next?: string
}

/** GET /api/village/:id. */
export interface VillageOne extends VillageHouse {
  state: State2
}
