import { teammateSeat } from './match-plan.ts'

/** Safe area for a cue, in 0–1 screen space. Y grows downward. */
export interface CueBox {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface ScreenCue {
  x: number
  y: number
  inView: boolean
  /** Radians clockwise from up. The edge arrow uses this. An on-screen ring leaves it at 0. */
  angle: number
}

/**
 * Drawn insets. The ring and the arrow stay off the score line.
 * On a phone the box stops at mid-screen so it stays above the touch deck.
 * A flyer can still be "on screen" below that line; the ring slides up into the box.
 */
export const CUE_BOX = {
  desktop: { minX: 0.07, maxX: 0.93, minY: 0.11, maxY: 0.86 },
  phone: { minX: 0.08, maxX: 0.92, minY: 0.12, maxY: 0.5 },
} as const

/** Projection counts as on screen inside this, before the drawn inset. */
const VIEW = { minX: 0.04, maxX: 0.96, minY: 0.04, maxY: 0.94 }

/** Meters above the flyer pose, so the ring sits on the rider. */
export const MATE_MARK_LIFT = 1.4

/**
 * Who would receive a pass from `seat`.
 * −1 unless `carrier` is that seat. The carrier value is the caller's;
 * this does not decide possession.
 */
export function passTarget(seat: number, carrier: number): number {
  if (!Number.isInteger(seat) || seat < 0 || seat > 3) return -1
  if (carrier !== seat) return -1
  return teammateSeat(seat)
}

/**
 * Place a cue from Three.js normalized device coordinates.
 * `ahead` is false when the flyer is behind the camera.
 * On screen, the cue sits on the projection, pulled into `box` so the touch deck
 * does not cover it. Off screen, it sits on the box edge and `angle` points toward the flyer.
 */
export function placeScreenCue(ndcX: number, ndcY: number, ahead: boolean, box: CueBox): ScreenCue {
  if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) {
    return { x: (box.minX + box.maxX) / 2, y: box.maxY, inView: false, angle: Math.PI }
  }
  let x = (ndcX + 1) / 2
  let y = (1 - ndcY) / 2
  if (!ahead) {
    x = 1 - x
    y = 1 - y
  }
  const inView = ahead && x >= VIEW.minX && x <= VIEW.maxX && y >= VIEW.minY && y <= VIEW.maxY
  if (inView) {
    return {
      x: Math.min(box.maxX, Math.max(box.minX, x)),
      y: Math.min(box.maxY, Math.max(box.minY, y)),
      inView: true,
      angle: 0,
    }
  }
  const cx = 0.5
  const cy = 0.5
  let dx = x - cx
  let dy = y - cy
  if (Math.hypot(dx, dy) < 1e-4) {
    dx = 0
    dy = 1
  }
  const tx = dx === 0 ? Infinity : ((dx > 0 ? box.maxX : box.minX) - cx) / dx
  const ty = dy === 0 ? Infinity : ((dy > 0 ? box.maxY : box.minY) - cy) / dy
  const t = Math.min(tx, ty)
  return {
    x: Math.min(box.maxX, Math.max(box.minX, cx + dx * t)),
    y: Math.min(box.maxY, Math.max(box.minY, cy + dy * t)),
    inView: false,
    angle: Math.atan2(dx, -dy),
  }
}
