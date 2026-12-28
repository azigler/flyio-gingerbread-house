export function unsafe(text: string) {
  return /[<>@]|https?:|www\.|\d(?:[\s().+-]*\d){6}|\d+\s+(?:[\p{L}\p{N}.'-]+\s+){0,2}(street|road|avenue|lane|drive|rd|ave|ln)\b|\b(fuck\w*|shit\w*|bitch|asshole|cunt|dick|porn|nigger)\b/iu.test(text.normalize('NFKC'))
}

// Santa writes short verbs. Give the engine its explicit operation and id.
function operation(line: string) {
  if (!/"(?:change|remove|show|clear|undo)"\s*:/.test(line)) return line
  try {
    const raw = JSON.parse(line)
    if (raw.clear === true) return '{"op":"clear"}'
    if (raw.undo === true) return '{"op":"undo"}'
    for (const op of ['change', 'remove', 'show']) {
      if (typeof raw[op] === 'string') return JSON.stringify({ ...raw, op, id: raw[op] })
    }
  } catch { /* Let the reader count a broken line. */ }
  return line
}

const mostSentences = 3

/**
 * Santa's words come first and go out sentence by sentence; after --- each line is an order and goes out at once.
 * The sculpt reader decides each line. A broken line cannot swallow its neighbour.
 */
export async function readOrders(stream: AsyncIterable<string>, speak: (s: string) => void,
  place: (line: string) => void, looking = false) {
  let buffer = '', spoken = '', sentences = 0, count = 0
  let orders = false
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
  function parse(line: string) {
    if (!line) return
    if (/^(-{3,}|`{3,}(?:json)?)$/i.test(line)) { orders = true; return }
    if (!orders && !/^[{\[]/.test(line)) { talk(line, true); return }
    orders = true
    count++
    place(operation(line))
  }

  for await (const delta of stream) {
    buffer += delta
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) parse(line.trim())
    if (!orders && !/^\s*[-`{\[]/.test(buffer)) buffer = talk(buffer, false)
  }
  parse(buffer.trim())
  if (!looking && !spoken && !count) throw Error('Nothing to use in the answer')
  return spoken
}
