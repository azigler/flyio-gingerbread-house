import { execFileSync } from 'node:child_process'
import type { Message } from './santa.ts'

export const opus = 'anthropic/claude-opus-5.6'
export const sol = 'openai/gpt-6.2-sol'
export const haiku = 'anthropic/claude-haiku-5.5'
export type Model = typeof opus | typeof sol | typeof haiku
export class EmptyJar extends Error {}
class CallTimeout extends Error {}

type Service = 'openrouter' | 'deepgram'
export type Gateway = (service: Service, body: string | Uint8Array<ArrayBuffer>, signal: AbortSignal, type: string) => Promise<Response>

export function connectors(): Gateway {
  function find(name: Service) {
    const json = execFileSync('sprite-env', ['connectors', 'find', name], { encoding: 'utf8', timeout: 3000 })
    const base = JSON.parse(json).connector.gateway_base_url
    if (typeof base !== 'string' || !/^https?:\/\//.test(base)) throw Error('Missing gateway')
    return base.replace(/\/$/, '')
  }
  const urls = {
    deepgram: find('deepgram') + '/v1/listen?model=nova-3&smart_format=true',
    openrouter: find('openrouter') + '/v1/chat/completions',
  }
  return (service, body, signal, type) => fetch(urls[service], {
    method: 'POST', body, signal, redirect: 'error',
    headers: { 'content-type': type, connection: 'close' },
  })
}

/** Takes the price of a call before it starts. The answer sets what it really cost; without one the reserve stays. */
type Reserve = () => ((actual: number) => void) | null

// A successful header isn't a byte of speech. Retry a broken connection only before data.
async function* read(gateway: Gateway, service: Service, body: Parameters<Gateway>[1], signal: AbortSignal, type: string, reserve: Reserve) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    // Each attempt can incur a bill, even if we receive no bytes.
    const settle = reserve()
    if (!settle) return
    const controller = new AbortController()
    const combined = AbortSignal.any([signal, controller.signal])
    const deadline = setTimeout(() => controller.abort(), 150_000)
    const timer = setTimeout(() => controller.abort(), 25_000)
    const answered = () => clearTimeout(timer)
    let bytes = 0
    try {
      combined.throwIfAborted()
      const response = await gateway(service, body, combined, type)
      if (!response.ok || !response.body) {
        settle(0) // a refused call has no bill
        throw Error('Connector failed')
      }
      const decoder = new TextDecoder()
      for await (const chunk of response.body) {
        combined.throwIfAborted()
        if (!chunk.length) continue
        if (service === 'deepgram') answered()
        bytes += chunk.length
        if (bytes > 2_000_000) throw Error('Connector overflow')
        yield { text: decoder.decode(chunk, { stream: true }), settle, answered }
      }
      if (!bytes) throw Error('No data')
      yield { text: decoder.decode(), settle, answered }
      return
    } catch (error) {
      if (controller.signal.aborted) throw new CallTimeout()
      if (service !== 'deepgram' || attempt || bytes || combined.aborted) throw error
    } finally {
      clearTimeout(timer)
      clearTimeout(deadline)
      controller.abort()
    }
  }
}

export async function listen(gateway: Gateway, audio: Uint8Array<ArrayBuffer>, type: string, signal: AbortSignal, reserve: Reserve) {
  let json = ''
  let settle
  for await (const chunk of read(gateway, 'deepgram', audio, signal, type, reserve)) {
    json += chunk.text
    settle = chunk.settle
  }
  if (!settle) return null
  const data = JSON.parse(json)
  settle(data.metadata?.duration)
  const text = data.results.channels[0].alternatives[0]?.transcript ?? ''
  if (typeof text !== 'string') throw Error('Bad transcript')
  return { text: text.trim(), seconds: data.metadata?.duration }
}

function inputTokens(body: string, messages: Message[]) {
  let size = body.length
  for (const { content } of messages) {
    if (typeof content === 'string') continue
    for (const block of content) if (block.type === 'image_url') size -= block.image_url.url.length
  }
  return size / 3
}

export async function* complete(gateway: Gateway, model: Model, messages: Message[], signal: AbortSignal,
  reserve: (model: Model) => ReturnType<Reserve>, options: { max_tokens?: number; looking?: boolean } = {}): AsyncGenerator<string> {
  const { max_tokens = 9000, looking } = options
  const body = JSON.stringify({ model, messages, max_tokens, stream: true, stream_options: { include_usage: true },
    reasoning: model === haiku ? { enabled: false } : { effort: 'low' } })
  signal.throwIfAborted()
  const settle = reserve(model)
  if (!settle && model === opus) return yield* complete(gateway, sol, messages, signal, reserve, options)
  if (!settle) throw new EmptyJar()
  let buffer = ''
  let paid = false, received = false, timedOut = false, written = 0
  try {
    for await (const { text, answered } of read(gateway, 'openrouter', body, signal, 'application/json', () => settle)) {
      buffer += text
      let end
      while ((end = buffer.indexOf('\n')) >= 0) {
        signal.throwIfAborted()
        const line = buffer.slice(0, end).trim()
        buffer = buffer.slice(end + 1)
        if (!line || line.startsWith(':')) continue
        if (!line.startsWith('data:')) throw Error('Bad stream')
        const data = line.slice(5).trim()
        if (data === '[DONE]') {
          if (!received && !looking) throw Error('No content')
          return
        }
        const event = JSON.parse(data)
        const cost = event.usage?.cost
        if (!paid && Number.isFinite(cost) && cost > 0) {
          settle(cost)
          paid = true
        }
        const choice = event.choices?.[0]
        if (event.error || choice?.finish_reason === 'error') throw Error('Model failed')
        const content = choice?.delta?.content
        if (typeof content === 'string' && content) {
          if (!received) answered()
          received = true
          written += content.length
          yield content
        }
      }
    }
    throw Error('Incomplete stream')
  } catch (error) {
    timedOut = error instanceof CallTimeout
    if (received || signal.aborted || model !== opus) throw error
  } finally {
    // Without a final bill, estimate the prompt and the JSON written up to Stop.
    if (!paid && (signal.aborted || (timedOut && received))) {
      const tokens = inputTokens(body, messages)
      if (model === opus) settle(0.01 + tokens * 0.000005 + written * 0.00001)
      if (model === sol) settle(0.003 + tokens * 0.0000015 + written * 0.000003)
    }
  }
  yield* complete(gateway, sol, messages, signal, reserve, options)
}
