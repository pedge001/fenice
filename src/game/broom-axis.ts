/**
 * Broom local space. −Z is flight forward, the same axis as `flightForward` at yaw 0.
 * The shaft mesh is a Y-up cylinder with the thin end at +Y. `SHAFT_ROTATION_X` turns that
 * thin end onto −Z so the tip stays ahead even though the cylinder primitive points up.
 */
export const SHAFT_ROTATION_X = -Math.PI / 2

export const BROOM_AXIS = {
  forward: { x: 0, y: 0, z: -1 },
  tip: { x: 0, y: -0.08, z: -1.12 },
  bristle: { x: 0, y: -0.08, z: 0.78 },
  grip: { x: 0, y: -0.08, z: -0.42 },
  camera: { x: 0, y: 0.36, z: 0.2 },
  cameraPitch: -0.22,
} as const

/** Where the cylinder's +Y axis (thin end, radiusTop) lands after `SHAFT_ROTATION_X`. */
export function yAxisAfterShaftRotation(): { x: number; y: number; z: number } {
  const t = SHAFT_ROTATION_X
  return { x: 0, y: Math.cos(t), z: Math.sin(t) }
}
