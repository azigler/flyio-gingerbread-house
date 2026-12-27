# Kitchen demo

The kitchen on its own, without the page and the server. From the repo root:

```sh
npx vite scene/demo
```

Open the address that it prints. Add `?perf=1` for the
five-second frame and render readout. On a touch screen, drag the house
sideways to turn the board.

The demo plays the rules module's recorded answers for 40 accepted pieces and a
deliberately refused roof. To refresh the recording after a pantry or rule
change, run `node scene/demo/generate-fixture.ts` from the repo root.

A page uses `createScene(canvas)` and passes answers to `play`, or a saved
house to `load`. Each piece supplies its centimetres, quaternion and size.

The room textures, cloth weave, wood, candy and mug are drawn by this repo.
`window.scene` exposes `partsDrawn`, `partsInAir`, `frameTime5s`, draw calls,
triangles, pixel ratio and estimated texture bytes.
