// A window contains at least twelve frames and covers at least 750 ms.
export function typicalFrame(frames: readonly number[]) {
  return [...frames].sort((a, b) => a - b)[Math.floor(frames.length / 2)]!
}

export const minRatio = .75
export const slowMs = 45
export type Governor = { level: 'normal' | 'weak'; streak: number; recovered: boolean }
export const initialGovernor: Governor = { level: 'normal', streak: 0, recovered: false }

export function nextLevel(state: Governor, typicalMs: number, ratio: number): Governor {
  if (state.level === 'normal') {
    const streak = ratio <= minRatio && typicalMs > slowMs ? state.streak + 1 : 0
    return streak >= 3 ? { ...state, level: 'weak', streak: 0 } : { ...state, streak }
  }
  // Require sustained headroom and allow just one retry. A phone that
  // overheats again stays at the low setting for the rest of this visit.
  const streak = !state.recovered && typicalMs <= 25 ? state.streak + 1 : 0
  return streak >= 8 ? { level: 'normal', streak: 0, recovered: true } : { ...state, streak }
}
