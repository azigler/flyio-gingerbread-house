/// <reference types="vite/client" />

import type { Vec3 } from '../../rules/types.ts'

const gumdrop: Vec3 = [2, 2, 2]
const sizes = {
  'arched door': [5, 9, 1],
  'sugar window': [4, 5, 1],
  'leaning chimney': [3, 8, 3],
  'piped shells': [5, 1, 1],
  'long drips': [3, 3, 1],
  'lemon gumdrop': gumdrop,
  'cherry gumdrop': gumdrop,
  'lime gumdrop': gumdrop,
  'plum gumdrop': gumdrop,
  'candy cane': [3, 6, 1.5],
  'snowy tree': [4, 10, 4],
  'ginger baker': [3, 6, 2],
} satisfies Record<string, Vec3>

export type DetailName = keyof typeof sizes

type ReadSize = (name: string) => { size: Vec3 } | undefined

// The rules branch owns these defaults. Until it lands, only the demo needs these copies.
const catalogs = import.meta.glob<{ getPart: ReadSize }>('../../rules/parts.ts', { eager: true })
const getPart = catalogs['../../rules/parts.ts']?.getPart

export function detailSize(name: DetailName): Vec3 {
  return [...(getPart?.(name)?.size ?? sizes[name])]
}
