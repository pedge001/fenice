import { hoopMarks, type HoopMark } from './hoop-marks.ts'
import { planBySeat, type TeamId } from './match-plan.ts'
import { getWorldScale } from './scale.ts'
import {
  add,
  angleBetween,
  crossesHoop,
  dot,
  length,
  normalize,
  scale,
  sub,
  type QuaffleState,
  type Vec,
} from './quaffle.ts'

/**
 * Server-owned defense. The client sends Tackle and Defend. It does not decide
 * a steal, a block, or a goal. Distances on the rider (steal, body) stay at 1×,
 * same as the flyer. The hoop reach grows with the stadium.
 *
 * These are Patrick's open call.
 */
export const DEFENSE = {
  /** Meters from the tackler to the carrier. A couple of meters. */
  stealReach: 2.2,
  /** Nose must be at least this close to the carrier, in radians (55°). */
  stealFace: (55 * Math.PI) / 180,
  /** Meters per second. Faster than this and the window cannot connect. */
  stealRelSpeed: 14,
  /** Seconds the window stays open. Under half a second. */
  stealWindow: 0.36,
  /** Seconds after a miss or a connect. A couple of seconds. */
  stealCooldown: 2.2,
  stealRecovery: 1.4,
  /** Meters per second. The loose quaffle is nudged toward the tackler. */
  looseSpeed: 12,
  /** Meters. Pulls the loose ball clear of the carrier's chest. */
  looseGap: 0.2,
  /** Meters. The flyer hit body is 0.6. This is that size, a little wider. */
  body: 0.65,
  /** Speed kept after the deflection. */
  blockKeep: 0.55,
  /** 1× meters to the nearest hoop you defend. Times the world scale. */
  defendReach: 9,
  /** Seconds the ring stays small while Defend is held in range. */
  defendWindow: 0.8,
  /** Seconds before Defend can shrink the ring again. */
  defendCooldown: 2.8,
  /** Ring radius while Defend is up. A center shot still fits. */
  defendShrink: 0.68,
} as const

export function defendReachNow(): number {
  return DEFENSE.defendReach * getWorldScale()
}

/** Ember defends the south rings (facing +1). Indigo defends the north rings. */
export function defendedFacing(team: TeamId): -1 | 1 {
  return team === 0 ? 1 : -1
}

export interface StealRead {
  tackler: Vec
  tacklerNose: Vec
  tacklerVel: Vec
  carrier: Vec
  carrierVel: Vec
}

/** Close, facing the carrier, and not blowing past them. */
export function stealConnects(read: StealRead): boolean {
  const gap = sub(read.carrier, read.tackler)
  const dist = length(gap)
  if (dist > DEFENSE.stealReach || dist < 0.05) return false
  if (length(sub(read.tacklerVel, read.carrierVel)) > DEFENSE.stealRelSpeed) return false
  return angleBetween(read.tacklerNose, gap) <= DEFENSE.stealFace + 1e-6
}

/** World point and velocity that put the loose quaffle on a line toward `to`. */
export function looseToward(from: Vec, to: Vec): Vec & { vx: number; vy: number; vz: number } {
  const gap = sub(to, from)
  const dir = length(gap) < 1e-4 ? { x: 0, y: 0, z: 1 } : normalize(gap)
  return {
    x: from.x + dir.x * DEFENSE.looseGap,
    y: from.y + dir.y * DEFENSE.looseGap,
    z: from.z + dir.z * DEFENSE.looseGap,
    vx: dir.x * DEFENSE.looseSpeed,
    vy: dir.y * DEFENSE.looseSpeed,
    vz: dir.z * DEFENSE.looseSpeed,
  }
}

export interface BlockBody {
  id: number
  pos: Vec
}

export interface BlockRead {
  /** Seat that released the shot. That body does not block it. */
  striker: number
  /** Where the shot left the hand. The lane is measured from here. */
  origin: Vec
  onBlock?: (id: number) => void
  bodies: readonly BlockBody[]
}

function closestT(prev: Vec, next: Vec, point: Vec): number {
  const ab = sub(next, prev)
  const len2 = dot(ab, ab)
  if (len2 < 1e-12) return 0
  const t = dot(sub(point, prev), ab) / len2
  return Math.max(0, Math.min(1, t))
}

