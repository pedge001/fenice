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

export type BallKind = 'quaffle' | 'snitch' | 'iron'

/** Short names already used in the match. Two iron balls share the name and stay separate chips. */
export const BALL_LABEL: Record<BallKind, string> = {
  quaffle: 'Ball',
  snitch: 'Spark',
  iron: 'Iron',
}

/**
 * Inset for ball chips, inside the teammate box.
 * On a phone the bottom stops above the touch deck, and above the teammate arrow's lowest line.
 */
export const BALL_BOX = {
  desktop: { minX: 0.12, maxX: 0.88, minY: 0.17, maxY: 0.78 },
  phone: { minX: 0.14, maxX: 0.86, minY: 0.18, maxY: 0.42 },
} as const

/** Minimum gap before a chip steps aside, in 0–1 screen space. Phone labels are wider. */
export const BALL_GAP = {
  desktop: { x: 0.07, y: 0.08 },
  phone: { x: 0.34, y: 0.07 },
} as const

export interface BallSpot {
  id: string
  kind: BallKind
  ndcX: number
  ndcY: number
  ahead: boolean
}

export interface BallCue {
  id: string
  kind: BallKind
  label: string
  x: number
  y: number
  angle: number
}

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
  const originY = box.maxY <= cy ? (box.minY + box.maxY) / 2 : cy
  const tx = dx === 0 ? Infinity : ((dx > 0 ? box.maxX : box.minX) - cx) / dx
  const ty = dy === 0 ? Infinity : ((dy > 0 ? box.maxY : box.minY) - originY) / dy
  const t = Math.min(tx, ty)
  return {
    x: Math.min(box.maxX, Math.max(box.minX, cx + dx * t)),
    y: Math.min(box.maxY, Math.max(box.minY, originY + dy * t)),
    inView: false,
    angle: Math.atan2(dx, -dy),
  }
}

function clampTo(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function crowded(a: { x: number; y: number }, b: { x: number; y: number }, gap: { x: number; y: number }): boolean {
  const nx = (a.x - b.x) / Math.max(gap.x, 1e-4)
  const ny = (a.y - b.y) / Math.max(gap.y, 1e-4)
  return nx * nx + ny * ny < 1
}

function nearestEdge(cue: { x: number; y: number }, box: CueBox): 'left' | 'right' | 'top' | 'bottom' {
  const left = Math.abs(cue.x - box.minX)
  const right = Math.abs(cue.x - box.maxX)
  const top = Math.abs(cue.y - box.minY)
  const bottom = Math.abs(cue.y - box.maxY)
  const best = Math.min(left, right, top, bottom)
  if (best === left) return 'left'
  if (best === right) return 'right'
  if (best === top) return 'top'
  return 'bottom'
}

/** Slide along the box edge, away from `other`. The aim angle stays put. */
function stepAside(cue: BallCue, other: { x: number; y: number }, box: CueBox, gap: { x: number; y: number }): void {
  const edge = nearestEdge(cue, box)
  if (edge === 'left' || edge === 'right') {
    const sign = cue.y === other.y ? 1 : Math.sign(cue.y - other.y)
    cue.y = clampTo(cue.y + sign * gap.y, box.minY, box.maxY)
    if (crowded(cue, other, gap)) {
      const inward = edge === 'left' ? 1 : -1
      cue.x = clampTo(cue.x + inward * gap.x, box.minX, box.maxX)
    }
    return
  }
  const sign = cue.x === other.x ? 1 : Math.sign(cue.x - other.x)
  cue.x = clampTo(cue.x + sign * gap.x, box.minX, box.maxX)
  if (crowded(cue, other, gap)) {
    const inward = edge === 'top' ? 1 : -1
    cue.y = clampTo(cue.y + inward * gap.y, box.minY, box.maxY)
  }
}

/**
 * Chips for balls that are off screen. A ball already in view is left out.
 * Chips step away from `reserved` (the teammate cue) and from each other.
 * Order is the caller's. Two iron balls stay two chips.
 */
export function offscreenBallCues(
  spots: readonly BallSpot[],
  box: CueBox,
  gap: { x: number; y: number },
  reserved: { x: number; y: number } | null,
): BallCue[] {
  const cues: BallCue[] = []
  for (const spot of spots) {
    if (spot.kind !== 'quaffle' && spot.kind !== 'snitch' && spot.kind !== 'iron') continue
    const placed = placeScreenCue(spot.ndcX, spot.ndcY, spot.ahead, box)
    if (placed.inView) continue
    const cue: BallCue = {
      id: spot.id,
      kind: spot.kind,
      label: BALL_LABEL[spot.kind],
      x: placed.x,
      y: placed.y,
      angle: placed.angle,
    }
    const blockers = reserved ? [reserved, ...cues] : [...cues]
    for (let pass = 0; pass < 8; pass++) {
      let moved = false
      for (const other of blockers) {
        if (!crowded(cue, other, gap)) continue
        stepAside(cue, other, box, gap)
        moved = true
      }
      if (!moved) break
    }
    cue.x = clampTo(cue.x, box.minX, box.maxX)
    cue.y = clampTo(cue.y, box.minY, box.maxY)
    // Resolve corner piles deterministically, including four balls on one bearing.
    if (blockers.some((b) => crowded(cue, b, gap))) {
      let best = Infinity
      for (let row = 0; row <= 12; row++)
        for (let col = 0; col <= 18; col++) {
          const x = box.minX + ((box.maxX - box.minX) * col) / 18
          const y = box.minY + ((box.maxY - box.minY) * row) / 12
          const cost = ((x - placed.x) / gap.x) ** 2 + ((y - placed.y) / gap.y) ** 2
          if (cost >= best || blockers.some((b) => crowded({ x, y }, b, gap))) continue
          best = cost
          cue.x = x
          cue.y = y
        }
    }
    cues.push(cue)
  }
  return cues
}

/** Point a carrier toward the scoring end. Past the posts, guide them
 * back onto the pitch before inviting another forward shot. */
export function goalBearing(state: { x: number; z: number; yaw: number }, facing: -1 | 1, end: number) {
  const behind = facing * state.z >= end
  const dz = facing * (behind ? end - 42 : end) - state.z
  const angle = Math.atan2(-state.x, -dz) - state.yaw
  const turn = Math.round(Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI)
  const cue = Math.abs(turn) < 8 ? 'ahead' : (turn < 0 ? '← ' : '→ ') + Math.abs(turn) + '°'
  return (behind ? 'Re-enter' : 'Rings') + ' ' + cue
}
