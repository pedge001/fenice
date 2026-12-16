import type { FlightCmd, FlightState } from './flight.ts'
import { stepFlight, createFlightState, flightForward, flightRight } from './flight.ts'
import { clamp } from './math.ts'
import { getWorldScale } from './scale.ts'
import {
  add,
  dot,
  length,
  normalize,
  passExitSpeed,
  QUAFFLE,
  scale,
  stepQuaffle,
  sub,
  type QuaffleState,
  type Vec,
} from './quaffle.ts'

/**
 * Field seat follows the quaffle.
 * A pass or a catch that puts the ball on the other flyer moves the camera and the inputs onto them.
 * The blend is 0.18 s. Loose balls and shots do not switch seats.
 */
export const POSSESSION = {
  blendSeconds: 0.18,
  /** Ahead of the lead flyer, in 1× meters. Multiplied by the world scale. */
  ahead: 4.8,
  /** Off the nose, in 1× meters. The angle stays inside a tall phone's view. */
  side: 1.05,
  /** Above the lead, in 1× meters. Multiplied by the world scale. */
  lift: 1.35,
  /** The teammate faces off the lead heading, so the swapped view looks another way. */
  yawOffset: 0.62,
  /** Stop waiting on an aimed pass that never arrives. */
  passWatch: 3,
} as const

export interface SeatFollow {
  /** Flyer the camera and the inputs follow. */
  seat: number
  /** Flyer holding the quaffle, or −1 when it is loose. */
  carrier: number
  /** Seconds left in the camera blend. 0 when the view is on the seat. */
  blend: number
  /** Flyer an in-flight pass was aimed at, or −1. */
  passTo: number
  passTime: number
}

export interface RiderBody {
  pos: Vec
  vel: Vec
  nose: Vec
  anchor: Vec
  aim: Vec
  speed: number
}

export interface PossessionInput {
  dt: number
  pass: boolean
  shootHeld: boolean
  /** Client hold, forwarded only for the carrier. */
  shootHold?: number
  flyers: [RiderBody, RiderBody]
}

