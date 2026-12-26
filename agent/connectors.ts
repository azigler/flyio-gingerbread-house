import { execFileSync } from 'node:child_process'
import type { Message } from './santa.ts'

export const sol = 'openai/gpt-6.2-sol'
export const haiku = 'anthropic/claude-haiku-5.5'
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
    const combined = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(60_000)])
    const timer = setTimeout(() => controller.abort(), 10_000)
    let received = 0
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
        clearTimeout(timer)
        received += chunk.length
        if (received > 2_000_000) throw Error('Connector overflow')
        yield { text: decoder.decode(chunk, { stream: true }), settle }
      }
      if (!received) throw Error('No data')
      yield { text: decoder.decode(), settle }
      return
    } catch (error) {
      if (attempt || received || combined.aborted) throw error
    } finally {
      clearTimeout(timer)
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

export async function* complete(gateway: Gateway, model: string, messages: Message[], signal: AbortSignal,
  reserve: Reserve, max_tokens = 3500) {
  const body = JSON.stringify({ model, messages, max_tokens, stream: true, stream_options: { include_usage: true },
    reasoning: model === sol ? { effort: 'low' } : { enabled: false } })
  let buffer = ''
  let paid = false
  let written = 0
  let last: ((actual: number) => void) | undefined
  try {
    for await (const { text, settle } of read(gateway, 'openrouter', body, signal, 'application/json', reserve)) {
      last = settle
      buffer += text
      let end
      while ((end = buffer.indexOf('\n')) >= 0) {
        signal.throwIfAborted()
        const line = buffer.slice(0, end).trim()
        buffer = buffer.slice(end + 1)
        if (!line || line.startsWith(':')) continue
        if (!line.startsWith('data:')) throw Error('Bad stream')
        const data = line.slice(5).trim()
        if (data === '[DONE]') return // without a cost the reserve stays
        const event = JSON.parse(data)
        const cost = event.usage?.cost
        if (!paid && Number.isFinite(cost) && cost > 0) {
          settle(cost)
          paid = true
        }
        const choice = event.choices?.[0]
        if (event.error || choice?.finish_reason === 'error') throw Error('Model failed')
        if (choice?.delta?.content) {
          written += String(choice.delta.content).length
          yield String(choice.delta.content)
        }
      }
    }
    throw Error('Incomplete stream')
  } finally {
    // Stopped in the middle: what was read and written, well above the real price (0.004 dollars for a usual turn).
    if (!paid && last && signal.aborted && model === sol) last(0.008 + written * 0.00001)
  }
}
