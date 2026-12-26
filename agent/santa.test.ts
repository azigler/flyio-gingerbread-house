import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openHouse } from '../rules/index.ts'
import type { Order } from '../rules/types.ts'
import { house } from './santa.ts'

test('Santa sees the house in the numbers that he orders with', () => {
  const orders: Order[] = JSON.parse(readFileSync(new URL('../rules/example-house.json', import.meta.url), 'utf8')).orders
  const kitchen = openHouse()
  kitchen.apply(orders, 1)
  const seen = new Map(house(kitchen.state()).split('\n').map(line => JSON.parse(line)).map(part => [part.id, part]))
  assert.deepEqual(seen.get('front').at, [0, -9])
  assert.deepEqual(seen.get('front-window-left').at, [-7, 6])
  assert.deepEqual(seen.get('snowman').at, [12, -18])
  // A roof slab looks along the slope: its foot hangs over the wall, as far from the wall's foot as the rules put it.
  assert.equal(seen.get('left-roof').at[0], 0)
  assert.equal(seen.get('ridge-gumdrops').row_of, kitchen.state().pieces.filter(piece => piece.row).length)
  const drop = seen.get('ridge-gumdrops').at
  assert.ok(drop[1] > 15, `the ridge is the upper edge of the slab: ${drop}`)
})
