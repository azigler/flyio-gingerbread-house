/// <reference types="vite/client" />
import type { Landing } from '../scene/types.ts'
import { make } from './dom.ts'
import { store } from './store.ts'

// kitchen-sound.mjs exports these three functions. Importing it must leave the room silent.
interface Studio {
  start(): void | Promise<void>
  mute(quiet: boolean): void
  land(hit: Landing): void
}

const modules = import.meta.glob<Studio>('./kitchen-sound.mjs', { eager: true })

export function sound(room: HTMLElement, studio = modules['./kitchen-sound.mjs']) {
  if (!studio) return { listening() {}, land() {} }
  const key = 'ginger.sound'
  let enabled = store.getItem(key) !== 'off'
  let listening = false
  let started = false
  const button = make('button', { type: 'button', id: 'sound' })

  function update() {
    button.textContent = enabled ? 'Sound on' : 'Sound off'
    button.setAttribute('aria-pressed', String(enabled))
    if (started) studio!.mute(listening || !enabled)
  }

  function start() {
    if (started || !enabled || listening) return
    started = true
    window.removeEventListener('pointerdown', touch, true)
    window.removeEventListener('keydown', touch, true)
    Promise.resolve(studio!.start()).catch(() => button.remove())
    update()
  }

  function touch(event: Event) {
    if (event.target !== button) start()
  }

  button.addEventListener('click', () => {
    enabled = !enabled
    store.setItem(key, enabled ? 'on' : 'off')
    start()
    update()
  })
  window.addEventListener('pointerdown', touch, true)
  window.addEventListener('keydown', touch, true)
  update()
  room.append(button)
  return {
    listening(on: boolean) {
      listening = on
      update()
    },
    land(hit: Landing) {
      if (started && enabled && !listening) studio.land(hit)
    },
  }
}
