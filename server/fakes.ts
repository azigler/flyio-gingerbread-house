import type { Gateway } from '../agent/connectors.ts'

export const fakeReply = 'I know just the fellow to stand out front!\n---\n{"op":"add","id":"snowman","part":"snowman","on":"board","at":[12,-18]}\n'

/** Same response framing as the connectors, including arbitrary chunk boundaries. */
export function fakes(reply = fakeReply, transcript = 'A snowman out front', cost = 0.01): Gateway {
  return async (service, body) => {
    let data: string
    if (service === 'deepgram') {
      data = JSON.stringify({ metadata: { duration: 2 }, results: { channels: [{ alternatives: [{ transcript }] }] } })
    } else {
      const answer = JSON.parse(String(body)).max_tokens === 3500 ? reply : 'YES'
      const frames = answer.match(/[\s\S]{1,16}/g)?.map(content => ({ choices: [{ delta: { content } }] })) ?? []
      data = [...frames, { choices: [], usage: { cost } }].map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join('') + 'data: [DONE]\n\n'
    }
    const bytes = new TextEncoder().encode(data)
    let start = 0
    return new Response(new ReadableStream({
      pull(controller) {
        if (start >= bytes.length) return controller.close()
        controller.enqueue(bytes.slice(start, start += 31))
      },
    }))
  }
}
