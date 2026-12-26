# Kitchen demo

Build with the repo's Vite binary. Serve the output with Studio's static server.

```sh
nice -n 19 ./node_modules/.bin/vite build scene/demo --outDir /tmp/gingerbread-demo --emptyOutDir
python3 ~/studio-monogon/tools/static-serve/static-serve.py --dir /tmp/gingerbread-demo --bind 127.0.0.1 --port 4700
```

Open http://127.0.0.1:4700/ on the serving machine. Add `?perf=1` for the
five-second frame and render readout. On a touch screen, drag the house
sideways to turn the board.

The demo plays the rules module's recorded answers for 40 accepted pieces and a
deliberately refused roof. To refresh the recording after a pantry or rule
change, run `nice -n 19 node scene/demo/generate-fixture.ts` from the repo root.

Integrations use `createScene(canvas)` and pass answers to `play`, or a saved
house to `load`. Each piece supplies its centimetres, quaternion and size.

The room textures, cloth weave, wood, candy and mug are drawn by this repo.
`window.scene` exposes `partsDrawn`, `partsInAir`, `frameTime5s`, draw calls,
triangles, pixel ratio and estimated texture bytes.

Run the browser check on a fresh build under the browser lock and heavy slot.
It records four viewport screenshots and checks stop, load, dragging and the
console. The motion-proof recorder uses the built page's deterministic clock.

```sh
JOB_SLOT_WAIT_TIMEOUT=30 JOB_SLOT_WAIT_EXPIRED_RC=75 JOB_SLOT_LOAD_WAIT=30s JOB_SLOT_HOST_WINDOW_WAIT=30s \
  flock -w 14400 ~/.local/state/studio/browser-check.lock \
  bash ~/.agents/agents/bin/heavy --priority p0 nice -n 19 \
  node scene/demo/check.mjs /tmp/gingerbread-demo /tmp/gingerbread-check
```
