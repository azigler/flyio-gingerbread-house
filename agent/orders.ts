import type { Order } from '../rules/types.ts'

const id = /^[a-z0-9.-]{1,40}$/
export function unsafe(text: string) {
  return /[<>@]|https?:|www\.|\d(?:[\s().+-]*\d){5}|\d+\s+.*\b(street|road|avenue|lane|drive|st|rd|ave|ln)\b|\b(fuck\w*|shit\w*|bitch|asshole|cunt|dick|porn|nigger)\b/i.test(text.normalize('NFKC'))
}

// The kitchen decides geometry. Keep unrelated model output off the wire and out of saved wishes.
function order(line: string): Order {
  const o = JSON.parse(line)
  const fields = ['part', 'on', 'face', 'at', 'turn', 'size', 'material', 'text']
  const allowed = new Map([
    ['undo', []], ['clear', []], ['show', ['id']], ['remove', ['id']],
    ['add', ['id', ...fields]], ['change', ['id', ...fields]],
    ['row', ['id', 'part', 'on', 'face', 'size', 'material', 'turn', 'along', 'count', 'gap']],
  ]).get(o?.op)
  if (!allowed || Object.keys(o).some(key => key !== 'op' && !allowed.includes(key))
    || (allowed.includes('id') && (typeof o.id !== 'string' || !id.test(o.id)))
    || (o.on !== undefined && (typeof o.on !== 'string' || !id.test(o.on)))
    || (['add', 'row'].includes(o.op) && (!o.on || !o.part))) throw Error('Bad order')
  return o
}

export async function readOrders(stream: AsyncIterable<string>, speak: (s: string) => void,
  apply: (o: Order) => void, repair = false) {
  let buffer = '', spoken = '', count = 0
  let orders = repair, broken = false
  function parse(line: string) {
    if (!line || broken) return
    if (!orders) {
      if (line === '---' && spoken) { orders = true; return }
      if (spoken || line.length > 600 || unsafe(line) || !/[\p{L}]/u.test(line) || /^[{[\-*#]/.test(line)) {
        broken = true
        return
      }
      spoken = line
      speak(line)
    } else {
      if (repair && line === '---' && !count) return
      if (++count > 40) { broken = true; return }
      let next: Order
      try { next = order(line) } catch { broken = true; return }
      apply(next)
    }
  }
  // Drain a malformed reply for its usage, but never apply later lines.
  for await (const delta of stream) {
    if (broken) continue
    buffer += delta
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    if (buffer.length > 4096) broken = true
    for (const line of lines) parse(line.trim())
  }
  parse(buffer.trim())
  if (broken || !orders) throw Error('Incomplete answer')
  return spoken
}
