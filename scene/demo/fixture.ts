import workedHouse from '../../rules/example-house.json' with { type: 'json' }
import type { Answer, Face, Piece, Quat, Side, Vec3 } from '../../rules/types.ts'
import { detailSize } from './stand-in-sizes.ts'
import type { DetailName } from './stand-in-sizes.ts'

const facingFront: Quat = [0, 0, 0, 1]
const facingLeft: Quat = [0, -0.7071068, 0, 0.7071068]
const facingRight: Quat = [0, 0.7071068, 0, 0.7071068]

type Detail = [
  id: string, part: DetailName, on: string, face: Face, pos: Vec3,
  quat?: Quat, side?: Side,
]

function placed([id, part, on, face, pos, quat = facingFront, side = 'front']: Detail): Answer {
  const piece: Piece = { id, part, on, face, pos, quat, size: detailSize(part), side }
  return { status: 'placed', op: 'add', id, pieces: [piece], moved: [], gone: [] }
}

const house: Detail[] = [
  ['front-door', 'arched door', 'front', 'front', [0, 0, 9.5]],
  ['front-window-left', 'sugar window', 'front', 'front', [-7, 6, 9.5]],
  ['front-window-right', 'sugar window', 'front', 'front', [7, 6, 9.5]],
  ['gable-window', 'sugar window', 'front', 'front', [0, 18, 9.5]],
  ['left-window', 'sugar window', 'left', 'front', [-12.5, 6, 2.5], facingLeft, 'left'],
  ['right-window', 'sugar window', 'right', 'front', [12.5, 6, 2.5], facingRight, 'right'],
  ['chimney', 'leaning chimney', 'right-roof', 'top', [5, 22.9, -3.5]],

  ['shells-left', 'piped shells', 'front', 'front', [-7, 4.9, 10]],
  ['shells-right', 'piped shells', 'front', 'front', [7, 4.9, 10]],
  ['shells-left-wall', 'piped shells', 'left', 'front', [-13, 4.9, 2.5], facingLeft],
  ['shells-right-wall', 'piped shells', 'right', 'front', [13, 4.9, 2.5], facingRight],

  ['left-drips-front', 'long drips', 'left-roof', 'back', [-13.82, 11.64, 7.7], facingLeft],
  ['left-drips-middle', 'long drips', 'left-roof', 'back', [-13.82, 11.64, 1.5], facingLeft],
  ['left-drips-back', 'long drips', 'left-roof', 'back', [-13.82, 11.64, -4.9], facingLeft],
  ['right-drips-front', 'long drips', 'right-roof', 'back', [13.82, 11.64, 7.7], facingRight],
  ['right-drips-middle', 'long drips', 'right-roof', 'back', [13.82, 11.64, 1.5], facingRight],
  ['right-drips-back', 'long drips', 'right-roof', 'back', [13.82, 11.64, -4.9], facingRight],

  ['ridge-lemon-front', 'lemon gumdrop', 'left-roof', 'top', [0, 28, 8.4]],
  ['ridge-cherry-front', 'cherry gumdrop', 'left-roof', 'top', [0, 28, 5.6]],
  ['ridge-lime-front', 'lime gumdrop', 'left-roof', 'top', [0, 28, 2.8]],
  ['ridge-plum', 'plum gumdrop', 'left-roof', 'top', [0, 28, 0]],
  ['ridge-lemon-back', 'lemon gumdrop', 'left-roof', 'top', [0, 28, -2.8]],
  ['ridge-cherry-back', 'cherry gumdrop', 'left-roof', 'top', [0, 28, -5.6]],
  ['ridge-lime-back', 'lime gumdrop', 'left-roof', 'top', [0, 28, -8.4]],
]

const garden: Detail[] = [
  ['cane-door-left', 'candy cane', 'board', 'top', [-4.5, 0, 10.8]],
  ['cane-door-right', 'candy cane', 'board', 'top', [4.5, 0, 10.8]],
  ['cane-garden-left', 'candy cane', 'board', 'top', [-12.9, 0, 12.3]],
  ['cane-garden-right', 'candy cane', 'board', 'top', [12.9, 0, 12.3]],
  ['tree-left', 'snowy tree', 'board', 'top', [-17.4, 0, 8.5]],
  ['tree-right', 'snowy tree', 'board', 'top', [17.4, 0, 8.5]],
  ['garden-lemon', 'lemon gumdrop', 'board', 'top', [-11.2, 0, 15.3]],
  ['garden-plum', 'plum gumdrop', 'board', 'top', [11.2, 0, 15.3]],
  ['baker-left', 'ginger baker', 'board', 'top', [-5.5, 0, 15.5], [0, 0.21644, 0, 0.97630]],
  ['baker-right', 'ginger baker', 'board', 'top', [5.5, 0, 17.2], [0, -0.13053, 0, 0.99144]],
]

// The worked house supplies the two gables, two walls and two sloped panels.
// Each detail above is a hand-authored answer with its final world pose.
export const answers: Answer[] = [
  ...(workedHouse.answers.slice(0, 6) as Answer[]),
  ...house.map(placed),
  { status: 'refused', op: 'add', id: 'cane-roof', why: 'wrong_roof', by: 'right-roof' },
  ...garden.map(placed),
]
