import { ARENA } from './arena.ts'
import type { FlightCmd, FlightState } from './flight.ts'
import { flightForward, flightRight } from './flight.ts'
import { clamp } from './math.ts'
import type { SeatFollow } from './possession.ts'
import {
  add,
  angleBetween,
  cross,
  dot,
  length,
  normalize,
  QUAFFLE,
  scale as scaleVec,
  sub,
  type QuaffleState,
  type Vec,
} from './quaffle.ts'
import { getWorldScale } from './scale.ts'

/**
 * Two iron balls and a bat.
 * Orbit size, height, and the aim range grow with the stadium.
 * The ball, the bat reach, and the rider stay at 1×, same as the quaffle.
 * Speeds stay in meters per second.
 */
export const BLUDGER = {
  radius: 0.28,
  /** Rider body used for a hit. The broom stays this size at every stadium scale. */
  body: 0.6,
  orbitRadius: 18,
  orbitHeight: 9,
  orbitSpeed: 10,
  swingSeconds: 0.2,
  windowStart: 0.06,
  windowEnd: 0.16,
  arcRad: (70 * Math.PI) / 180,
  /** Meters from the flyer to a ball the bat can reach. */
  reach: 1.5,
  hitSpeed: 38,
  homeTurn: 1.6,
  homeSeconds: 2.2,
  ownImmunity: 0.4,
  aimCone: (12 * Math.PI) / 180,
  /** Meters. A rider farther than this is not tagged. Grows with the stadium. */
  aimRange: 45,
  knockback: 16,
  stickScale: 0.35,
  stickSeconds: 0.45,
  warnSeconds: 0.4,
  /** One pass through a flyer is one hit. */
  contactGap: 0.45,
} as const

export function orbitRadius(): number {
  return BLUDGER.orbitRadius * getWorldScale()
}

export function orbitHeight(): number {
  return BLUDGER.orbitHeight * getWorldScale()
}

export function aimRange(): number {
  return BLUDGER.aimRange * getWorldScale()
}

export interface BludgerState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** +1 travels the orbit one way, −1 the other. */
  orbit: 1 | -1
  mode: 'idle' | 'live' | 'return'
  /** Seconds since the bat sent it. */
  live: number
  /** Flyer it is turning toward, or −1. */
  target: number
  /** Flyer who last struck it, or −1. */
  striker: number
  /** Seconds that flyer cannot be hit by this ball. */
  immune: number
  /** Seconds until this ball can hit that flyer again. Index is the rider. */
  quiet: number[]
}

export interface SwingState {
  /** Seconds into the swing. −1 when the bat is at rest. */
  time: number
  /** Balls already struck during this swing. */
  struck: number[]
}

export interface RiderGuard {
  /** Multiplier on look and stick. 1 when the flyer is clear. */
  stick: number
  stickTime: number
  /** Seconds of the incoming flash still showing. */
  warn: number
}

export interface BludgerInput {
  dt: number
  /** Edge. Starts a swing when the bat is at rest. */
  swing: boolean
  /** Where a struck ball is sent. */
  aim: Vec
  /** The nose. The bat's arc is measured from this. */
  nose: Vec
  striker: number
  riders: readonly Vec[]
  /** More swings this step. The balls still move once. */
  swings?: readonly { swing: SwingState; aim: Vec; nose: Vec; striker: number; edge: boolean }[]
}

export interface BludgerHit {
  rider: number
  bludger: number
  knock: Vec
}

export interface BludgerStepResult {
  hits: BludgerHit[]
  struck: number[]
}

export function createSwing(): SwingState {
  return { time: -1, struck: [] }
}

export function createRiderGuards(count = 2): RiderGuard[] {
  return Array.from({ length: count }, () => ({ stick: 1, stickTime: 0, warn: 0 }))
}

function ballVec(b: BludgerState): Vec {
  return { x: b.x, y: b.y, z: b.z }
}

function placeIdle(b: BludgerState, angle: number): void {
  const radius = orbitRadius()
  const height = orbitHeight()
  b.x = Math.cos(angle) * radius
  b.y = height
  b.z = Math.sin(angle) * radius
  b.vx = -Math.sin(angle) * b.orbit * BLUDGER.orbitSpeed
  b.vy = 0
  b.vz = Math.cos(angle) * b.orbit * BLUDGER.orbitSpeed
  b.mode = 'idle'
  b.live = 0
  b.target = -1
}

