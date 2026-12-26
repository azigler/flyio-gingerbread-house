import type { Order } from '../rules/types.ts'

const id = /^[a-z0-9.-]{1,40}$/
export function unsafe(text: string) {
  return /[<>@]|https?:|www\.|\d(?:[\s().+-]*\d){5}|\d+\s+.*\b(street|road|avenue|lane|drive|st|rd|ave|ln)\b|\b(fuck\w*|shit\w*|bitch|asshole|cunt|dick|porn|nigger)\b/i.test(text.normalize('NFKC'))
}

// The kitchen decides geometry. Keep unrelated model output off the wire and out of saved wishes.
const fields = ['part', 'on', 'face', 'at', 'turn', 'size', 'material', 'text']
const keys = new Map([
  ['undo', []], ['clear', []], ['show', ['id']], ['remove', ['id']],
  ['add', ['id', ...fields]], ['change', ['id', ...fields]],
  ['row', ['id', 'part', 'on', 'face', 'size', 'material', 'turn', 'along', 'count', 'gap']],
])

function vector(value: unknown, length: number) {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite)
}
function word(value: unknown) {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !unsafe(value) && !/[\r\n]/.test(value)
}
/** The model may be careless with one line. What can be understood goes to the rules, which never throw; the rest is dropped. */
export function readOrder(line: string): Order | undefined {
  let raw: unknown
  try { raw = JSON.parse(line.replace(/^[-*\s`]+|[\s`,;]+$/g, '')) } catch { return }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const o = raw as Record<string, unknown>
  const allowed = keys.get(String(o.op))
  if (!allowed) return
  const kept: Record<string, unknown> = { op: o.op }
  for (const key of allowed) {
    let value = o[key]
    if (value === undefined || value === null) continue
    if (key === 'id' || key === 'on') {
      value = String(value).toLowerCase().replace(/[^a-z0-9.-]+/g, '-').slice(0, 40)
      if (!id.test(value as string) || unsafe(value as string)) return
    } else if (key === 'at') {
      if (!vector(value, 2)) continue
    } else if (key === 'size') {
      if (!Number.isFinite(value) && !vector(value, 3)) continue
    } else if (key === 'turn' || key === 'count' || key === 'gap') {
      if (!Number.isFinite(value)) continue
    } else if (key === 'face') {
      if (!['front', 'back', 'left', 'right', 'top'].includes(value as string)) continue
    } else if (key === 'along') {
      if (!word(value) && !(Array.isArray(value) && value.length === 2 && value.every(p => vector(p, 2)))) return
    } else if (key === 'part') {
      if (!word(value) && !(o.op === 'row' && Array.isArray(value) && value.length > 0 && value.length <= 12 && value.every(word))) return
    } else if (key === 'text') {
      if (!word(value) || [...String(value)].length > 24) continue
    } else if (!word(value)) continue
    kept[key] = value
  }
  if (allowed.includes('id') && !kept.id) return
  if ((o.op === 'add' || o.op === 'row') && (!kept.on || !kept.part)) return
  return kept as unknown as Order
}

const mostSentences = 3

/**
 * Santa's words come first and go out sentence by sentence; after --- each line is an order and goes out at once.
 * A bad sentence or a bad line is left out. It never ends the turn: the visitor keeps all that was good.
 */
export async function readOrders(stream: AsyncIterable<string>, speak: (s: string) => void,
  apply: (o: Order) => void, repair = false) {
  let buffer = '', spoken = '', sentences = 0, count = 0
  let orders = repair
  function say(sentence: string) {
    const clean = sentence.replace(/[*_`#]+/g, '').replace(/\s+/g, ' ')
    if (sentences >= mostSentences || clean.length > 400 || !/\p{L}/u.test(clean) || /[{}[\]]/.test(clean) || unsafe(clean)) return
    sentences++
    const text = spoken && !/^\s/.test(clean) ? ' ' + clean : clean
    spoken += text
    speak(text)
  }
  /** Says each whole sentence at the start of the text and gives back the rest. A period in Mrs. Claus is not an end. */
  function talk(text: string, final: boolean) {
    for (;;) {
      const end = /(?<!\bMrs?)(?<!\bDr)[.!?]+["')]*(?=\s)/i.exec(text)
      if (!end) break
      const cut = end.index + end[0].length
      say(text.slice(0, cut))
      text = text.slice(cut)
    }
    if (final && text.trim()) { say(text); return '' }
    return text
  }
  function parse(line: string) {
    if (orders || line.startsWith('{')) {
      orders = true
      if (!line || /^[-`]+(json)?$/.test(line) || count >= 40) return
      const next = readOrder(line)
      if (!next) return
      count++
      apply(next)
    } else if (/^-{3,}$/.test(line)) orders = true
    else talk(line, true)
  }
  for await (const delta of stream) {
    buffer += delta
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) if (line.length <= 4096) parse(line.trim())
    // A line without an end is never an order. Keep reading: the last event of the stream carries the cost.
    if (buffer.length > 4096) buffer = ''
    if (!orders && !/^\s*[-{]/.test(buffer)) buffer = talk(buffer, false)
  }
  if (buffer.trim()) parse(buffer.trim())
  if (!spoken && !count) throw Error('Nothing to use in the answer')
  return spoken
}
