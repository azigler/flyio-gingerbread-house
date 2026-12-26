import { createKitchen } from './kitchen.ts'
import type { CreateScene } from './types.ts'

export const createScene: CreateScene = (canvas) => createKitchen(canvas).scene
