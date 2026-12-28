import assert from 'node:assert/strict'
import test from 'node:test'
import { empty } from '../sculpt/index.ts'
import { Session, type Tools } from '../web/session.ts'

function page(fetch: Tools['fetch']) {
  const back: string[] = []
  const session = new Session({
    fetch,
    store: { getItem: () => null, setItem() {}, removeItem() {} },
    kitchen: { load() {}, play() {}, async settled() {}, async picture() { return 'photo' }, stop() {} },
    leaf: {
      note: () => ({ heard() {}, says() {}, adds() {}, slept() {}, end() {} }),
      working() {}, landing() {}, count() {}, open() {}, giveBack(words) { back.push(words) },
    },
  })
  return { session, back }
}

test('a broken queue stream gives typed words back until heard', async () => {
  const { session, back } = page(async path => path.endsWith('/say')
    ? new Response('{"t":"say","rev":0,"text":"One moment"}\n{"t":"say","rev":0,"text":""}\n')
    : Response.json({ id: 'one', rev: 0, state: empty(), open: true }))
  await session.say('a bear')
  assert.deepEqual(back, ['a bear'])
})
