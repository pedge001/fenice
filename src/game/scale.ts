import { clamp } from './math.ts'

/** Stadium multiplier. The broom, the rider, and the quaffle stay at 1. */
export const WORLD_SCALE_DEFAULT = 6.65
export const WORLD_SCALE_MIN = 3
export const WORLD_SCALE_MAX = 7

/** Distances authored for the 1× stadium. `viewNow` multiplies them by the world scale. */
export const VIEW_BASE = {
  fogNear: 78,
  fogFar: 680,
  cameraFar: 1600,
  shadowFar: 260,
  shadowSpan: 52,
  sunDistance: 110,
} as const

type ScaleListener = (next: number, prev: number) => void

let worldScale = WORLD_SCALE_DEFAULT
const listeners = new Set<ScaleListener>()

export function getWorldScale(): number {
  return worldScale
}

/** Clamps to 3×–7× and notifies listeners when the value changes. */
export function setWorldScale(next: number): number {
  if (!Number.isFinite(next)) return worldScale
  const clamped = clamp(next, WORLD_SCALE_MIN, WORLD_SCALE_MAX)
  if (clamped === worldScale) return worldScale
  const prev = worldScale
  worldScale = clamped
  for (const fn of listeners) fn(clamped, prev)
  return worldScale
}

export function onWorldScale(fn: ScaleListener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function viewNow(): {
  fogNear: number
  fogFar: number
  cameraFar: number
  shadowFar: number
  shadowSpan: number
  sunDistance: number
} {
  const s = worldScale
  return {
    fogNear: VIEW_BASE.fogNear * s,
    fogFar: VIEW_BASE.fogFar * s,
    cameraFar: VIEW_BASE.cameraFar * s,
    shadowFar: VIEW_BASE.shadowFar * s,
    shadowSpan: VIEW_BASE.shadowSpan * s,
    sunDistance: VIEW_BASE.sunDistance * s,
  }
}
