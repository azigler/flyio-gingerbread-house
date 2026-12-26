// The only switch between the worktree and studio's module. Never mask a broken import inside it.
import type { OpenHouse } from '../rules/types.ts'

const entry = new URL('../rules/index.ts', import.meta.url)
const kitchen = await import(entry.href).catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || error.url !== entry.href) throw error
  return import('../rules/standin.ts')
})
export const openHouse: OpenHouse = kitchen.openHouse
// Studio re-exports PARTS from rules/parts.ts.
export const pantry: string[] = kitchen.PARTS ? Object.keys(kitchen.PARTS) : (await import('../agent/pantry.ts')).pantry