export interface ViewPose {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

export function createSeatFollow(): SeatFollow {
  return { seat: 0, carrier: -1, blend: 0, passTo: -1, passTime: 0 }
}

export function otherFlyer(seat: number): number {
  return seat === 0 ? 1 : 0
}

/** Cruise. No stick, no brake, no boost. This is the whole teammate. */
export function idleCommand(): FlightCmd {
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

/** Second flyer, ahead and to the right of `lead`, so a pass can meet them. Offsets grow with the stadium. */
export function createTeammateState(lead: FlightState = createFlightState()): FlightState {
  const mate = createFlightState()
  const nose = flightForward(lead)
  const right = flightRight(lead)
  const s = getWorldScale()
  const ahead = POSSESSION.ahead * s
  const side = POSSESSION.side * s
  mate.x = lead.x + nose.x * ahead + right.x * side
  mate.y = lead.y + POSSESSION.lift * s
  mate.z = lead.z + nose.z * ahead + right.z * side
  mate.yaw = lead.yaw + POSSESSION.yawOffset
  mate.pitch = 0
  mate.roll = 0
  mate.speed = lead.speed
  mate.slip = 0
  mate.vy = 0
  mate.boost = lead.boost
  return mate
}

// A called AI receiver brakes to meet the pass. Simulate the same stop for
// the aim marker and the throw, including drift and residual climb.
export const receiveCommand = { ...idleCommand(), brake: 1 }
export function receivePoint(from: Vec, speed: number, rider: FlightState, dt: number): Vec {
  const pose = { ...rider }
  for (let t = dt; t <= 2; t += dt) {
    stepFlight(pose, receiveCommand, dt)
    if (length(sub(pose, from)) <= speed * t || (!pose.speed && !pose.slip && !pose.vy)) break
  }
  return pose
}

export function flyerVelocity(state: FlightState): Vec {
  const nose = flightForward(state)
  const right = flightRight(state)
  return {
    x: nose.x * state.speed + right.x * state.slip,
    y: nose.y * state.speed + state.vy,
    z: nose.z * state.speed + right.z * state.slip,
  }
}

/** Rig-local point in world space. Roll is ignored; the live rig is used in the renderer. */
export function riderPoint(state: { x: number; y: number; z: number; yaw: number; pitch: number }, local: Vec): Vec {
  const f = flightForward(state)
  const right = flightRight(state)
  const up = {
    x: right.y * f.z - right.z * f.y,
    y: right.z * f.x - right.x * f.z,
    z: right.x * f.y - right.y * f.x,
  }
  return {
    x: state.x + right.x * local.x + up.x * local.y - f.x * local.z,
    y: state.y + right.y * local.x + up.y * local.y - f.y * local.z,
    z: state.z + right.z * local.x + up.z * local.y - f.z * local.z,
  }
}

/** Signed shortest yaw delta, in (−π, π]. */
export function shortestTurn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

/** Position lerp, shortest-arc yaw, pitch ease. `t` is 0 at `from` and 1 at `to`. */
export function mixPose(from: ViewPose, to: ViewPose, t: number): ViewPose {
  const u = clamp(t, 0, 1)
  return {
    x: from.x + (to.x - from.x) * u,
    y: from.y + (to.y - from.y) * u,
    z: from.z + (to.z - from.z) * u,
    yaw: from.yaw + shortestTurn(from.yaw, to.yaw) * u,
    pitch: from.pitch + (to.pitch - from.pitch) * u,
  }
}

/**
 * Seconds until a ball leaving `from` at `speed` meets a flyer at `pos` moving at `vel`.
 * Falls back to the 0.28 s lead when there is no future meeting.
 */
export function interceptTime(from: Vec, speed: number, pos: Vec, vel: Vec): number {
  const r = sub(pos, from)
  const a = dot(vel, vel) - speed * speed
  const b = 2 * dot(r, vel)
  const c = dot(r, r)
  const ok = (t: number) => t > 0.04 && t < 4
  if (Math.abs(a) < 1e-4) {
    if (Math.abs(b) < 1e-6) return QUAFFLE.passLeadSeconds
    const t = -c / b
    return ok(t) ? t : QUAFFLE.passLeadSeconds
  }
  const disc = b * b - 4 * a * c
  if (disc < 0) return QUAFFLE.passLeadSeconds
  const root = Math.sqrt(disc)
  const times = [(-b - root) / (2 * a), (-b + root) / (2 * a)].filter(ok).sort((p, q) => p - q)
  return times[0] ?? QUAFFLE.passLeadSeconds
}

/**
 * Direction of a pass aimed at the other flyer, not at the camera.
 * `pos` is that flyer's world position, already placed by the world scale.
 */
export function passLead(from: Vec, speed: number, pos: Vec, vel: Vec, aim?: Vec): Vec {
  const meet = add(pos, scale(vel, interceptTime(from, speed, pos, vel)))
  if (!aim) return meet
  const offset = sub(meet, from)
  const ray = normalize(aim)
  if (dot(normalize(offset), ray) < 0.96) return meet
  // Aim slightly ahead or behind the lead without pushing it outside catch reach.
  const adjust = sub(scale(ray, length(offset)), offset)
  return add(meet, scale(adjust, Math.min(0.4, 0.55 / Math.max(0.001, length(adjust)))))
}
export function passDirection(from: Vec, speed: number, pos: Vec, vel: Vec, aim?: Vec): Vec {
  const meet = passLead(from, speed, pos, vel, aim)
  const delta = sub(meet, from)
  if (length(delta) < 1e-4) {
    const fallback = sub(pos, from)
    if (length(fallback) < 1e-4) return { x: 0, y: 0, z: -1 }
    return normalize(fallback)
  }
  return normalize(delta)
}

/** True when this step's segment comes inside the catch radius of a flyer. */
export function segmentHitsRider(prev: Vec, next: Vec, rider: Vec, radius = QUAFFLE.catchRadius): boolean {
  const ab = sub(next, prev)
  const len2 = dot(ab, ab)
  let t = 0
  if (len2 > 1e-12) t = clamp(dot(sub(rider, prev), ab) / len2, 0, 1)
  const point = add(prev, scale(ab, t))
  return length(sub(rider, point)) <= radius + 1e-6
}

/** Move the controlled seat onto `flyer` if they are not already it. */
export function takePossession(follow: SeatFollow, flyer: number): boolean {
  follow.carrier = flyer
  follow.passTo = -1
  follow.passTime = 0
  if (flyer === follow.seat) return false
  follow.seat = flyer
  follow.blend = POSSESSION.blendSeconds
  return true
}

function receiveQuaffle(q: QuaffleState): void {
  q.carried = true
  q.passFlight = false
  q.shotFlight = false
  q.lob = -1
  q.charge = 0
  q.vx = 0
  q.vy = 0
  q.vz = 0
}

function clearBall(follow: SeatFollow): void {
  follow.carrier = -1
  follow.passTo = -1
  follow.passTime = 0
}

function decayBlend(follow: SeatFollow, dt: number): void {
  if (follow.blend <= 0) return
  follow.blend = Math.max(0, follow.blend - dt)
}

/**
 * One quaffle step plus the seat rule.
 * Returns true when the controlled seat changes.
 * The caller keeps flying `follow.seat` and blends the camera while `follow.blend` is positive.
 */
export function stepPossession(follow: SeatFollow, q: QuaffleState, input: PossessionInput): boolean {
  const seat = follow.seat
  const holder = follow.carrier >= 0 ? follow.carrier : seat
  const body = input.flyers[holder]
  const passing = input.pass && q.carried && follow.carrier === seat
  let aim = body.aim
  if (passing) {
    const mate = input.flyers[otherFlyer(seat)]
    aim = passDirection(body.anchor, passExitSpeed(body.speed), mate.pos, mate.vel, body.aim)
  }
  const prev = { x: q.x, y: q.y, z: q.z }
  const wasCarried = q.carried
  const score = q.score
  const shooting = q.carried && follow.carrier === seat
  stepQuaffle(q, {
    dt: input.dt,
    anchor: body.anchor,
    aim,
    nose: body.nose,
    rider: body.pos,
    riderVel: body.vel,
    carrierSpeed: body.speed,
    pass: passing,
    shootHeld: input.shootHeld && shooting,
    shootHold: shooting ? input.shootHold : undefined,
  })

  if (q.score !== score) {
    clearBall(follow)
    decayBlend(follow, input.dt)
    return false
  }

  let swapped = false
  if (wasCarried && !q.carried && q.passFlight) {
    follow.carrier = -1
    follow.passTo = otherFlyer(seat)
    follow.passTime = 0
  } else if (wasCarried && !q.carried) {
    clearBall(follow)
  } else if (!wasCarried && q.carried) {
    swapped = takePossession(follow, seat)
  }

  if (!q.carried && follow.passTo >= 0) {
    const target = input.flyers[follow.passTo]
    if (segmentHitsRider(prev, q, target.pos, QUAFFLE.receiveRadius)) {
      receiveQuaffle(q)
      swapped = takePossession(follow, follow.passTo) || swapped
    } else {
      follow.passTime += input.dt
      const dropped = !q.passFlight && q.lob < 0 && follow.passTime > 0.45
      if (follow.passTime > POSSESSION.passWatch || dropped) {
        follow.passTo = -1
        follow.passTime = 0
      }
    }
  }

  decayBlend(follow, input.dt)
  return swapped
}
