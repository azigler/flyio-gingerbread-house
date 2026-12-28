import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const file = (name: string) => readFileSync(new URL('../web/public/room/' + name, import.meta.url))
const plan = () => JSON.parse(file('layers.json').toString()) as typeof import('../web/public/room/layers.json')
const loop = () => JSON.parse(file('fire.json').toString()) as typeof import('../web/public/room/fire.json')

test('the public room has every pair and a complete flame loop', () => {
  const { layers } = plan()
  const fire = loop()
  assert.deepEqual(layers.map(l => l.name), ['outside', 'wall', 'mantel', 'near'])
  for (const name of [...layers.flatMap(l => [l.off, l.on]), fire.sheet]) {
    assert.equal(file(name).toString('ascii', 8, 12), 'WEBP', name)
  }
  assert.equal(fire.frames, fire.brightness.length)
  assert.ok(fire.frames > 1 && fire.frames <= fire.columns * fire.rows)
})