function makeBall(orbit: 1 | -1, angle: number): BludgerState {
  const ball: BludgerState = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    orbit,
    mode: 'idle',
    live: 0,
    target: -1,
    striker: -1,
    immune: 0,
    quiet: [0, 0],
  }
  placeIdle(ball, angle)
  return ball
}

/** One ball on each side of the pitch, traveling opposite ways. */
export function createBludgers(): [BludgerState, BludgerState] {
  return [makeBall(1, 0), makeBall(-1, Math.PI)]
}

/** Keep a ball on the same spot of the pitch when the stadium scale changes. */
export function rescaleBludgers(balls: readonly BludgerState[], prev: number, next: number): void {
  if (!(prev > 0) || prev === next) return
  const k = next / prev
  for (const ball of balls) {
    ball.x *= k
    ball.y *= k
    ball.z *= k
  }
}

function rotateAround(v: Vec, axis: Vec, ang: number): Vec {
  const c = Math.cos(ang)
  const s = Math.sin(ang)
  const d = dot(axis, v)
  const cr = cross(axis, v)
  return {
    x: v.x * c + cr.x * s + axis.x * d * (1 - c),
    y: v.y * c + cr.y * s + axis.y * d * (1 - c),
    z: v.z * c + cr.z * s + axis.z * d * (1 - c),
  }
}

/** Unit `from` turned toward unit `to` by at most `maxRad`. */
export function rotateToward(from: Vec, to: Vec, maxRad: number): Vec {
  const ang = angleBetween(from, to)
  if (ang < 1e-5 || maxRad >= ang - 1e-8) return to
  const axis = cross(from, to)
  const alen = length(axis)
  if (alen < 1e-8) return to
  return rotateAround(from, scaleVec(axis, 1 / alen), maxRad)
}

/**
 * The bat connects when the ball's center is inside the reach and inside the
 * 70° arc in front of the nose. Reach is measured from the flyer.
 */
export function batConnects(nose: Vec, flyer: Vec, ball: Vec): boolean {
  const to = sub(ball, flyer)
  const dist = length(to)
  if (dist > BLUDGER.reach + BLUDGER.radius) return false
  if (dist < 1e-3) return true
  return angleBetween(nose, to) <= BLUDGER.arcRad * 0.5 + 1e-6
}

/** Closest flyer under the aim: within 12° and inside the scaled aim range. The striker is skipped. */
export function pickTarget(aim: Vec, from: Vec, striker: number, riders: readonly Vec[]): number {
  const range = aimRange()
  let best = -1
  let bestDist = range
  const dir = normalize(aim)
  for (let i = 0; i < riders.length; i++) {
    if (i === striker) continue
    const to = sub(riders[i], from)
    const dist = length(to)
    if (dist < 0.05 || dist > range || dist >= bestDist) continue
    if (angleBetween(dir, to) > BLUDGER.aimCone + 1e-6) continue
    bestDist = dist
    best = i
  }
  return best
}

function strike(ball: BludgerState, input: BludgerInput, guards: readonly RiderGuard[]): void {
  const dir = normalize(input.aim)
  ball.vx = dir.x * BLUDGER.hitSpeed
  ball.vy = dir.y * BLUDGER.hitSpeed
  ball.vz = dir.z * BLUDGER.hitSpeed
  ball.mode = 'live'
  ball.live = 0
  ball.striker = input.striker
  ball.immune = BLUDGER.ownImmunity
  const from = input.riders[input.striker] ?? ballVec(ball)
  ball.target = pickTarget(dir, from, input.striker, input.riders)
  const guard = ball.target >= 0 ? guards[ball.target] : undefined
  if (guard) guard.warn = BLUDGER.warnSeconds
}

function stepIdle(ball: BludgerState, dt: number): void {
  const radius = orbitRadius()
  let angle = Math.atan2(ball.z, ball.x)
  angle += ball.orbit * (BLUDGER.orbitSpeed / radius) * dt
  placeIdle(ball, angle)
}

