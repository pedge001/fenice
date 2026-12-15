import { ARENA } from './arena.ts'
import { getWorldScale } from './scale.ts'

/** One scoring ring. `facing` is the sign of dz that counts as a goal. */
export interface HoopMark {
  x: number
  y: number
  z: number
  /** Torus major radius, meters. The opening that scores is this minus the quaffle radius. */
  r: number
  /** −1 scores a crossing toward −Z (north). +1 scores a crossing toward +Z (south). */
  facing: -1 | 1
}

/**
 * Mesh measures for `public/assets/hoop.glb`.
 * The ring is authored at major radius 1 and scaled by `r`.
 * The shaft is authored `shaftUnit` meters tall and scaled on Y to fill the post.
 */
export const HOOP_MESH = {
  tube: 0.08,
  baseH: 0.46,
  capitalH: 0.36,
  shaftUnit: 8,
} as const

const NORTH: Array<Omit<HoopMark, 'facing'>> = [
  { x: -11.5, y: 7.6, z: -ARENA.hoopZ, r: 2.85 },
  { x: 0, y: 14.6, z: -ARENA.hoopZ - 1.2, r: 2.15 },
  { x: 11.5, y: 9.8, z: -ARENA.hoopZ, r: 2.45 },
]

/** Six rings authored at 1×. The mesh builder places these inside the scaled world group. */
export const HOOP_LAYOUT: HoopMark[] = NORTH.flatMap((hoop) => [
  { ...hoop, facing: -1 as const },
  { x: hoop.x, y: hoop.y, z: -hoop.z, r: hoop.r, facing: 1 as const },
])

/** Scoring marks in world meters. Positions and ring radii grow with the stadium. */
export function hoopMarks(): HoopMark[] {
  const s = getWorldScale()
  return HOOP_LAYOUT.map((hoop) => ({
    x: hoop.x * s,
    y: hoop.y * s,
    z: hoop.z * s,
    r: hoop.r * s,
    facing: hoop.facing,
  }))
}

/** World Y where the post should meet the underside of the ring. */
export function hoopPostTop(hoop: HoopMark): number {
  return hoop.y - hoop.r - HOOP_MESH.tube * hoop.r
}
