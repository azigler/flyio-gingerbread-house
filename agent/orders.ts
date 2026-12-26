import type { Order } from '../rules/types.ts'

const id = /^[a-z0-9.-]{1,40}$/
export function unsafe(text: string) {
  return /[<>@]|https?:|www\.|\d(?:[\s().+-]*\d){6}|\d+\s+(?:[\p{L}\p{N}.'-]+\s+){0,2}(street|road|avenue|lane|drive|rd|ave|ln)\b|\b(fuck\w*|shit\w*|bitch|asshole|cunt|dick|porn|nigger)\b/iu.test(text.normalize('NFKC'))
}

// The kitchen decides geometry. Keep unrelated model output off the wire and out of saved wishes.
const fields = ['part', 'on', 'face', 'at', 'turn', 'size', 'text']
const keys = new Map([
  ['undo', []], ['clear', []], ['show', ['id']], ['remove', ['id']],
  ['add', ['id', ...fields]], ['change', ['id', ...fields]],
  ['row', ['id', 'part', 'on', 'face', 'size', 'turn', 'along', 'count', 'gap']],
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
  return orderFrom(raw)
}

function orderFrom(raw: unknown): Order | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const o = raw as Record<string, unknown>
  if (typeof o.op !== 'string') return
  const allowed = keys.get(o.op)
  if (!allowed) return
  const kept: Record<string, unknown> = { op: o.op }
  for (const key of allowed) {
    let value = o[key]
    if (value === undefined || value === null) continue
    if (key === 'id' || key === 'on') {
      if (typeof value !== 'string') return
      value = value.toLowerCase().replace(/[^a-z0-9.-]+/g, '-').slice(0, 40)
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
  apply: (o: Order) => void, repair = false, refuse: () => void = () => {}) {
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
      const end = /(?<!\bMrs?)(?<!\bDr)[.!?]["')]{0,2}(?=\s)/i.exec(text)
      if (!end) break
      const cut = end.index + end[0].length
      say(text.slice(0, cut))
      text = text.slice(cut)
    }
    if (final && text.trim()) { say(text); return '' }
    return text
  }
  let pending = '', depth = 0, bad = 0
  function reject() {
    pending = ''
    depth = 0
    if (bad++ < 40) refuse()
  }
  function accept(json: string) {
    let raw
    try { raw = JSON.parse(json) } catch { reject(); return }
    const batch = Array.isArray(raw) ? raw : Array.isArray(raw?.orders) ? raw.orders : [raw]
    for (const item of batch) {
      if (count >= 40) break
      const order = orderFrom(item)
      if (!order) { reject(); continue }
      count++
      apply(order)
    }
  }
  function parse(line: string) {
    if (!line || count >= 40) return
    if (line.length + pending.length > 65_536) {
      if (depth || /^[{\[]/.test(line)) reject()
      return
    }
    if (/^(-{3,}|`{3,}(?:json)?)$/i.test(line)) { orders = true; return }
    if (!orders && !/^[{\[]/.test(line)) { talk(line, true); return }
    orders = true
    // A fresh object cannot follow a truncated field in an outer object.
    if (depth === 1 && pending.startsWith('{') && !pending.trimEnd().endsWith(':') && line.startsWith('{')) reject()
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!
      if (!depth && c !== '{' && c !== '[') {
        if (/[-*\s`,;]/.test(c)) continue
        return
      }
      pending += c
      if (quoted) {
        if (c === '\\') pending += line[++i] ?? ''
        else if (c === '"') quoted = false
      } else if (c === '"') quoted = true
      else if (c === '{' || c === '[') depth++
      else if (c === '}' || c === ']') {
        if (--depth === 0) {
          accept(pending)
          pending = ''
        }
      }
    }
    // A literal newline inside a string is invalid JSON. Recover on the next line.
    if (quoted) reject()
    else if (depth) pending += '\n'
  }
  let oversized = false
  for await (const delta of stream) {
    buffer += delta
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!oversized) parse(line.trim())
      oversized = false
    }
    // Drain the stream for usage even after the order or line limit.
    const orderLine = orders || /^\s*[-`{\[]/.test(buffer)
    if (buffer.length > (orderLine ? 65_536 : 4096)) {
      if (!oversized && (depth || /^\s*[{\[]/.test(buffer))) reject()
      oversized = true
      buffer = ''
    }
    if (!oversized && !orderLine) buffer = talk(buffer, false)
  }
  if (!oversized && buffer.trim()) parse(buffer.trim())
  if (depth) reject()
  if (!repair && !spoken && !count && !bad) throw Error('Nothing to use in the answer')
  return spoken
}
