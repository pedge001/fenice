import { ARENA } from './arena.ts'
import { clamp } from './math.ts'
import { getWorldScale } from './scale.ts'

/**
 * Ember mote. It keeps to the pitch, jinks, and leaves a rider who gets close.
 * Only the seeker seat can catch it. The catch is 30 and the match ends.
 * Heights and the pitch ellipse are 1× measures multiplied by `getWorldScale()`.
 */
export const SNITCH = {
  /** Body of the mote, meters. The broom and the mote stay human-sized. */
  radius: 0.12,
  /** Center distance that counts as overlap. Not scaled. */
  overlap: 0.65,
  /** Overlap has to last this long. */
  hold: 0.1,
  /** Seeker airspeed within this of the mote. */
  speedWindow: 8,
  points: 30,
  speedMin: 24,
  speedMax: 32,
  retargetMin: 0.7,
  retargetMax: 1.4,
  /** Largest heading change on one retarget, radians. */
  turn: 1.3,
  /** A rider inside this distance biases the next heading away. Not scaled. */
  flee: 6,
  /** 1× meters. The live band is this times the world scale. */
  minY: 6,
  maxY: 28,
  /** Extra 1× meters outside the pitch ellipse. */
  margin: 10,
  /** The stepper can hold the mote until this second. The match passes 0. */
  matchRelease: 60,
} as const

/** Where solo releases the mote: ahead of the north-facing spawn, low in the band. */
const SPAWN = { x: 2, y: 6.5, z: 8 } as const

const PITCH_MAX = 0.42

export interface SnitchVolume {
  minY: number
  maxY: number
  rx: number
  rz: number
}

export interface RiderPoint {
  x: number
  y: number
  z: number
}

export interface SeekerBody extends RiderPoint {
  /** Airspeed the HUD shows. Compared with the mote's speed. */
  speed: number
}

export type SeatRole = 'field' | 'seeker'

export interface SnitchState {
  x: number
  y: number
  z: number
  yaw: number
  speed: number
  vx: number
  vy: number
  vz: number
  /** Seconds until the next heading. */
  wait: number
  /** Seconds the seeker has held the overlap at a matching speed. */
  contact: number
  live: boolean
  caught: boolean
  over: boolean
  /** Quaffle score frozen on the catch frame. */
  banked: number
  flash: number
  seed: number
  rng: number
}

export interface SnitchInput {
  dt: number
  /** Match clock. Solo play passes the frame time and `releaseAt` 0. */
  matchTime: number
  releaseAt: number
  riders: readonly RiderPoint[]
  /** Null when the controlled broom is not the seeker. */
  seeker: SeekerBody | null
  quaffleScore: number
}

export function snitchVolume(scale = getWorldScale()): SnitchVolume {
  return {
    minY: SNITCH.minY * scale,
    maxY: SNITCH.maxY * scale,
    rx: (ARENA.pitchRx + SNITCH.margin) * scale,
    rz: (ARENA.pitchRz + SNITCH.margin) * scale,
  }
}

export function snitchSpawn(scale = getWorldScale()): RiderPoint {
  return { x: SPAWN.x * scale, y: SPAWN.y * scale, z: SPAWN.z * scale }
}

export function matchScore(quaffleScore: number, snitch: Pick<SnitchState, 'over' | 'banked'>): number {
  return snitch.over ? snitch.banked + SNITCH.points : quaffleScore
}

/** The seeker broom stays put. The field seat still follows the quaffle. */
export function controlledFlyer(role: SeatRole, possessionSeat: number, seekerFlyer: number): number {
  return role === 'seeker' ? seekerFlyer : possessionSeat
}

export function createSnitchState(seed = 1): SnitchState {
  const spawn = snitchSpawn()
  const rng = seed >>> 0
  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: 0,
    speed: 28,
    vx: 0,
    vy: 0,
    vz: 0,
    wait: 1,
    contact: 0,
    live: false,
    caught: false,
    over: false,
    banked: 0,
    flash: 0,
    seed: rng,
    rng,
  }
}

export function resetSnitch(state: SnitchState, seed = (state.seed + 1) >>> 0): void {
  Object.assign(state, createSnitchState(seed))
}

