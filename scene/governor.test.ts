import assert from 'node:assert/strict'
import test from 'node:test'
import { initialGovernor, nextLevel, typicalFrame, type Governor } from './governor.ts'

function windows(start: Governor, count: number, ms: number, ratio = .75) {
  const frames = Array<number>(Math.max(12, Math.ceil(750 / ms))).fill(ms)
  let state = start
  for (let i = 0; i < count; i++) state = nextLevel(state, typicalFrame(frames), ratio)
  return state
}

test('fast frames stay normal, even at the pixel floor', () => {
  assert.deepEqual(windows(initialGovernor, 20, 16), initialGovernor)
})

test('only three consecutive windows over 45 ms at the floor engage weak mode', () => {
  const slow = windows(initialGovernor, 6, 51, .8)
  assert.deepEqual(slow, initialGovernor)
  const two = windows(slow, 2, 46)
  assert.equal(two.level, 'normal')
  assert.deepEqual(windows(two, 1, 45), initialGovernor)
  assert.equal(windows(two, 1, 46).level, 'weak')
})

test('one long pause amidst quick frames breaks a slow streak', () => {
  const frames = [...Array<number>(11).fill(17), 3000]
  const two = windows(initialGovernor, 2, 50)
  assert.deepEqual(nextLevel(two, typicalFrame(frames), .75), initialGovernor)
})

test('a warm phone can recover once but never oscillates', () => {
  const warm = windows(windows(initialGovernor, 20, 20), 3, 58)
  assert.equal(windows(warm, 7, 20).level, 'weak')
  const better = windows(warm, 8, 20)
  assert.equal(better.level, 'normal')
  const hot = windows(better, 3, 49)
  assert.equal(hot.level, 'weak')
  assert.equal(windows(hot, 100, 16).level, 'weak')
})