function stepLive(ball: BludgerState, riders: readonly Vec[], dt: number): void {
  let dir = { x: ball.vx, y: ball.vy, z: ball.vz }
  if (length(dir) < 1e-4) dir = { x: 0, y: 0, z: -1 }
  else dir = normalize(dir)
  const target = ball.target >= 0 ? riders[ball.target] : undefined
  if (target) {
    const to = sub(target, ballVec(ball))
    if (length(to) > 0.05) dir = rotateToward(dir, normalize(to), BLUDGER.homeTurn * dt)
  }
  ball.vx = dir.x * BLUDGER.hitSpeed
  ball.vy = dir.y * BLUDGER.hitSpeed
  ball.vz = dir.z * BLUDGER.hitSpeed
  ball.x += ball.vx * dt
  ball.y += ball.vy * dt
  ball.z += ball.vz * dt
  ball.live += dt
  if (ball.live >= BLUDGER.homeSeconds) ball.mode = 'return'
}

function stepReturn(ball: BludgerState, dt: number): void {
  const radius = orbitRadius()
  const height = orbitHeight()
  const angle = Math.atan2(ball.z, ball.x)
  const correct = {
    x: Math.cos(angle) * radius - ball.x,
    y: height - ball.y,
    z: Math.sin(angle) * radius - ball.z,
  }
  const gap = length(correct)
  const tangent = {
    x: -Math.sin(angle) * ball.orbit,
    y: 0,
    z: Math.cos(angle) * ball.orbit,
  }
  const far = clamp(gap / radius, 0, 1)
  const inward = gap > 1e-4 ? scaleVec(correct, 1 / gap) : tangent
  const desiredDir = normalize({
    x: tangent.x * (1 - far) + inward.x * far,
    y: tangent.y * (1 - far) + inward.y * far,
    z: tangent.z * (1 - far) + inward.z * far,
  })
  let dir = { x: ball.vx, y: ball.vy, z: ball.vz }
  dir = length(dir) < 1e-4 ? desiredDir : rotateToward(normalize(dir), desiredDir, BLUDGER.homeTurn * dt)
  const speed = BLUDGER.orbitSpeed + (BLUDGER.hitSpeed - BLUDGER.orbitSpeed) * far * 0.35
  ball.vx = dir.x * speed
  ball.vy = dir.y * speed
  ball.vz = dir.z * speed
  ball.x += ball.vx * dt
  ball.y += ball.vy * dt
  ball.z += ball.vz * dt
  if (gap < 2 && Math.abs(ball.y - height) < 2) {
    ball.mode = 'idle'
    ball.target = -1
    ball.live = 0
    placeIdle(ball, angle)
  }
}

function contain(ball: BludgerState): void {
  const scale = getWorldScale()
  const maxY = ARENA.maxY * scale
  const boundX = ARENA.boundX * scale
  const boundZ = ARENA.boundZ * scale
  if (ball.y < BLUDGER.radius) {
    ball.y = BLUDGER.radius
    if (ball.vy < 0) ball.vy = 0
  }
  if (ball.y > maxY) {
    ball.y = maxY
    if (ball.vy > 0) ball.vy = 0
  }
  const e = Math.hypot(ball.x / boundX, ball.z / boundZ)
  if (e > 1) {
    ball.x /= e
    ball.z /= e
    const nx = ball.x / (boundX * boundX)
    const nz = ball.z / (boundZ * boundZ)
    const nlen = Math.hypot(nx, nz) || 1
    const inx = nx / nlen
    const inz = nz / nlen
    const outward = ball.vx * inx + ball.vz * inz
    if (outward > 0) {
      ball.vx -= outward * inx
      ball.vz -= outward * inz
    }
  }
}

function segmentHits(prev: Vec, next: Vec, point: Vec, radius: number): boolean {
  const ab = sub(next, prev)
  const len2 = dot(ab, ab)
  let t = 0
  if (len2 > 1e-12) t = clamp(dot(sub(point, prev), ab) / len2, 0, 1)
  const closest = add(prev, scaleVec(ab, t))
  return length(sub(point, closest)) <= radius + 1e-6
}

function decayGuards(guards: readonly RiderGuard[], dt: number): void {
  for (const guard of guards) {
    guard.warn = Math.max(0, guard.warn - dt)
    if (guard.stickTime > 0) {
      guard.stickTime = Math.max(0, guard.stickTime - dt)
      if (guard.stickTime <= 0) guard.stick = 1
    }
  }
}

/**
 * One step for both balls and the bat.
 * A swing knocks a ball that sits in the arc. A ball whose path meets a flyer knocks that flyer.
 */
