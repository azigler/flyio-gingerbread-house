// Keep the old ?kitchen=plain link working on the lighter setting.
import { createKitchen } from './kitchen.ts'
import type { CreateScene } from './types.ts'

export const createScene: CreateScene = canvas => createKitchen(canvas, false, true).scene
