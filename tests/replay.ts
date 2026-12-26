// Plays real answers of the model through the rules, with no call and no money.
// Usage: node tests/replay.ts <file.jsonl>   each line has "ask" and "raw": Santa's words, then ---, then one order a line.
// Exit 1 when a wall or a roof was refused: those must snap.
import { readFileSync } from 'node:fs'
import type { Answer, OpenHouse, Order } from '../rules/types.ts'

const { openHouse }: { openHouse: OpenHouse } = await import(new URL('../rules/index.ts', import.meta.url).href)
const file = process.argv[2]
if (!file) throw new Error('name the file with the answers')

// The house that the model was told about when it was asked for a change: the first eight orders of the example, with its ids.
const example: Order[] = JSON.parse(readFileSync(new URL('../rules/example-house.json', import.meta.url), 'utf8')).orders
const start: Order[] = JSON.parse(JSON.stringify(example.slice(0, 8)).replaceAll('"front",', '"front-wall",').replaceAll('"face":"front-wall"', '"face":"front"'))
const big = /wall|front$|logs|tower|slices|shingles|squares|thatch|tiles|cone/
const why = new Map<string, number>()
let orders = 0
let refused = 0
let saved = 0
let bigRefused = 0
let broken = 0
let slowest = 0

for (const line of readFileSync(file, 'utf8').split('\n')) {
  if (!line.trim()) continue
  const { ask, raw } = JSON.parse(line) as { ask: string; raw?: string }
  if (!raw) continue
  const house = openHouse()
  if (ask.includes('The visitor says')) house.apply(start, 0)
  for (const text of (raw.split('---')[1] ?? '').split('\n')) {
    if (!text.trim().startsWith('{')) continue
    let order: Order
    try {
      order = JSON.parse(text)
    } catch {
      broken++
      continue
    }
    orders++
    const before = performance.now()
    const [answer] = house.apply([order], 1) as [Answer]
    slowest = Math.max(slowest, performance.now() - before)
    if (answer.status !== 'refused') continue
    refused++
    const part = 'part' in order ? String(order.part) : order.op
    why.set(`${answer.why} ${part}`, (why.get(`${answer.why} ${part}`) ?? 0) + 1)
    if (big.test(part) && order.op === 'add') {
      bigRefused++
      console.log(`REFUSED ${part}: ${answer.why}${answer.by ? ` by ${answer.by}` : ''} | ${ask.slice(-60)} | ${text.slice(0, 170)}`)
    }
    if (answer.nearest && house.apply([{ ...order, ...answer.nearest }], 1)[0]?.status === 'placed') saved++
  }
}
console.log([...why].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${n} ${k}`).join('\n'))
console.log({ orders, refused, savedByNearest: saved, wallsAndRoofsRefused: bigRefused, broken, slowestMs: +slowest.toFixed(2) })
process.exitCode = orders === 0 || bigRefused > 0 ? 1 : 0