/** True when `defender` stands on the way from the release to a hoop the ball is flying toward. */
export function inShotLane(origin: Vec, defender: Vec, travel: Vec, hoops: readonly HoopMark[]): boolean {
  for (const hoop of hoops) {
    const toHoop = sub(hoop, origin)
    const len2 = dot(toHoop, toHoop)
    if (len2 < 1) continue
    if (dot(travel, toHoop) <= 0) continue
    const t = dot(sub(defender, origin), toHoop) / len2
    if (t <= 0.05 || t >= 0.97) continue
    const closest = add(origin, scale(toHoop, t))
    if (length(sub(defender, closest)) <= hoop.r + 1e-6) return true
  }
  return false
}

function deflect(q: QuaffleState, prev: Vec, next: Vec, t: number, body: Vec): void {
  const contact = add(prev, scale(sub(next, prev), t))
  let normal = sub(contact, body)
  if (length(normal) < 1e-3) {
    const away = sub(prev, body)
    normal = length(away) > 1e-3 ? away : { x: 0, y: 1, z: 0 }
  }
  normal = normalize(normal)
  const vn = q.vx * normal.x + q.vy * normal.y + q.vz * normal.z
  if (vn < 0) {
    const bounce = (1 + 0.25) * vn
    q.vx -= normal.x * bounce
    q.vy -= normal.y * bounce
    q.vz -= normal.z * bounce
  }
  const kept = Math.hypot(q.vx, q.vy, q.vz) * DEFENSE.blockKeep
  const dir = normalize({ x: q.vx, y: q.vy, z: q.vz })
  q.vx = dir.x * kept
  q.vy = dir.y * kept
  q.vz = dir.z * kept
  const skin = DEFENSE.body + 0.08
  q.x = body.x + normal.x * skin
  q.y = body.y + normal.y * skin
  q.z = body.z + normal.z * skin
}

/**
 * A shot whose segment passes through a body in the hoop lane is turned aside.
 * If the ball would cross the ring before that body, the ring wins.
 * Returns true when the segment was deflected.
 */
export function resolveShotBlock(q: QuaffleState, prev: Vec, read: BlockRead): boolean {
  if (q.carried || q.passFlight || q.releaseKind !== 'shot' || q.releases <= 0) return false
  if (read.striker < 0) return false
  const next = { x: q.x, y: q.y, z: q.z }
  const travel = sub(next, prev)
  if (length(travel) < 1e-4) return false
  const hoops = hoopMarks()
  let bestT = 2
  let blocker = -1
  let best: Vec | null = null
  for (const body of read.bodies) {
    if (body.id === read.striker) continue
    if (!inShotLane(read.origin, body.pos, travel, hoops)) continue
    const t = closestT(prev, next, body.pos)
    const point = add(prev, scale(travel, t))
    if (length(sub(point, body.pos)) > DEFENSE.body + 1e-6) continue
    if (t < bestT) {
      bestT = t
      best = body.pos
      blocker = body.id
    }
  }
  if (!best) return false
  let hoopT = 2
  for (const hoop of hoops) {
    if (!crossesHoop(prev, next, hoop)) continue
    const dz = next.z - prev.z
    if (Math.abs(dz) < 1e-8) continue
    const t = (hoop.z - prev.z) / dz
    if (t >= 0 && t <= 1 && t < hoopT) hoopT = t
  }
  if (hoopT <= bestT) return false
  read.onBlock?.(blocker)
  deflect(q, prev, next, bestT, best)
  return true
}

/** True when this seat is near a ring their side defends. */
export function nearOwnHoop(team: TeamId, pos: Vec, hoops: readonly HoopMark[] = hoopMarks()): boolean {
  const facing = defendedFacing(team)
  const reach = defendReachNow()
  let best = Infinity
  for (const hoop of hoops) {
    if (hoop.facing !== facing) continue
    const dist = Math.hypot(pos.x - hoop.x, pos.y - hoop.y, pos.z - hoop.z)
    if (dist < best) best = dist
  }
  return best <= reach
}

export function teamOf(seat: number): TeamId {
  return planBySeat(seat).team
}
