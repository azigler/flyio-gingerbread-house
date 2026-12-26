# The format

Agreed between the agent (lab) and the kitchen (studio) before the contest, written down here on December 26, 2026.
The types are in `rules/types.ts`, `scene/types.ts` and `server/wire.ts`. A worked house is in `rules/example-house.json`.

## The rules live apart from the picture
`rules/` is a plain module with no 3D in it: numbers in, answer out. The server runs it. The kitchen draws what it says.
A browser of a stranger never decides what stands on the board.

## Orders
A list is read in order. `on` may name a part from earlier in the same list.

| Order | What it does |
| --- | --- |
| `add` | `id, part, on, face, at, turn, size`, and if wanted `material` |
| `row` | many of one part, or of a list of parts in turn: `id, part, on, along`, and `count` or `gap` |
| `change` | `id` and the fields that change. It may swap the part itself. The id and the children stay |
| `remove` | `id`. What stood on it goes too |
| `undo` | takes back the last wish that changed the house |
| `clear` | an empty board. It is a wish, so `undo` brings the house back |
| `show` | `id`: turn the board so that the person sees this part |

- **id**: the agent gives it, in words: `front-window-left`. It matches `^[a-z0-9.-]{1,40}$`. A row names its pieces: `ridge-gumdrops.3`.
- **Centimetres and degrees.** On the board `at` is [left-right, front-back] from the middle, and the front is negative.
  On a face of a part it is [across, up] from the middle of the lower edge.
- **turn** goes clockwise: seen from above on the board (0 looks at the person, 90 looks left), seen from outside on a face.
- **size** is one factor, or [wide, high, deep].
- **wish** is the number of the thing that the person said. One wish may need more than one list. `undo` takes back a wish, not a list.
- **text** is kept free for piped icing: one line, 24 letters at most. For now the answer is `not_yet`.

## Answers
One answer for each order, in the same order.
- `placed`: the pieces with their real place in the world. The good parts of a list always land.
- `refused`: one word for why, the part that is in the way, and the nearest place that works. That place is taken when it is sent again as it is.
- Each answer names the pieces that moved and the ids that went.

Walls and roofs snap: a wall on the board or a roof on walls is never refused because its numbers miss a little. The rules set the corner,
the pitch, the ridge and the overhang, and the answer gives the real numbers.
A part that has lost its place moves by 2 cm at most, or it goes and the answer names it.
A child of a refused parent is refused with `no_parent`. Nothing ever hangs in the air.

## The world
Centimetres. x goes right, y goes up, z comes towards the person. The middle of the top of the board is 0, 0, 0; so `at: [x, b]` on the board is x, 0, -b.
The place of a piece is the middle of its foot. In a piece's own axes x is wide, y is high, z is deep, and it looks along +z.
Its turn in the world is a quaternion [x, y, z, w].

## Limits
250 pieces for one house; a row counts by its pieces. A saved house begins with `v: 1`, so that an old one still opens after a change.
