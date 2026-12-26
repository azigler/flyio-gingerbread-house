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
    openrouter: find('openrouter') + '/api/v1/chat/completions',
  }
  return (service, body, signal, type) => fetch(urls[service], {
    method: 'POST', body, signal, redirect: 'error',
    headers: { 'content-type': type, connection: 'close' },
  })
}

// A successful header isn't a byte of speech. Retry a broken connection only before data.
async function* read(gateway: Gateway, service: Service, body: Parameters<Gateway>[1], signal: AbortSignal, type: string) {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController()
    const combined = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(60_000)])
    const timer = setTimeout(() => controller.abort(), 10_000)
    let received = 0
    try {
      combined.throwIfAborted()
      const response = await gateway(service, body, combined, type)
      if (!response.ok || !response.body) throw Error('Connector failed')
      const decoder = new TextDecoder()
      for await (const chunk of response.body) {
        combined.throwIfAborted()
        if (!chunk.length) continue
        clearTimeout(timer)
        received += chunk.length
        if (received > 2_000_000) throw Error('Connector overflow')
        yield decoder.decode(chunk, { stream: true })
      }
      if (!received) throw Error('No data')
      yield decoder.decode()
      return
    } catch (error) {
      if (attempt || received || combined.aborted) throw error
    } finally {
      clearTimeout(timer)
      controller.abort()
    }
  }
}

export async function listen(gateway: Gateway, audio: Uint8Array<ArrayBuffer>, type: string, signal: AbortSignal) {
  let json = ''
  for await (const chunk of read(gateway, 'deepgram', audio, signal, type)) json += chunk
  const data = JSON.parse(json)
  const text = data.results.channels[0].alternatives[0]?.transcript ?? ''
  if (typeof text !== 'string') throw Error('Bad transcript')
  return { text: text.trim(), seconds: data.metadata?.duration }
}

export async function* complete(gateway: Gateway, model: string, messages: Message[], signal: AbortSignal,
  charge: (cost: number) => void, max_tokens = 3500) {
  const body = JSON.stringify({ model, messages, max_tokens, stream: true, stream_options: { include_usage: true },
    reasoning: model === sol ? { effort: 'low' } : { enabled: false } })
  let buffer = ''
  let paid = false
  for await (const chunk of read(gateway, 'openrouter', body, signal, 'application/json')) {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\n')) >= 0) {
      signal.throwIfAborted()
      const line = buffer.slice(0, end).trim()
      buffer = buffer.slice(end + 1)
      if (!line || line.startsWith(':')) continue
      if (!line.startsWith('data:')) throw Error('Bad stream')
      const data = line.slice(5).trim()
      if (data === '[DONE]') {
        if (!paid) throw Error('Missing cost')
        return
      }
      const event = JSON.parse(data)
      const cost = event.usage?.cost
      if (!paid && Number.isFinite(cost) && cost >= 0) {
        charge(cost)
        paid = true
      }
      const choice = event.choices?.[0]
      if (event.error || choice?.finish_reason === 'error') throw Error('Model failed')
      if (choice?.delta?.content) yield String(choice.delta.content)
    }
  }
  throw Error('Incomplete stream')
}
