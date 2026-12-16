import { QUAFFLE } from './quaffle.ts'
import { flyerVelocity } from './possession.ts'
import { TICK_DT } from '../net/types.ts'
import { DEFENSE, defendedFacing, nearOwnHoop } from './defense.ts'
import { BLUDGER } from './bludger.ts'
import { FLIGHT, flightForward, flightRight, type FlightCmd, type FlightState } from './flight.ts'
import { hoopMarks, type HoopMark } from './hoop-marks.ts'
import { planBySeat, passingTarget, type SeatJob, type TeamId } from './match-plan.ts'
import { clamp } from './math.ts'
import { getWorldScale } from './scale.ts'
import type { AiLevel } from '../net/types.ts'

/**
 * Empty-seat brains. The room server calls `botCommand`. The client only draws the seat.
 * All levels spend the same charge, defense windows and boost as players.
 */

export type { AiLevel } from '../net/types.ts'

export const AI_DEFAULT: AiLevel = 'normal'

export interface AiTuning {
  /** Seconds between new decisions. The match still samples at 10 Hz. */
  react: number
  /** Shoot while the nose is still this far from the hoop, radians. Wider means more misses. */
  shootSlop: number
  /** Teammate shot quality must beat ours by this much before a pass. Smaller passes sooner. */
  passMargin: number
  /** Boost to close a gap at least this long, in meters. */
  boostGap: number
  /** Refuse boost below this fraction of the meter. Higher keeps more in reserve. */
  minBoost: number
  /** Start matching the snitch's speed inside this gap, in meters. */
  catchEase: number
}

export const AI_LEVEL: Record<AiLevel, AiTuning> = {
  easy: { react: 0.3, shootSlop: 0.22, passMargin: 0.28, boostGap: 80, minBoost: 0.06, catchEase: 15 },
  normal: { react: 0.2, shootSlop: 0.15, passMargin: 0.12, boostGap: 45, minBoost: 0.2, catchEase: 40 },
  hard: { react: 0.1, shootSlop: 0.07, passMargin: 0.04, boostGap: 25, minBoost: 0.32, catchEase: 70 },
}

const tactics = {
  easy: { hold: 0.27, close: 0.23, press: 7, lead: 0, guard: 0.21, horizon: 0.7 },
  normal: { hold: 0.36, close: 0.29, press: 13, lead: 0.15, guard: 0.32, horizon: 1.45 },
  hard: {
    hold: QUAFFLE.shotFullHold,
    close: 0.34,
    press: 18,
    lead: 0.25,
    guard: 0.36,
    horizon: 2.5,
  },
}

const SHOOT_RANGE = 22
const EVADE = 7
const BAT_REACH = BLUDGER.reach + 0.45

export interface BotRead {
  defense?: { cool: number; window: number; guard: number; guardCool: number }
  seat: number
  team: TeamId
  role: SeatJob
  level: AiLevel
  self: FlightState
  needGoal?: boolean
  riders: readonly FlightState[]
  carrier: number
  quaffle: { shotFlight?: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number }
  bludgers: readonly { x: number; y: number; z: number; vx: number; vy: number; vz: number }[]
  snitch: { x: number; y: number; z: number; live: boolean; speed: number; vx: number; vy: number; vz: number } | null
  shootLeft: number
}

export interface BotAct {
  tackle?: boolean
  defend?: boolean
  cmd: FlightCmd
  pass: boolean
  shoot: boolean
  bat: boolean
  /** Seconds of shoot still to hold after this decision. */
  shootLeft: number
}

interface Point {
  x: number
  y: number
  z: number
}

export function isAiLevel(value: unknown): value is AiLevel {
  return value === 'easy' || value === 'normal' || value === 'hard'
}

function idle(): FlightCmd {
  return {
    lookYaw: 0,
    lookPitch: 0,
    yaw: 0,
    pitch: 0,
    thrust: 0,
    brake: 0,
    strafe: 0,
    lift: 0,
    boost: false,
  }
}

