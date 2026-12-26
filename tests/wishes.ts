// Asks the real model the wishes of tests/wishes.json and runs its answers through the whole turn. It costs money (about
// 0.40 dollars), so it runs by hand only: K=<an OpenRouter key> node tests/wishes.ts [new|change|both] [out.jsonl]
import { readFileSync, writeFileSync } from 'node:fs'
import type { Gateway } from '../agent/connectors.ts'
import { openHouse } from '../rules/index.ts'
import type { Order } from '../rules/types.ts'
import { Store } from '../server/store.ts'
import { turn } from '../server/turn.ts'
import type { SayLine } from '../server/wire.ts'

const key = process.env.K
if (!key) throw new Error('K, an OpenRouter key, is missing')
const which = process.argv[2] ?? 'both'
const wishes: Record<'new' | 'change', string[]> = JSON.parse(readFileSync(new URL('./wishes.json', import.meta.url), 'utf8'))
const example: Order[] = JSON.parse(readFileSync(new URL('../rules/example-house.json', import.meta.url), 'utf8')).orders

const gateway: Gateway = (service, body, signal, type) => {
  if (service !== 'openrouter') throw new Error('these wishes are typed')
  return fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', body, signal, headers: { 'content-type': type, authorization: `Bearer ${key}` },
  })
}

async function ask(kind: 'new' | 'change', text: string) {
  const store = new Store(':memory:')
  const kitchen = openHouse()
  if (kind === 'change') {
    kitchen.apply(example.slice(0, 9), 1)
    kitchen.apply(example.slice(9, 11), 2)
  }
  const saved = store.create('tester', kitchen.state())
  const began = performance.now()
  const lines: (SayLine & { at: number })[] = []
  await turn(store, gateway, saved, { text }, AbortSignal.timeout(90_000), line => lines.push({ ...line, at: Math.round(performance.now() - began) }))
  const parts = lines.filter(line => line.t === 'part')
  const end = lines.find(line => line.t === 'done')!
  const usd = Number(store.db.prepare('SELECT total(cost) c FROM calls').get()!.c) / 1e9
  return {
    kind, text, said: lines.filter(line => line.t === 'say').map(line => line.text).join(''), closing: end.line,
    orders: parts.length, refused: end.refused, pieces: end.pieces, usd,
    firstWords: lines.find(line => line.t === 'say')?.at, firstPart: parts[0]?.at, all: end.at, state: saved.state,
    asked: parts.map(({ order, answer }) => ({ order, status: answer.status, ...(answer.status === 'refused' ? { why: answer.why, by: answer.by } : {}) })),
  }
}

const jobs = (['new', 'change'] as const).filter(kind => which === 'both' || which === kind).flatMap(kind => wishes[kind].map(text => () => ask(kind, text)))
// Eight at a time: forty at once made the provider answer after ten seconds and more.
const results: Awaited<ReturnType<typeof ask>>[] = []
await Promise.all(Array.from({ length: 8 }, async (_, worker) => {
  for (let i = worker; i < jobs.length; i += 8) results[i] = await jobs[i]!()
}))
for (const r of results) {
  console.log(`${r.kind} | ${r.text}\n   ${r.said}${r.closing ? ` // ${r.closing}` : ''}\n   ${r.orders} orders, ${r.pieces} pieces, refused: ${r.refused.map(x => `${x.id} ${x.why}`).join(', ') || 'none'}`)
}
// How many different bodies the houses have, and how often the commonest one comes back.
const bodies = new Map<string, number>()
for (const { kind, state } of results) {
  const walls = state.pieces.filter(piece => piece.on === 'board' && /wall|stepped front|logs/.test(piece.part)).slice(0, 4)
  if (kind === 'new' && walls.length === 4) {
    const body = walls.map(wall => `${Math.round(wall.size[0])}x${Math.round(wall.size[1])}`).sort().join(' ')
    bodies.set(body, (bodies.get(body) ?? 0) + 1)
  }
}
console.log('bodies:', [...bodies].sort((a, b) => b[1] - a[1]).map(([body, n]) => `${n} of ${body}`).join('; '))
const middle = (numbers: (number | undefined)[]) => numbers.filter(n => n !== undefined).sort((a, b) => a - b)[numbers.length >> 1]
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)
console.log({ turns: results.length, orders: sum(results.map(r => r.orders)), refusedAtTheEnd: sum(results.map(r => r.refused.length)),
  firstWords: middle(results.map(r => r.firstWords)), firstPart: middle(results.map(r => r.firstPart)), all: middle(results.map(r => r.all)), usd: +sum(results.map(r => r.usd)).toFixed(3) })
if (process.argv[3]) writeFileSync(process.argv[3], results.map(r => JSON.stringify(r)).join('\n') + '\n')
