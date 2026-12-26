import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openHouse } from './index.ts'
import type { Answer, Order } from './types.ts'

const house: { wish: number; orders: Order[]; answers: Answer[] } = JSON.parse(
  readFileSync(new URL('./example-house.json', import.meta.url), 'utf8'),
)

test('each order of the example has its answer, and every piece stands on something', () => {
  const opened = openHouse()
  assert.deepEqual(opened.apply(house.orders, house.wish), house.answers)
  assert.equal(house.orders.length, 12)
  assert.equal(house.answers.length, 12)
  const there = new Set(['board'])
  house.orders.forEach((order, i) => {
    const answer = house.answers[i]
    assert.ok(answer)
    assert.equal(answer.op, order.op)
    if (answer.status !== 'placed') return
    for (const piece of answer.pieces) {
      assert.ok(there.has(piece.on), `${piece.id} stands on ${piece.on}`)
      assert.ok(Math.abs(Math.hypot(...piece.quat) - 1) < 1e-3, `${piece.id} is turned by a unit quaternion`)
      there.add(piece.id)
    }
  })
})