function act(cmd: FlightCmd, extra: Partial<BotAct> = {}): BotAct {
  return {
    cmd,
    pass: extra.pass === true,
    shoot: extra.shoot === true,
    bat: extra.bat === true,
    shootLeft: extra.shootLeft ?? 0,
  }
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function steer(
  state: FlightState,
  target: Point,
  opts: { thrust?: boolean; brake?: boolean; boost?: boolean },
): FlightCmd {
  const dx = target.x - state.x
  const dy = target.y - state.y
  const dz = target.z - state.z
  const desiredYaw = Math.atan2(dx, -dz)
  const horiz = Math.hypot(dx, dz) || 1
  const desiredPitch = clamp(Math.atan2(dy, horiz), -0.7, 0.7)
  const yawErr = Math.atan2(Math.sin(desiredYaw - state.yaw), Math.cos(desiredYaw - state.yaw))
  const pitchErr = desiredPitch - state.pitch
  const cmd = idle()
  cmd.yaw = clamp(yawErr / 0.45, -1, 1)
  cmd.pitch = clamp(pitchErr / 0.35, -1, 1)
  cmd.lift = clamp(dy / (10 * getWorldScale()), -1, 1)
  cmd.thrust = opts.thrust ? 1 : 0
  cmd.brake = opts.brake ? 1 : 0
  cmd.boost = opts.boost === true && !opts.brake
  return cmd
}

function holdShot(state: FlightState): FlightCmd {
  const cmd = idle()
  cmd.lift = 0
  cmd.thrust = 0
  const slow = Math.hypot(state.speed, state.slip) < FLIGHT.cruise - 4
  if (slow) cmd.thrust = 1
  return cmd
}

function aimAngle(state: FlightState, target: Point): number {
  const fwd = flightForward(state)
  const dx = target.x - state.x
  const dy = target.y - state.y
  const dz = target.z - state.z
  const len = Math.hypot(dx, dy, dz) || 1
  const dot = clamp((fwd.x * dx + fwd.y * dy + fwd.z * dz) / len, -1, 1)
  return Math.acos(dot)
}

function nearestHoop(from: Point, team: TeamId): HoopMark {
  const facing = team === 0 ? -1 : 1
  let best = hoopMarks()[0]
  let bestD = Infinity
  for (const hoop of hoopMarks()) {
    if (hoop.facing !== facing) continue
    const gap = dist(from, hoop)
    if (gap < bestD) {
      best = hoop
      bestD = gap
    }
  }
  return best
}

function laneBlocked(from: Point, hoop: Point, enemies: readonly Point[], radius: number): boolean {
  const abx = hoop.x - from.x
  const aby = hoop.y - from.y
  const abz = hoop.z - from.z
  const len2 = abx * abx + aby * aby + abz * abz
  if (len2 < 1) return false
  for (const enemy of enemies) {
    let t = ((enemy.x - from.x) * abx + (enemy.y - from.y) * aby + (enemy.z - from.z) * abz) / len2
    t = clamp(t, 0, 1)
    if (t < 0.08 || t > 0.92) continue
    const px = from.x + abx * t
    const py = from.y + aby * t
    const pz = from.z + abz * t
    if (Math.hypot(enemy.x - px, enemy.y - py, enemy.z - pz) < radius) return true
  }
  return false
}

/** 1 when the hoop is close and the lane is clear. 0 when it is out of reach. */
function shotQuality(from: Point, team: TeamId, enemies: readonly Point[]): number {
  const hoop = nearestHoop(from, team)
  const range = SHOOT_RANGE * getWorldScale() * 1.8
  const gap = dist(from, hoop)
  let quality = clamp(1 - gap / range, 0, 1)
  if (laneBlocked(from, hoop, enemies, 8)) quality *= 0.25
  const crowded = enemies.some((enemy) => dist(from, enemy) < 8)
  if (crowded) quality *= 0.45
  return quality
}

function wantBoost(
  level: AiLevel,
  gap: number,
  meter: number,
  opts: { recover: boolean; arriveSlow: boolean; iron: boolean },
): boolean {
  if (opts.iron || opts.arriveSlow) return false
  const tune = AI_LEVEL[level]
  if (meter <= FLIGHT.boostFloor || meter < tune.minBoost) return false

  if (!opts.recover && gap < tune.boostGap) return false
  if (level !== 'hard') return opts.recover ? gap >= tune.boostGap : true
  const seconds = meter / FLIGHT.boostDrain
  const closing = (FLIGHT.boostMax - FLIGHT.cruise) * seconds
  return closing > gap * 0.2
}

interface Iron {
  bat: boolean
  evade: Point | null
  near: boolean
}

function ironRead(self: FlightState, balls: BotRead['bludgers']): Iron {
  let bat = false
  let evade: Point | null = null
  let nearest = Infinity
  let near = false
  for (const ball of balls) {
    const gap = dist(self, ball)
    const dx = self.x - ball.x
    const dy = self.y - ball.y
    const dz = self.z - ball.z
    const closing = ball.vx * dx + ball.vy * dy + ball.vz * dz > 2
    if (gap < BAT_REACH && aimAngle(self, ball) < BLUDGER.arcRad * 0.5 + 0.2) bat = true
    if (gap < EVADE && (closing || gap < 3.2) && gap < nearest) {
      nearest = gap
      near = true
      const horiz = Math.hypot(dx, dz) || 1
      evade = {
        x: self.x + (dx / horiz) * 16,
        y: self.y + (dy >= 0 ? 6 : -4),
        z: self.z + (dz / horiz) * 16,
      }
    }
  }
  return { bat, evade, near }
}

function face(self: FlightState, target: Point, bat: boolean): BotAct {
  return act(steer(self, target, { thrust: dist(self, target) > 6, brake: false, boost: false }), { bat })
}

// Predict a crossing from visible velocity. The same gravity and fixed step drive a live shot.
export function inbound(read: BotRead) {
  const b = read.quaffle
  const facing = defendedFacing(read.team)
  if (b.vz * facing <= 0) return null
  for (const h of hoopMarks()) {
    if (h.facing !== facing) continue
    const t = (h.z - b.z) / b.vz
    if (t <= 0 || t > tactics[read.level].horizon) continue
    const x = b.x + b.vx * t
    const y = b.y + b.vy * t - (b.shotFlight ? 0.5 * QUAFFLE.shotDrop * t * (t + TICK_DT) : 0)
    if (Math.hypot(x - h.x, y - h.y) <= h.r + 1) return { x, y, z: h.z - facing * 1.5, t }
  }
  return null
}

function coverShot(read: BotRead): BotAct | null {
  const { self, quaffle: b, defense: d } = read
  const near = nearOwnHoop(read.team, self)
  const shot = read.carrier < 0 ? inbound(read) : null
  if (shot && (near || dist(self, shot) < shot.t * FLIGHT.boostMax)) {
    const gap = dist(self, shot)
    const defend = near && !d?.guardCool && (!!d?.guard || shot.t <= tactics[read.level].guard)
    const cmd = steer(self, shot, {
      thrust: gap > 10,
      boost: gap > 35 && self.boost > FLIGHT.boostFloor,
      brake: gap < 9,
    })
    // Slide into the lane while facing upfield instead of turning through the ring.
    if (near && gap < 18) {
      const right = flightRight(self)
      cmd.strafe = clamp(((shot.x - self.x) * right.x + (shot.z - self.z) * right.z) / 6, -1, 1)
      cmd.lift = clamp((shot.y - self.y) / 5, -1, 1)
    }
    return { ...act(cmd), defend }
  }
  // Carried finishes and a contested ball directly at the mouth are also dangerous.
  if (!near || b.shotFlight || dist(self, b) > 25) return null
  const ring = nearestHoop(b, read.team === 0 ? 1 : 0)
  if (dist(b, ring) > 22 || b.vz * ring.facing < 0) return null
  return { ...act(steer(self, b, { brake: true })), defend: !d?.guardCool }
}

function pressure(read: BotRead, enemy: FlightState): BotAct {
  const { self, defense: d } = read
  const style = tactics[read.level]
  const gap = dist(self, enemy)
  const e = flyerVelocity(enemy),
    v = flyerVelocity(self)
  const lead = gap < 4 ? 0 : style.lead
  const intercept = { x: enemy.x + e.x * lead, y: enemy.y + e.y * lead, z: enemy.z + e.z * lead }
  const relative = Math.hypot(e.x - v.x, e.y - v.y, e.z - v.z)
  const closing =
    ((enemy.x - self.x) * (v.x - e.x) + (enemy.y - self.y) * (v.y - e.y) + (enemy.z - self.z) * (v.z - e.z)) /
    Math.max(0.01, gap)
  const reach = DEFENSE.stealReach + clamp(closing, 0, DEFENSE.stealRelSpeed) * DEFENSE.stealWindow
  const ready = !d?.cool && !d?.window && aimAngle(self, enemy) <= DEFENSE.stealFace
  const cmd = steer(self, intercept, {
    thrust: closing < 6 && gap > 2,
    brake: closing > 10 || (relative > 20 && gap < 6),
  })
  return {
    ...act(cmd),
    tackle: ready && gap <= reach && (gap <= DEFENSE.stealReach || relative < DEFENSE.stealRelSpeed + 3),
  }
}

/** One held command. The match calls this on the level's reaction cadence. */
export function botCommand(read: BotRead): BotAct {
  const tune = AI_LEVEL[read.level]
  const self = read.self
  const iron = ironRead(self, read.bludgers)
  const mateIndex = passingTarget(read.seat, read.riders, null)
  const mate = read.riders[mateIndex]
  const enemies = read.riders.filter((_, index) => planBySeat(index).team !== read.team)

  if (read.shootLeft > 0) {
    return act(holdShot(self), { shoot: true, shootLeft: read.shootLeft })
  }

  if (iron.bat) {
    let ball: Point = self
    let best = Infinity
    for (const item of read.bludgers) {
      const gap = dist(self, item)
      if (gap < best) {
        best = gap
        ball = item
      }
    }
    return face(self, ball, true)
  }

  if (iron.evade) {
    return act(steer(self, iron.evade, { thrust: true, boost: false }), { bat: false })
  }

  const enemy = read.carrier >= 0 && planBySeat(read.carrier).team !== read.team ? read.riders[read.carrier] : null
  const style = tactics[read.level]
  const home = read.team === 0 ? 1 : -1
  const s = getWorldScale()
  const ball = read.quaffle
  const ally = read.carrier >= 0 && !enemy ? read.riders[read.carrier] : null
  if (read.carrier === read.seat) {
    if (mate && (read.role === 'goalie' || read.role === 'defender')) {
      return act(steer(self, mate, { brake: true }), { pass: true })
    }
    return playBall(read, tune, mate, enemies, iron.near)
  }
  if (enemy || read.carrier < 0) {
    const cover = read.role === 'goalie' && !nearOwnHoop(read.team, self) ? null : coverShot(read)
    if (cover) {
      if (enemy && dist(self, enemy) < style.press) return { ...pressure(read, enemy), defend: cover.defend }
      return cover
    }
  }
  if (
    enemy &&
    dist(self, enemy) < style.press &&
    (read.role !== 'seeker' || dist(self, enemy) < 7 || !read.snitch?.live)
  ) {
    return pressure(read, enemy)
  }
  // Keep the last two lines distinct even when the ball crosses midfield.
  if (read.role === 'goalie') {
    const ring = nearestHoop(ball, read.team === 0 ? 1 : 0)
    const threat = clamp((home * ball.z / s - 6) / 21, 0, 1)
    const spot = { x: ring.x * threat, y: 14.6*s + (ring.y - 14.6*s)*threat, z: ring.z - home * 8 }
    const gap = dist(self, spot)
    if (read.carrier < 0 && !ball.shotFlight && dist(self, ball) < 16) return chaseQuaffle(read, iron.near)
    if (gap < 7) return act(steer(self, ball, { brake: true }))
    return act(steer(self, spot, { thrust: gap > 24, brake: gap < 12, boost: gap > 45 && !iron.near }))
  }
  if (read.role === 'defender') {
    if (enemy && home * enemy.z > -4*s) return defend(read, iron.near)
    if (read.carrier < 0 && home * ball.z > 9*s && !ball.shotFlight) return chaseQuaffle(read, iron.near)
    const spot = { x: clamp(ball.x * .55, -13*s, 13*s), y: clamp(ball.y, 7*s, 14*s),
      z: home * clamp(18*s + home * ball.z * .32, 7*s, 28*s) }
    const gap = dist(self, spot)
    return act(steer(self, gap < 9 ? ball : spot, { brake: gap < 10, thrust: gap > 30 }))
  }
  if (read.role === 'wing') {
    const field = read.riders[read.team * 2]
    if (enemy) return pressure(read, enemy)
    if (ally) return support(read, ally, iron.near)
    if (field && dist(field, ball) + 8 < dist(self, ball) && dist(self, ball) > 25) {
      return support(read, field, iron.near)
    }
    return chaseQuaffle(read, iron.near)
  }
  if (read.role === 'seeker' && read.snitch?.live) {
    // A final catch while down by more than its value would concede the match.
    // Otherwise break pursuit only for a nearby emergency or a passing outlet.
    const close = dist(self, read.snitch) < 25
    const help = read.level !== 'easy' && !close
    const attacking = ally && read.riders.length > 4 && !close && home * ally.z < 0
    const underPressure = ally && help && dist(self, ally) < 85 && enemies.some(e => dist(e, ally) < 12)
    if (ally && (read.needGoal || attacking || underPressure)) {
      return support(read, ally, iron.near)
    }
    if (enemy && (read.needGoal || (help && nearOwnHoop(read.team, self) &&
        dist(enemy, nearestHoop(enemy, planBySeat(read.carrier).team)) < 85))) {
      return defend(read, iron.near)
    }
    if (read.needGoal) return chaseQuaffle(read, iron.near)
    return chaseSnitch(read, tune, iron.near)
  }

  if (read.carrier < 0) return chaseQuaffle(read, iron.near)

  if (ally) return support(read, ally, iron.near)

  return defend(read, iron.near)
}

function chaseSnitch(read: BotRead, tune: AiTuning, iron: boolean): BotAct {
  const self = read.self
  const mote = read.snitch
  if (!mote?.live) {
    const home = { x: 0, y: 12 * getWorldScale(), z: self.z * 0.4 }
    return act(steer(self, home, { thrust: true, boost: false }))
  }
  const lead = 0.22
  const target = {
    x: mote.x + mote.vx * lead,
    y: mote.y + mote.vy * lead,
    z: mote.z + mote.vz * lead,
  }
  const gap = dist(self, mote)
  const ease = tune.catchEase
  const arriveSlow = gap < ease
  const air = Math.hypot(self.speed, self.slip)
  let thrust = gap > 4
  let brake = false
  if (arriveSlow) {
    if (air > mote.speed + 3) {
      brake = true
      thrust = false
    } else if (air < mote.speed - 3) thrust = true
    else thrust = gap > 1.2
  }
  const recover = air < FLIGHT.cruise - 8 && !arriveSlow
  const boost = wantBoost(read.level, gap, self.boost, { recover, arriveSlow, iron })
  return act(steer(self, target, { thrust, brake, boost }))
}

// A guarded lane can cost more than a longer flight to an open ring.
export function attackRing(read: BotRead, enemies: readonly FlightState[]) {
  const self = read.self
  const nearest = nearestHoop(self, read.team)
  if (read.level === 'easy' || dist(self, nearest) > 125) return nearest
  const cost = (h: HoopMark) => {
    const gap = dist(self, h)
    const blocked = laneBlocked(self, h, enemies, 6) || enemies.some((e) => dist(e, h) < 12)
    const turn = aimAngle(self, h)
    return gap + turn * 18 + (blocked ? (read.level === 'hard' ? 65 : 35) : 0)
  }
  let best = nearest
  let score = cost(best)
  for (const h of hoopMarks()) {
    if (h.facing !== nearest.facing) continue
    const candidate = cost(h)
    if (candidate < score) {
      best = h
      score = candidate
    }
  }
  return best
}

function playBall(
  read: BotRead,
  tune: AiTuning,
  mate: FlightState | undefined,
  enemies: readonly FlightState[],
  iron: boolean,
): BotAct {
  const self = read.self
  const scale = getWorldScale()
  const hoop = attackRing(read, enemies)
  // Re-enter from the scoring side after an overshoot.
  if ((hoop.z - self.z) * hoop.facing < 0) {
    const reset = { x: hoop.x, y: hoop.y, z: hoop.z - hoop.facing * 52 }
    return act(steer(self, reset, { thrust: true }))
  }
  const mine = shotQuality(self, read.team, enemies)
  const theirs = mate ? shotQuality(mate, read.team, enemies) : 0
  const pass = mate !== undefined && theirs > mine + tune.passMargin
  if (pass) {
    const cmd = steer(self, mate, { thrust: dist(self, mate) > 18 * scale, boost: false })
    return act(cmd, { pass: true })
  }

  const range = (read.level === 'hard' ? 28 : SHOOT_RANGE) * scale
  const gap = dist(self, hoop)
  const pressure = enemies.some((enemy) => dist(self, enemy) < 7)
  const openLane = !laneBlocked(self, hoop, enemies, 8)
  const style = tactics[read.level]
  if (gap < range && openLane) {
    const aligned = aimAngle(self, hoop) <= tune.shootSlop
    if (aligned)
      return act(holdShot(self), {
        shoot: true,
        shootLeft: gap < 32 || (pressure && gap < 55) ? style.close : style.hold,
      })
    return act(steer(self, hoop, { thrust: gap > 16 * scale, brake: gap < 10, boost: false }))
  }

  if (read.role === 'seeker' && mate) {
    return act(steer(self, mate, { thrust: true, boost: false }), { pass: true })
  }

  const far = gap > 14 * scale
  const recover = Math.hypot(self.speed, self.slip) < FLIGHT.cruise - 8
  const boost = wantBoost(read.level, gap, self.boost, { recover, arriveSlow: false, iron })
  return act(steer(self, hoop, { thrust: far || recover, boost }))
}

function chaseQuaffle(read: BotRead, iron: boolean): BotAct {
  const self = read.self
  const ball = read.quaffle
  const lead = 0.2
  const target = { x: ball.x + ball.vx * lead, y: ball.y + ball.vy * lead, z: ball.z + ball.vz * lead }
  const gap = dist(self, target)
  const air = Math.hypot(self.speed, self.slip)
  const ballSpeed = Math.hypot(ball.vx, ball.vy, ball.vz)
  const closing = Math.abs(air - ballSpeed)
  let thrust = gap > 8
  let brake = false
  if (gap < (read.level === 'easy' ? 24 : 14)) {
    thrust = air < 18 && gap > 2
    brake = air > 20 || (gap < 6 && closing > 16)
  }
  // Use the look input for the final turn so a rider cannot orbit a slow ball.
  // Spread the correction across a reaction period and keep enough speed for lift.
  if (gap < 22 && ballSpeed < 12) {
    const reaction = AI_LEVEL[read.level].react
    const turn = Math.atan2(target.x - self.x, self.z - target.z) - self.yaw
    const delta = Math.atan2(Math.sin(turn), Math.cos(turn))
    const cmd = steer(self, target, { brake: air > 19 && gap > 5, thrust: air < 12 })
    cmd.yaw = 0
    cmd.lookYaw = clamp((delta * TICK_DT) / reaction, -0.22, 0.22)
    cmd.lift = clamp((target.y - self.y) / 8, -0.65, 0.65)
    return act(cmd)
  }
  const arriveSlow = gap < 14
  const recover = air < FLIGHT.cruise - 8 && gap > 20
  const boost = wantBoost(read.level, gap, self.boost, { recover, arriveSlow, iron })
  return act(steer(self, target, { thrust, brake, boost }))
}

function support(read: BotRead, mate: FlightState, iron: boolean): BotAct {
  const hoop = nearestHoop(mate, read.team)
  const right = flightRight(mate)
  const along = Math.min(0.42, 55 / Math.max(1, dist(mate, hoop)))
  const spread = read.level === 'easy' ? 6 : read.level === 'hard' ? 10 : 8
  const lane = read.role === 'wing' ? -1 : read.role === 'seeker' ? 1 : (mate.x > 0 ? -1 : 1)
  const side = spread * getWorldScale() * lane
  const spot = {
    x: mate.x + (hoop.x - mate.x) * along + right.x * side,
    y: mate.y + (hoop.y - mate.y) * along,
    z: mate.z + (hoop.z - mate.z) * along + right.z * side,
  }
  const gap = dist(read.self, spot)
  const recover = Math.hypot(read.self.speed, read.self.slip) < FLIGHT.cruise - 8
  const boost = wantBoost(read.level, gap, read.self.boost, { recover, arriveSlow: gap < 12, iron })
  return act(steer(read.self, spot, { thrust: gap > 10, brake: gap < 6, boost }))
}

function defend(read: BotRead, iron: boolean): BotAct {
  const carrier = read.riders[read.carrier]
  if (!carrier) return chaseQuaffle(read, iron)
  const attack = planBySeat(read.carrier).team
  const hoop = nearestHoop(carrier, attack)
  const dx = hoop.x - carrier.x
  const dy = hoop.y - carrier.y
  const dz = hoop.z - carrier.z
  const span = Math.hypot(dx, dy, dz) || 1
  // When close enough to beat the ball back, take the inside line to the ring.
  const cover = read.level !== 'easy' && span < 110 && dist(read.self, hoop) < span + 10
  const stand = cover ? Math.max(0, span - 9) : Math.min(8 * getWorldScale(), span * 0.45)
  const t = stand / span
  const lead = read.level === 'easy' ? 0 : (1 - t) * Math.min(0.32, span / 250)
  const velocity = flyerVelocity(carrier)
  const spot = {
    x: carrier.x + dx * t + velocity.x * lead,
    y: carrier.y + dy * t + velocity.y * lead,
    z: carrier.z + dz * t + velocity.z * lead,
  }
  const gap = dist(read.self, spot)
  const recover = Math.hypot(read.self.speed, read.self.slip) < FLIGHT.cruise - 8
  const boost = wantBoost(read.level, gap, read.self.boost, { recover, arriveSlow: gap < 10, iron })
  return act(steer(read.self, spot, { thrust: gap > 8, brake: gap < 5, boost }))
}
