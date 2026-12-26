import type { Store } from './session.ts'

// Even looking up window.localStorage can throw. Keep a copy of each value we use
// so the page can carry on if a later write hits a quota or permission change.
const memory = new Map<string, string>()
let available = true

export const store: Store = {
  getItem(key) {
    if (available) {
      try {
        const value = window.localStorage.getItem(key)
        if (value === null) memory.delete(key)
        else memory.set(key, value)
        return value
      } catch {
        available = false
      }
    }
    return memory.get(key) ?? null
  },
  setItem(key, value) {
    memory.set(key, value)
    if (available) {
      try {
        window.localStorage.setItem(key, value)
      } catch {
        available = false
      }
    }
  },
  removeItem(key) {
    memory.delete(key)
    if (available) {
      try {
        window.localStorage.removeItem(key)
      } catch {
        available = false
      }
    }
  },
}
