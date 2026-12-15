import { nearOwnHoop } from './defense.ts'
import type { BoostPad } from './boost-pads.ts'
import { BLUDGER } from './bludger.ts'
import { FLIGHT, flightForward, flightRight, type FlightCmd, type FlightState } from './flight.ts'
import { hoopMarks, type HoopMark } from './hoop-marks.ts'
import { planBySeat, teammateSeat, type SeatJob, type TeamId } from './match-plan.ts'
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
  /** Boost to close a gap at least this long, in 1× meters. */
  boostGap: number
  /** Refuse boost below this fraction of the meter. Higher keeps more in reserve. */
  minBoost: number
  /** Start matching the snitch's speed inside this gap, in 1× meters. */
  catchEase: number
}

export const AI_LEVEL: Record<AiLevel, AiTuning> = {
  easy: { react: 0.3, shootSlop: 0.22, passMargin: 0.28, boostGap: 16, minBoost: 0.06, catchEase: 3 },
  normal: { react: 0.2, shootSlop: 0.15, passMargin: 0.12, boostGap: 9, minBoost: 0.2, catchEase: 8 },
  hard: { react: 0.1, shootSlop: 0.07, passMargin: 0.04, boostGap: 5, minBoost: 0.32, catchEase: 14 },
}

const SHOT_HOLD = { easy: 0.27, normal: 0.36, hard: 0.45 }

const SHOOT_RANGE = 22
const EVADE = 7
const BAT_REACH = BLUDGER.reach + 0.45

export interface BotRead {
  pads?: readonly BoostPad[]
  seat: number
  team: TeamId
  role: SeatJob
  level: AiLevel
  self: FlightState
  riders: readonly FlightState[]
  carrier: number
  quaffle: { x: number; y: number; z: number; vx: number; vy: number; vz: number }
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

function steer(state: FlightState, target: Point, opts: { thrust?: boolean; brake?: boolean; boost?: boolean }): FlightCmd {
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
  if (meter < tune.minBoost) return false
  const gap1x = gap / getWorldScale()
  if (!opts.recover && gap1x < tune.boostGap) return false
  if (level !== 'hard') return opts.recover ? gap1x >= tune.boostGap : true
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

/** One held command. The match calls this on the level's reaction cadence. */
export function botCommand(read: BotRead): BotAct {
  const tune = AI_LEVEL[read.level]
  const self = read.self
  const iron = ironRead(self, read.bludgers)
  const mateIndex = teammateSeat(read.seat)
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
  if (enemy && dist(self, enemy) < 7) {
    const cmd = steer(self, enemy, {
      thrust: self.speed < enemy.speed,
      brake: self.speed > enemy.speed + 6,
      boost: false,
    })
    return {
      ...act(cmd),
      tackle: aimAngle(self, enemy) < 0.95 && dist(self, enemy) < 4.5,
      defend: nearOwnHoop(read.team, self),
    }
  }
  if (
    nearOwnHoop(read.team, self) &&
    read.carrier !== read.seat &&
    (enemy || read.carrier < 0) &&
    dist(self, read.quaffle) < 38
  ) {
    return { ...act(steer(self, read.quaffle, { thrust: false, brake: true, boost: false })), defend: true }
  }
  if (self.boost < 0.28 && read.pads && read.carrier !== read.seat) {
    const goal = read.role === 'seeker' && read.snitch?.live ? read.snitch : read.quaffle
    const direct = dist(self, goal)
    const pad = read.pads
      .filter((p) => p.live && dist(self, p) < 65 && dist(self, p) + dist(p, goal) < direct + 18)
      .sort((a, b) => dist(self, a) - dist(self, b))[0]
    if (pad && direct > 45) return act(steer(self, pad, { thrust: true, boost: false }))
  }
  if (read.role === 'seeker' && read.carrier !== read.seat && read.snitch?.live) {
    return chaseSnitch(read, tune, iron.near)
  }

  if (read.carrier === read.seat) {
    return playBall(read, tune, mate, enemies, iron.near)
  }

  if (read.carrier < 0) return chaseQuaffle(read, iron.near)

  if (read.carrier === mateIndex && mate) return support(read, mate, iron.near)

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
  const ease = tune.catchEase * getWorldScale()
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

function playBall(
  read: BotRead,
  tune: AiTuning,
  mate: FlightState | undefined,
  enemies: readonly FlightState[],
  iron: boolean,
): BotAct {
  const self = read.self
  const scale = getWorldScale()
  const hoop = nearestHoop(self, read.team)
  const mine = shotQuality(self, read.team, enemies)
  const theirs = mate ? shotQuality(mate, read.team, enemies) : 0
  const pass = mate !== undefined && theirs > mine + tune.passMargin
  if (pass) {
    const cmd = steer(self, mate, { thrust: dist(self, mate) > 18 * scale, boost: false })
    return act(cmd, { pass: true })
  }

  const range = SHOOT_RANGE * scale
  const gap = dist(self, hoop)
  const openLane = !laneBlocked(self, hoop, enemies, 8) && !enemies.some((enemy) => dist(self, enemy) < 8)
  if (gap < range && openLane) {
    const aligned = aimAngle(self, hoop) <= tune.shootSlop
    if (aligned) return act(holdShot(self), { shoot: true, shootLeft: SHOT_HOLD[read.level] })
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
  const arriveSlow = gap < 14
  const recover = air < FLIGHT.cruise - 8 && gap > 20
  const boost = wantBoost(read.level, gap, self.boost, { recover, arriveSlow, iron })
  return act(steer(self, target, { thrust, brake, boost }))
}

function support(read: BotRead, mate: FlightState, iron: boolean): BotAct {
  const hoop = nearestHoop(mate, read.team)
  const right = flightRight(mate)
  const along = 0.42
  const side = 8 * getWorldScale()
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
  const stand = Math.min(8 * getWorldScale(), span * 0.45)
  const t = stand / span
  const spot = {
    x: carrier.x + dx * t,
    y: carrier.y + dy * t,
    z: carrier.z + dz * t,
  }
  const gap = dist(read.self, spot)
  const recover = Math.hypot(read.self.speed, read.self.slip) < FLIGHT.cruise - 8
  const boost = wantBoost(read.level, gap, read.self.boost, { recover, arriveSlow: gap < 10, iron })
  return act(steer(read.self, spot, { thrust: gap > 8, brake: gap < 5, boost }))
}
