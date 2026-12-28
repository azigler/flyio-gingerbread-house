# The free format

Santa may build anything. He writes shapes in place of parts from a pantry.
The types are in `sculpt/types.ts`; that file and this text are the contract between all parts of the program.
The older format in `format.md` stays only to draw the houses that people made before.

## The way of a wish

1. The page sends the wish. The server asks the model, with `agent/language.md` as its rules.
2. The model streams one warm sentence, `---`, and then one JSON object on each line.
3. `read(text, board)` makes one clean `Op` of each line, or says why not. It never throws.
4. `apply(state, op, wish)` gives the next state and an answer. It never throws and never changes its input.
5. The server saves, and sends the clean `op` to the page. The page uses the same `apply` on its own copy, so both have the same board.
6. The scene plays the op: its things fall into place.
7. After a big build the page sends one picture back, and Santa repairs what he sees (at most 25 lines).

There is no rule of support and no rule of overlap. Towers may lean and whales may fly.

## `sculpt/index.ts`: the engine, pure, with no three.js and no DOM

```ts
read(line: string, board: Board): { ok: true; op: Op } | { ok: false; why: Why; id?: string }
apply(state: State2, op: Op, newWish: boolean): { state: State2; answer: Answer2 }
expand(body: Body, board: Pick<Board, 'makes'>): Thing[]
empty(): State2
open(saved: State | State2 | undefined): State2     // a state with v 1 becomes `old` pieces on a new board
count(board: Board): number                         // things to draw, and old pieces
describe(board: Board): string                      // the board in the words of agent/language.md, for the model
```

- `newWish` is true for the first op of a wish that changes the board: then the board of before goes on `before` (ten at most).
- `undo` puts the last board of `before` back. `clear` can be undone. `show` changes nothing.
- An `add` with an id that is there replaces that line in its place. The model means it so.
- `remove` takes a line, or an old piece with that id (and what stood `on` it), or a row of old pieces.
- `change` keeps the place in the order. Fields that are not named stay. `change` of an old piece is refused with `no_such_id`.
- A `use` of a part that nobody made is refused with `no_such_part`. A part may use other parts, four deep; a circle is refused.
- The random turn of `rock` comes from the id and the number of the copy, never from `Math.random`: the same board looks the same everywhere.

### What the reader forgives
- ids: lower case, everything else than `a-z 0-9 . -` becomes `-`, 40 letters. A line with no id gets `piece-N`.
- `of` in free words: "red candy" is candy with that colour, "milk chocolate" is chocolate. Unknown: gingerbread. For sweets by name the usual stuff.
- `size` may be one number. A missing size gets the usual size of a sweet, or 4.
- `turn` may be one number (about y) or three.
- Colours: `#rgb`, `#rrggbb` or a CSS name. Anything else is left out.
- **`along` and `spots` are the real places.** Some models write them from `at` all the same. If `at` is there: draw the line through
  the points in their order. When it passes within `max(4.5, a third of the spread)` of `at`, and nearer to `at` than to 0, 0, 0, then `at` is
  only a repeat and becomes 0, 0, 0.
  The same when one point has two coordinates of `at` that are not 0.
  Otherwise the points count from `at`. The clean op always holds `at` and points that simply add up.
- Numbers that are no numbers, lists that are too long and words with `<`, `>`, `@` or a link are left out. No text of the model reaches the page, but ids.

### Places
Centimetres; x right, y up, z to the visitor; the top of the board is y 0. `at` is the middle of the foot.
A turn goes about the middle of the piece for shapes with a size, and about 0, 0, 0 of the shape for tube, cutout, lathe and use. The order is Y, X, Z.
`ring`: copy i stands at angle a = from + i × step, at x = sin a × radius, z = cos a × radius, and is turned by a, so that its front looks out.
A `radius` of 0 is a real number and common: ribs of a dome are written once at their place and turned about the middle. The usual radius is 10.
`mirror` mirrors about the middle of the board, or of the part inside a `make`. It comes last, after the other copies.
`grow` and `rock` go from copy to copy.
A copy whose middle is outside of `LIMITS.radius` or above `LIMITS.height` is left out. A copy with its foot under y 2 and its middle outside of
`LIMITS.board` is moved in to that line. If no copy is left, the answer is `outside`. Copies above a limit are left out; an op that would
pass `LIMITS.things` in all is refused with `full`.

## The wire (`server/wire.ts`)

- `HouseReply.state` and `VillageOne.state` are always `State2`.
- `{ t: 'part', rev, op: Op }` for each op that was accepted. Refused lines are not sent one by one.
- `{ t: 'done', rev, pieces, refused, line?, open, look: boolean }`. `look` is true when Santa wants to see it: the wish added eight lines or more.
- `POST /api/houses/:id/look` with `{ rev, picture }`, a JPEG as base64, 300 kB at most, gives the same stream as `say` with no `heard`.
  One look for each wish; the server refuses more with `bad_request`. It counts as part of the same wish, so one undo takes back both.
- The report route is gone. The check of the two names stays.

## The scene (`scene/types.ts`)

```ts
interface Scene {
  load(state: State2): void
  play(op: Op, state: State2): void       // state is the state after the op
  stop(): void
  show(where: Side | { id: string }): void
  onSide(tell: (side: Side) => void): void
  onLand(tell: (hit: Landing) => void): void   // for the sounds
  settled(): Promise<void>                // nothing falls and nothing waits
  picture(): Promise<string>              // two views beside each other, front and three quarters from behind, 896 by 448, JPEG, base64
  resize(): void
  dispose(): void
}
interface Landing { of: Stuff; shape: Shape; /** 0 to 1 */ weight: number; /** -1 to 1 */ pan: number; copies: number }
```
`scene/model.ts` exports `model(state: State2, detail: 'table' | 'village'): { group: THREE.Group; triangles: number; dispose(): void }`,
the whole house as few meshes. The village uses it. It draws old pieces too.

## Limits
See `LIMITS`. A saved state is 400 kB at most; the oldest of `before` go first.