export function stepBludgers(
  balls: readonly BludgerState[],
  swing: SwingState,
  guards: readonly RiderGuard[],
  input: BludgerInput,
): BludgerStepResult {
  const dt = Math.max(0, input.dt)
  decayGuards(guards, dt)
  for (const ball of balls) {
    ball.immune = Math.max(0, ball.immune - dt)
    for (let i = 0; i < ball.quiet.length; i++) ball.quiet[i] = Math.max(0, ball.quiet[i] - dt)
  }

  const actors = [
    { swing, aim: input.aim, nose: input.nose, striker: input.striker, edge: input.swing },
    ...(input.swings ?? []),
  ]
  const struck: number[] = []
  for (const actor of actors) {
    if (actor.swing.time < 0 && actor.edge) {
      actor.swing.time = 0
      actor.swing.struck = []
    }
    if (actor.swing.time < 0) continue
    const prev = actor.swing.time
    actor.swing.time += dt
    const inWindow = prev < BLUDGER.windowEnd && actor.swing.time > BLUDGER.windowStart
    const from = input.riders[actor.striker]
    if (inWindow && from) {
      for (let i = 0; i < balls.length; i++) {
        if (actor.swing.struck.includes(i)) continue
        if (!batConnects(actor.nose, from, ballVec(balls[i]))) continue
        strike(balls[i], { ...input, aim: actor.aim, nose: actor.nose, striker: actor.striker }, guards)
        actor.swing.struck.push(i)
        struck.push(i)
      }
    }
    if (actor.swing.time >= BLUDGER.swingSeconds) actor.swing.time = -1
  }

  const hits: BludgerHit[] = []
  const touch = BLUDGER.body + BLUDGER.radius
  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i]
    const prev = ballVec(ball)
    if (ball.mode === 'idle') stepIdle(ball, dt)
    else if (ball.mode === 'live') stepLive(ball, input.riders, dt)
    else stepReturn(ball, dt)
    contain(ball)
    const next = ballVec(ball)
    for (let rider = 0; rider < input.riders.length; rider++) {
      while (ball.quiet.length <= rider) ball.quiet.push(0)
      if (ball.quiet[rider] > 0) continue
      if (rider === ball.striker && ball.immune > 0) continue
      if (!segmentHits(prev, next, input.riders[rider], touch)) continue
      ball.quiet[rider] = BLUDGER.contactGap
      const speed = Math.hypot(ball.vx, ball.vy, ball.vz) || 1
      const knock = {
        x: (ball.vx / speed) * BLUDGER.knockback,
        y: (ball.vy / speed) * BLUDGER.knockback,
        z: (ball.vz / speed) * BLUDGER.knockback,
      }
      const guard = guards[rider]
      if (guard) {
        guard.stick = BLUDGER.stickScale
        guard.stickTime = BLUDGER.stickSeconds
      }
      hits.push({ rider, bludger: i, knock })
    }
  }
  return { hits, struck }
}

/**
 * Add 16 m/s along `knock` to the broom without replacing the flight integrator.
 * Forward speed, lateral slip, and vertical speed split the same world vector.
 */
export function applyKnock(state: FlightState, knock: Vec): void {
  const forward = flightForward(state)
  const right = flightRight(state)
  const along = knock.x * forward.x + knock.y * forward.y + knock.z * forward.z
  const slip = knock.x * right.x + knock.y * right.y + knock.z * right.z
  state.speed += along
  state.slip += slip
  state.vy += knock.y - forward.y * along
}

/** Look and stick shrink. Thrust, brake, and boost stay so the recovery is still a flight input. */
export function scaleStick(cmd: FlightCmd, stick: number): FlightCmd {
  if (stick >= 0.999) return cmd
  return {
    ...cmd,
    lookYaw: cmd.lookYaw * stick,
    lookPitch: cmd.lookPitch * stick,
    yaw: cmd.yaw * stick,
    pitch: cmd.pitch * stick,
    strafe: cmd.strafe * stick,
    lift: cmd.lift * stick,
  }
}

/**
 * A hit drops a carried quaffle with the flyer's velocity.
 * The seat does not change, and the batter does not take the ball.
 */
export function dropFromHit(q: QuaffleState, follow: SeatFollow, rider: number, vel: Vec): boolean {
  if (!q.carried || follow.carrier !== rider) return false
  q.carried = false
  q.charge = 0
  q.passFlight = false
  q.shotFlight = false
  q.lob = -1
  q.vx = vel.x
  q.vy = vel.y
  q.vz = vel.z
  q.lock = QUAFFLE.releaseLock
  follow.carrier = -1
  follow.passTo = -1
  follow.passTime = 0
  return true
}
