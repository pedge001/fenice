/** Shared stadium measures. Flight bounds and the mesh builders both read these. */
export const ARENA = {
  minY: 1.35,
  maxY: 58,
  boundX: 52,
  boundZ: 74,
  pitchRx: 28,
  pitchRz: 48,
  wallRx: 39,
  wallRz: 61,
  wallH: 3.2,
  hoopZ: 40,
  archZ: 68,
  lakeX: 0,
  lakeZ: -155,
  lakeRx: 100,
  lakeRz: 64,
} as const

/** Seating bowl, authored at 1×. The world group multiplies it by the world scale. */
export const STAND = {
  inset: 1.6,
  tread: 2.2,
  rise: 1.38,
} as const

/** Top of the seating bowl for a quality tier, in 1× meters. */
export function standTop(tiers: number): number {
  return ARENA.wallH + tiers * STAND.rise
}

export function ellipsePoint(rx: number, rz: number, angle: number): { x: number; z: number } {
  return { x: Math.cos(angle) * rx, z: Math.sin(angle) * rz }
}

/** Outward normal of the ellipse (x/rx)^2 + (z/rz)^2 at the given angle. */
export function ellipseOutward(rx: number, rz: number, angle: number): { x: number; z: number } {
  const px = Math.cos(angle) * rx
  const pz = Math.sin(angle) * rz
  let nx = px / (rx * rx)
  let nz = pz / (rz * rz)
  const len = Math.hypot(nx, nz) || 1
  nx /= len
  nz /= len
  return { x: nx, z: nz }
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}
