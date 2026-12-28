// Asks the real model the wishes of tests/wishes.json and runs its answers through the whole turn. It costs money (about
// 0.40 dollars), so it runs by hand only: K=<an OpenRouter key> node tests/wishes.ts [new|change|both] [out.jsonl]
import { readFileSync, writeFileSync } from 'node:fs'
import type { Gateway } from '../agent/connectors.ts'
import { apply, empty, read } from '../sculpt/index.ts'
import { Store } from '../server/store.ts'
import { turn } from '../server/turn.ts'
import type { SayLine } from '../server/wire.ts'

const key = process.env.K
if (!key) throw new Error('K, an OpenRouter key, is missing')
const which = process.argv[2] ?? 'both'
const wishes: Record<'new' | 'change', string[]> = JSON.parse(readFileSync(new URL('./wishes.json', import.meta.url), 'utf8'))
const example = readFileSync(new URL('../fixtures/builds/haunted--r3-opus.txt', import.meta.url), 'utf8').split('\n')

const gateway: Gateway = (service, body, signal, type) => {
  if (service !== 'openrouter') throw new Error('these wishes are typed')
  return fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', body, signal, headers: { 'content-type': type, authorization: `Bearer ${key}` },
  })
}

async function ask(kind: 'new' | 'change', text: string) {
  const store = new Store(':memory:')
  let state = empty()
  if (kind === 'change') {
    for (const line of example) {
      const order = read(line, state.board)
      if (order.ok) state = apply(state, order.op, !state.before.length).state
    }
  }
  const saved = store.create('tester', state)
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
    asked: parts.map(part => part.op),
  }
}

const jobs = (['new', 'change'] as const).filter(kind => which === 'both' || which === kind).flatMap(kind => wishes[kind].map(text => () => ask(kind, text)))
// Eight at a time: forty at once made the provider answer after ten seconds and more.
const results: Awaited<ReturnType<typeof ask>>[] = []
await Promise.all(Array.from({ length: 8 }, async (_, worker) => {
  for (let i = worker; i < jobs.length; i += 8) results[i] = await jobs[i]!()
}))
for (const r of results) {
  console.log(`${r.kind} | ${r.text}\n   ${r.said}${r.closing ? ` // ${r.closing}` : ''}\n   ${r.orders} orders, ${r.pieces} pieces, refused: ${r.refused}`)
}
// Compare the first four silhouettes of each build.
const bodies = new Map<string, number>()
for (const { kind, state } of results) {
  if (kind !== 'new') continue
  const body = state.board.lines.slice(0, 4).map(({ body }) => 'shape' in body ? body.shape : body.use).join(' ')
  bodies.set(body, (bodies.get(body) ?? 0) + 1)
}
console.log('bodies:', [...bodies].sort((a, b) => b[1] - a[1]).map(([body, n]) => `${n} of ${body}`).join('; '))
const middle = (numbers: (number | undefined)[]) => numbers.filter(n => n !== undefined).sort((a, b) => a - b)[numbers.length >> 1]
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)
console.log({ turns: results.length, orders: sum(results.map(r => r.orders)), refusedAtTheEnd: sum(results.map(r => r.refused)),
  firstWords: middle(results.map(r => r.firstWords)), firstPart: middle(results.map(r => r.firstPart)), all: middle(results.map(r => r.all)), usd: +sum(results.map(r => r.usd)).toFixed(3) })
if (process.argv[3]) writeFileSync(process.argv[3], results.map(r => JSON.stringify(r)).join('\n') + '\n')
