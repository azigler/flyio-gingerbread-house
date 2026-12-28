# Kitchen demo

The kitchen on its own, without the page and the server. From the repo root:

```sh
npx vite scene/demo
```

Open the address that it prints. Add `?perf=1` for the
five-second frame and render readout. On a touch screen, drag the house
sideways to turn the board.

The demo replays the teapot from fixtures/builds. A page passes each accepted
op and its new state to `play`, or a saved house to `load`.

The room textures, cloth weave, wood, candy and mug are drawn by this repo.
`window.scene` exposes `partsDrawn`, `partsInAir`, `frameTime5s`, draw calls,
triangles, pixel ratio and estimated texture bytes.
