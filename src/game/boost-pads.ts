import type { BoostPadSnapshot } from '../net/types.ts'
import { getWorldScale } from './scale.ts'

/**
 * Patrick's open call. A full meter is 1.
 * Refill is a chunk, not a full tank. Respawn is the time a pad stays dark.
 * Radius is in 1× meters and grows with the stadium, same as the pitch.
 */
export const BOOST_PAD = {
  refill: 0.45,
  respawn: 20,
  radius: 3.6,
} as const

export interface BoostPad {
  x: number
  y: number
  z: number
  live: boolean
  /** Seconds until this pad returns. Counts only while it is down. */
  respawn: number
}

/**
 * 1× pitch coordinates, inside the ellipse.
 * The first pad sits down the south approach, in the opening sightline after a short cruise.
 */
const LAYOUT: ReadonlyArray<{ x: number; y: number; z: number }> = [
  { x: -4, y: 4.8, z: -7.5 },
  { x: 15, y: 9, z: -10 },
  { x: -17, y: 8.5, z: -26 },
  { x: 2, y: 11, z: -38 },
]

export function createBoostPads(): BoostPad[] {
  const s = getWorldScale()
  return LAYOUT.map((pad) => ({
    x: pad.x * s,
    y: pad.y * s,
    z: pad.z * s,
    live: true,
    respawn: 0,
  }))
}

export function rescaleBoostPads(pads: BoostPad[], prev: number, next: number): void {
  if (!(prev > 0) || prev === next) return
  const k = next / prev
  for (const pad of pads) {
    pad.x *= k
    pad.y *= k
    pad.z *= k
  }
}

export function boostPadSnapshots(pads: readonly BoostPad[]): BoostPadSnapshot[] {
  return pads.map((pad) => ({ x: pad.x, y: pad.y, z: pad.z, live: pad.live }))
}

/**
 * Server step. The first rider inside a live pad takes the chunk and the pad goes dark.
 * A down pad ignores riders until `respawn` seconds have passed.
 */
export function stepBoostPads(
  pads: BoostPad[],
  riders: Array<{ x: number; y: number; z: number; boost: number }>,
  dt: number,
): void {
  const step = Math.min(Math.max(dt, 0), 0.05)
  const radius = BOOST_PAD.radius * getWorldScale()
  const reach = radius * radius
  for (const pad of pads) {
    if (!pad.live) {
      pad.respawn -= step
      if (pad.respawn <= 0) {
        pad.respawn = 0
        pad.live = true
      }
      continue
    }
    for (const rider of riders) {
      const dx = rider.x - pad.x
      const dy = rider.y - pad.y
      const dz = rider.z - pad.z
      if (dx * dx + dy * dy + dz * dz > reach) continue
      rider.boost = Math.min(1, rider.boost + BOOST_PAD.refill)
      pad.live = false
      pad.respawn = BOOST_PAD.respawn
      break
    }
  }
}
