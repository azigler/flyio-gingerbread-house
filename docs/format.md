# The format

Santa sends orders to the server. The server applies the building rules and sends the results to the browser to draw.
The types are in `rules/types.ts`, `scene/types.ts` and `server/wire.ts`. A worked house is in `rules/example-house.json`.

## The rules live apart from the picture
The server runs `rules/` to calculate the 3D positions. The kitchen draws what it says.
A browser of a stranger never decides what stands on the board.

## Orders
A list is read in order. `on` may name a part from earlier in the same list.

| Order | What it does |
| --- | --- |
| `add` | `id, part, on` with optional `face, at, turn, size` |
| `row` | many of one part, or of a list of parts in turn: `id, part, on, along`, and `count` or `gap` |
| `change` | `id` and the fields that change. It may swap the part itself. The id stays. Children that no longer fit can move or go |
| `remove` | `id`. What stood on it goes too |
| `undo` | takes back the last wish that changed the house |
| `clear` | empties the board. If pieces went, `undo` restores the house as it was before that wish |
| `show` | `id`: turn the board so that the person sees this part |

- The rules also accept `material` on `add`, `row` and `change`. The agent's order reader drops that field.
- **id**: the agent gives it, in words: `front-window-left`. It matches `^[a-z0-9.-]{1,40}$`. The name `board` is reserved. Row pieces start at `.1` and the suffix counts toward the 40 characters.
- **Centimetres and degrees.** On the board `at` is [left-right, front-back] from the middle, and the front is negative.
  On a side or roof slope it is [across, up] from the middle of the lower edge. On a round side, across follows the curve.
  On a flat top it is [across, back] from the middle.
- **turn** goes clockwise: seen from above on the board (0 looks at the person, 90 looks left), seen from outside on a face.
- **size** is one factor, or [wide, high, deep].
- **wish** is the number of the thing that the person said. One wish may need more than one list. `undo` takes back a wish, not a list.
- **text** is reserved for piped icing. The rules return `not_yet` for one line of up to 24 Unicode code points and `bad_order` for longer or multiline text.

## Answers
One answer for each order, in the same order.
- `placed` gives the pieces with their real place in the world, the pieces that moved and the ids that went.
  A row can land in part. Its `refused` list names the failures.
- `refused` gives a reason in `why` and a sentence in `line`. It may name a related part in `by` or suggest a correction in `nearest`.
  To retry, copy the fields from `nearest` over the same order before the house changes.

Walls and roofs snap to fit where possible. The rules set the corner, the pitch, the ridge and the overhang, and the answer gives the real numbers.
When a parent changes, its children follow it. If a child no longer fits, the rules can try a correction within 2 cm of its new place.
A child that still cannot fit appears in `gone`. An order that needs a missing parent gets `no_parent`.

## The world
Centimetres. x goes right, y goes up, z comes towards the person. The middle of the top of the board is 0, 0, 0; so `at: [x, b]` on the board is x, 0, -b.
The place of a piece is the middle of its foot. In a piece's own axes x is wide, y is high, z is deep, and it looks along +z.
Its turn in the world is a quaternion [x, y, z, w].

## Limits
250 pieces for one house; a row counts by its pieces. A saved house begins with `v: 1`, so that an old one still opens after a change.