function nextUnit(state: SnitchState): number {
  let a = state.rng | 0
  a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  state.rng = a
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function shortestTurn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

function nearestWithin(state: SnitchState, riders: readonly RiderPoint[], radius: number): RiderPoint | null {
  let best: RiderPoint | null = null
  let bestD = radius
  for (const rider of riders) {
    const d = Math.hypot(state.x - rider.x, state.y - rider.y, state.z - rider.z)
    if (d > 1e-3 && d <= bestD) {
      bestD = d
      best = rider
    }
  }
  return best
}

function writeVelocity(state: SnitchState): void {
  const vol = snitchVolume()
  const mid = (vol.minY + vol.maxY) * 0.5
  const half = (vol.maxY - vol.minY) * 0.5 || 1
  const pitch = clamp((mid - state.y) / half, -1, 1) * PITCH_MAX
  const horiz = Math.cos(pitch) * state.speed
  state.vx = Math.sin(state.yaw) * horiz
  state.vy = Math.sin(pitch) * state.speed
  state.vz = -Math.cos(state.yaw) * horiz
}

function retarget(state: SnitchState, riders: readonly RiderPoint[]): void {
  const vol = snitchVolume()
  const e = Math.hypot(state.x / vol.rx, state.z / vol.rz)
  let turn: number
  const threat = nearestWithin(state, riders, SNITCH.flee)
  if (e > 0.82) {
    turn = clamp(shortestTurn(state.yaw, Math.atan2(-state.x, state.z)), -SNITCH.turn, SNITCH.turn)
  } else if (threat) {
    const away = Math.atan2(state.x - threat.x, -(state.z - threat.z))
    turn = clamp(shortestTurn(state.yaw, away), -SNITCH.turn, SNITCH.turn)
  } else {
    turn = (nextUnit(state) * 2 - 1) * SNITCH.turn
  }
  state.yaw += turn
  const span = SNITCH.speedMax - SNITCH.speedMin
  state.speed = SNITCH.speedMin + nextUnit(state) * span
  state.wait = SNITCH.retargetMin + nextUnit(state) * (SNITCH.retargetMax - SNITCH.retargetMin)
}

function contain(state: SnitchState): void {
  const vol = snitchVolume()
  if (state.y < vol.minY) state.y = vol.minY
  if (state.y > vol.maxY) state.y = vol.maxY
  const e = Math.hypot(state.x / vol.rx, state.z / vol.rz)
  if (e > 1) {
    state.x /= e
    state.z /= e
  }
}

function release(state: SnitchState): void {
  const spawn = snitchSpawn()
  state.live = true
  state.x = spawn.x
  state.y = spawn.y
  state.z = spawn.z
  state.yaw = 0
  state.caught = false
  state.over = false
  state.contact = 0
  state.flash = 0
  const span = SNITCH.speedMax - SNITCH.speedMin
  state.speed = SNITCH.speedMin + nextUnit(state) * span
  state.wait = SNITCH.retargetMin + nextUnit(state) * (SNITCH.retargetMax - SNITCH.retargetMin)
  writeVelocity(state)
}

function catchMote(state: SnitchState, quaffleScore: number): void {
  state.caught = true
  state.over = true
  state.banked = quaffleScore
  state.flash = 1.6
  state.contact = 0
  state.vx = 0
  state.vy = 0
  state.vz = 0
}

/** One mote step. Mutates `state`. Catching does not use WebGL. */
export function stepSnitch(state: SnitchState, input: SnitchInput): void {
  if (state.over) {
    state.flash = Math.max(0, state.flash - input.dt)
    return
  }
  if (!state.live) {
    if (input.matchTime < input.releaseAt) return
    release(state)
  }

  state.wait -= input.dt
  let turned = false
  if (state.wait <= 0) {
    retarget(state, input.riders)
    turned = true
  }

  const vol = snitchVolume()
  const e = Math.hypot(state.x / vol.rx, state.z / vol.rz)
  if (!turned && e > 0.94) {
    const steer = clamp(shortestTurn(state.yaw, Math.atan2(-state.x, state.z)), -1.2 * input.dt, 1.2 * input.dt)
    state.yaw += steer
  }

  writeVelocity(state)
  state.x += state.vx * input.dt
  state.y += state.vy * input.dt
  state.z += state.vz * input.dt
  contain(state)
  writeVelocity(state)

  const seeker = input.seeker
  if (!seeker) {
    state.contact = 0
    return
  }
  const dist = Math.hypot(state.x - seeker.x, state.y - seeker.y, state.z - seeker.z)
  const speedOk = Math.abs(seeker.speed - state.speed) <= SNITCH.speedWindow
  if (dist <= SNITCH.overlap && speedOk) state.contact += input.dt
  else state.contact = 0
  if (state.contact >= SNITCH.hold) catchMote(state, input.quaffleScore)
}
