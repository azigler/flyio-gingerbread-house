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
const modules: Record<string, Studio> = import.meta.env?.MODE ? import.meta.glob<Studio>('./kitchen-sound.mjs', { eager: true }) : {}
const clips = import.meta.env?.MODE ? import.meta.glob('./*.mp3', { query: '?url' }) : {}

export function sound(room: HTMLElement, studio = modules['./kitchen-sound.mjs']) {
  if (!studio) return { listening() {}, land() {} }
  const key = 'ginger.sound'
  // The first tap wakes the fire, unless you left the kitchen quiet.
  let enabled = store.getItem(key) !== 'off'
  let listening = false
  let unlocked = false
  let started = false
  let record = false
  let first: Landing | undefined
  let generation = 0
  let kitchen: KitchenSound | undefined
  const recordings = ['hearth', 'table', 'carol'].every(name => `./${name}.mp3` in clips)
  const button = make('button', { type: 'button', id: 'sound' })

  function label() {
    button.textContent = enabled ? 'Turn the sound off' : 'Turn the sound on'
  }

  function land(hit: Landing) {
    if (!enabled || listening || !kitchen) return
    if (!started) {
      first ??= hit
      return
    }
    // The old record plays once, from the first piece that lands. Then only the fire is left.
    if (!record) kitchen.music({ set: 'gramophone', once: true })
    record = true
    kitchen.land(hit)
  }

  function play() {
    if (!unlocked || started || listening || !kitchen) return
    started = true
    kitchen.fire({ pan: -.65, distance: 2 })
    if (first) land(first)
    first = undefined
  }

  async function start() {
    if (unlocked || !enabled) return
    const mine = generation
    try {
      kitchen ??= studio!.createKitchenSound({ recordings })
      await kitchen.unlock()
    } catch {
      return // The next gesture can try again.
    }
    // A browser may leave an attempt pending. The first success after turning on wins.
    if (mine !== generation || unlocked) return
    unlocked = true
    kitchen.listening(listening)
    play()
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
      generation++
      unlocked = started = record = false
      first = undefined
      kitchen?.stop()
    }
  })
  // On a phone it is lifting a finger that gives us permission.
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, touch, true)
  label()
  room.append(button)
  return {
    listening(on: boolean) {
      listening = on
      if (unlocked) kitchen?.listening(on)
      if (!on) play()
    },
    land,
  }
}
