/// <reference types="vite/client" />
import type { Landing } from '../scene/types.ts'
import { make } from './dom.ts'
import { store } from './store.ts'

interface KitchenSound {
  unlock(): Promise<void>
  fire(place: { pan: number; distance: number }): void
  music(options?: { on?: boolean; set?: 'gramophone' | 'piano'; once?: boolean }): void
  listening(on: boolean): void
  land(hit: Landing): void
  stop(): void
}

interface Studio {
  createKitchenSound(options: { recordings: boolean }): KitchenSound
}

// Missing at build time means no request and no button. The studio also works without its recordings.
const modules = import.meta.glob<Studio>('./kitchen-sound.mjs', { eager: true })
const clips = import.meta.glob('./*.mp3', { query: '?url' })

export function sound(room: HTMLElement, studio = modules['./kitchen-sound.mjs']) {
  if (!studio) return { listening() {}, land() {} }
  const key = 'ginger.sound'
  // Quiet until somebody asks for it. A person has to hear it first; then this may become !== 'off'.
  let enabled = store.getItem(key) === 'on'
  let listening = false
  let started = false
  let record = false
  let request = 0
  let kitchen: KitchenSound | undefined
  const recordings = ['hearth', 'table', 'carol'].every(name => `./${name}.mp3` in clips)
  const button = make('button', { type: 'button', id: 'sound' })

  function label() {
    button.textContent = enabled ? 'Turn the sound off' : 'Turn the sound on'
  }

  async function start() {
    if (started || !enabled) return
    const mine = ++request
    started = true
    window.removeEventListener('pointerdown', touch, true)
    window.removeEventListener('keydown', touch, true)
    try {
      kitchen ??= studio!.createKitchenSound({ recordings })
      await kitchen.unlock()
      if (mine !== request) return
      kitchen.listening(listening)
      kitchen.fire({ pan: -.65, distance: 2 })
    } catch {
      if (mine !== request) return
      started = false
      kitchen?.stop()
      button.remove()
    }
  }

  function touch(event: Event) {
    if (event.target !== button) void start()
  }

  button.addEventListener('click', () => {
    enabled = !enabled
    store.setItem(key, enabled ? 'on' : 'off')
    label()
    if (enabled) void start()
    else {
      request++
      started = record = false
      kitchen?.stop()
    }
  })
  window.addEventListener('pointerdown', touch, true)
  window.addEventListener('keydown', touch, true)
  label()
  room.append(button)
  return {
    listening(on: boolean) {
      listening = on
      if (started) kitchen?.listening(on)
    },
    land(hit: Landing) {
      if (!started || listening) return
      // The old record plays once, from the first piece that lands. Then only the fire is left.
      if (!record) kitchen?.music({ set: 'gramophone', once: true })
      record = true
      kitchen?.land(hit)
    },
  }
}
