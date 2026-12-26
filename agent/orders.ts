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
function order(line: string): Order {
  const o = JSON.parse(line)
  const allowed = keys.get(o?.op)
  if (!allowed || Object.keys(o).some(key => key !== 'op' && !allowed.includes(key))
    || (allowed.includes('id') && (typeof o.id !== 'string' || !id.test(o.id)))
    || (o.id !== undefined && unsafe(o.id))
    || (o.on !== undefined && (typeof o.on !== 'string' || !id.test(o.on)))
    || (o.at !== undefined && !vector(o.at, 2))
    || (o.size !== undefined && !Number.isFinite(o.size) && !vector(o.size, 3))
    || (o.turn !== undefined && !Number.isFinite(o.turn))
    || (o.face !== undefined && !['front', 'back', 'left', 'right', 'top'].includes(o.face))
    || (o.material !== undefined && !word(o.material))
    || (o.text !== undefined && (!word(o.text) || [...o.text].length > 24))
    || (o.part !== undefined && !word(o.part) && !(o.op === 'row' && Array.isArray(o.part) && o.part.length && o.part.every(word)))
    || (o.op === 'row' && (
      !(['ridge', 'eave', 'edge'].includes(o.along) || (Array.isArray(o.along) && o.along.length === 2 && o.along.every((p: unknown) => vector(p, 2))))
      || (o.count === undefined ? !(Number.isFinite(o.gap) && o.gap > 0) : !(Number.isSafeInteger(o.count) && o.count > 0))))
    || (['add', 'row'].includes(o.op) && (!o.on || !o.part))) throw Error('Bad order')
  return o
}

export async function readOrders(stream: AsyncIterable<string>, speak: (s: string) => void,
  apply: (o: Order) => void, repair = false) {
  let buffer = '', spoken = '', count = 0
  let orders = repair, broken = false, sent = 0
  // Screen complete sentences before speaking. A period in Mrs. Claus isn't a pause.
  function speech(line: string, final: boolean) {
    if (line.length > 600 || unsafe(line) || /^(?:[{[\-*#]|\d+[.)])|\x60|\b[a-z]+-[a-z]+-[a-z.\d]+\b/.test(line)) {
      broken = true
      return
    }
    const ends = [...line.matchAll(/(?<!\bMrs?)(?<!\bDr)[.!?]+(?=\s|$)/gi)]
    const first = ends[0], second = ends[1]
    if (second && line.slice(second.index + second[0].length).trim()) {
      broken = true
      return
    }
    if (final && !/\p{L}/u.test(line)) { broken = true; return }
    if (!sent && first && first.index + first[0].length < line.length) {
      sent = first.index + first[0].length
      speak(line.slice(0, sent))
    }
    if (final && sent < line.length) speak(line.slice(sent))
  }
  function parse(line: string) {
    if (!line || broken) return
    if (!orders) {
      if (line === '---' && spoken) {
        orders = true
        speech(spoken, true)
        return
      }
      if (spoken) {
        broken = true
        return
      }
      spoken = line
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
    for (const line of lines) {
      if (line.length > 4096) broken = true
      parse(line.trim())
    }
    if (buffer.length > 4096) broken = true
    if (!orders && !spoken && !broken) speech(buffer.trimStart(), false)
  }
  parse(buffer.trim())
  if (broken || !orders) throw Error('Incomplete answer')
  return spoken
}
