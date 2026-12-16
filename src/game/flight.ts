import { ARENA } from './arena.ts'
import { clamp, damp } from './math.ts'
import { getWorldScale, onWorldScale } from './scale.ts'

/** Live flight tune. `?tune=1` writes these. A visit without that flag keeps `FLIGHT_DEFAULTS`. */
export interface FlightTune {
  cruise: number
  maxSpeed: number
  boostMax: number
  reverseMax: number
  accel: number
  brake: number
  drag: number
  boostAccel: number
  boostDrain: number
  boostRegen: number
  /** Boost does nothing at or below this. The meter must climb past it again. */
  boostFloor: number
  yawRate: number
  pitchRate: number
  pitchLimit: number
  bankGain: number
  bankMax: number
  bankResponse: number
  strafeBank: number
  lookSens: number
  touchScale: number
  invertY: boolean
  fov: number
  fovBoost: number
  sway: number
  stallSpeed: number
  stallHold: number
  sinkAccel: number
  climbBleed: number
  diveGain: number
  strafeMax: number
  liftMax: number
  liftResponse: number
  driftSlip: number
  align: number
  driftAlign: number
  groundFriction: number
  resetSeconds: number
  cushion: number
  minY: number
  maxY: number
  boundX: number
  boundZ: number
}

export const FLIGHT_DEFAULTS: FlightTune = {
  /** 5× pitch is 480 m. 33.75 m/s crosses it in the same 14.2 s as 27 m/s did at 4×. */
  cruise: 33.75,
  maxSpeed: 43,
  /** 82.5 m/s crosses the 5× pitch in the same 5.8 s as 66 m/s did at 4×. */
  boostMax: 82.5,
  reverseMax: 6,
  accel: 42,
  brake: 74,
  drag: 14,
  boostAccel: 80,
  boostDrain: 0.34,
  /** Slow on purpose. A full refill from empty is 10 s. */
  boostRegen: 0.1,
  boostFloor: 0.16,
  yawRate: 2.35,
  pitchRate: 1.9,
  pitchLimit: 1.08,
  bankGain: 0.24,
  bankMax: 0.56,
  bankResponse: 12,
  strafeBank: 0.19,
  lookSens: 0.00265,
  touchScale: 2.1,
  invertY: false,
  fov: 74,
  fovBoost: 13,
  sway: 0.02,
  stallSpeed: 11,
  stallHold: 2.05,
  sinkAccel: 18,
  climbBleed: 7,
  diveGain: 4.5,
  strafeMax: 16,
  liftMax: 15,
  liftResponse: 12,
  driftSlip: 0.075,
  align: 13,
  driftAlign: 6,
  groundFriction: 1.15,
  resetSeconds: 1.25,
  cushion: 0.9,
  /** Broom height over the grass. Stays human-sized when the stadium grows. */
  minY: ARENA.minY,
  /** Altitude cap. A climb flattens here. Grows with the stadium. */
  maxY: ARENA.maxY,
  boundX: ARENA.boundX,
  boundZ: ARENA.boundZ,
}

export const FLIGHT: FlightTune = { ...FLIGHT_DEFAULTS }

/** Bowl and altitude cap follow the world scale. The floor clearance does not. */
export function applyWorldToFlight(): void {
  const s = getWorldScale()
  FLIGHT.minY = ARENA.minY
  FLIGHT.maxY = ARENA.maxY * s
  FLIGHT.boundX = ARENA.boundX * s
  FLIGHT.boundZ = ARENA.boundZ * s
}

export function resetFlightTune(): void {
  Object.assign(FLIGHT, FLIGHT_DEFAULTS)
  applyWorldToFlight()
}

const SPAWN_BASE = { x: -3.5, y: 8.2, z: 16, yaw: 0.06, pitch: -0.045 }

/** Spawn in world meters. The same spot on the pitch at any stadium scale. */
export function spawnPoint(): { x: number; y: number; z: number; yaw: number; pitch: number } {
  const s = getWorldScale()
  return {
    x: SPAWN_BASE.x * s,
    y: SPAWN_BASE.y * s,
    z: SPAWN_BASE.z * s,
    yaw: SPAWN_BASE.yaw,
    pitch: SPAWN_BASE.pitch,
  }
}

applyWorldToFlight()
onWorldScale(() => applyWorldToFlight())

export interface FlightState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  /** Forward airspeed along look. Negative is a short reverse. */
  speed: number
  /** Lateral slip, meters per second. Positive is to the right. */
  slip: number
  boost: number
  stall: number
  /** Powered lift while braking, retained until the broom has airspeed again. */
  hoverAssist: boolean
  reset: number
  scrape: number
  vy: number
}

export interface FlightCmd {
  /** Radians this frame from the pointer. */
  lookYaw: number
  lookPitch: number
  /** Keyboard / stick rates, −1..1. */
  yaw: number
  pitch: number
  /** 0..1 */
  thrust: number
  brake: number
  /** −1..1, positive strafe is right, positive lift is up. */
  strafe: number
  lift: number
  boost: boolean
}

export function createFlightState(): FlightState {
  const spawn = spawnPoint()
  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: spawn.pitch,
    roll: 0,
    speed: FLIGHT.cruise,
    slip: 0,
    boost: 1,
    stall: 0,
    hoverAssist: false,
    reset: 0,
    scrape: 0,
    vy: 0,
  }
}

/** Look and velocity direction. At yaw 0 and pitch 0 this is (0, 0, −1), broom forward. */
export function flightForward(state: { yaw: number; pitch: number }): { x: number; y: number; z: number } {
  const cp = Math.cos(state.pitch)
  return {
    x: Math.sin(state.yaw) * cp,
    y: Math.sin(state.pitch),
    z: -Math.cos(state.yaw) * cp,
  }
}

export function flightRight(state: { yaw: number }): { x: number; y: number; z: number } {
  return { x: Math.cos(state.yaw), y: 0, z: Math.sin(state.yaw) }
}

/** Negative roll on a positive (right) yaw. Applied directly on the rig, that drops the right wing. */
export function bankForYaw(yawRate: number, strafe = 0): number {
  return clamp(-yawRate * FLIGHT.bankGain - strafe * FLIGHT.strafeBank, -FLIGHT.bankMax, FLIGHT.bankMax)
}

/**
 * Rig Euler, order YXZ.
 * y = −yaw and x = +pitch point the camera’s −Z along `flightForward` (0° at every attitude).
 * z = roll, so a right turn (negative roll) drops the right wing.
 */
export function rigAngles(state: { yaw: number; pitch: number; roll: number }): { x: number; y: number; z: number } {
  return { x: state.pitch, y: -state.yaw, z: state.roll }
}

/** Desktop keys. A/D slide, W thrusts, S brakes. Arrows yaw and pitch. */
export function axesFromKeys(codes: Iterable<string>): Pick<FlightCmd, 'thrust' | 'brake' | 'strafe' | 'lift' | 'yaw' | 'pitch' | 'boost'> {
  const keys = codes instanceof Set ? codes : new Set(codes)
  return {
    thrust: keys.has('KeyW') ? 1 : 0,
    brake: keys.has('KeyS') ? 1 : 0,
    strafe: clamp((keys.has('KeyA') ? -1 : 0) + (keys.has('KeyD') ? 1 : 0), -1, 1),
    lift: clamp(
      (keys.has('Space') ? 1 : 0) + (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyC') ? -1 : 0),
      -1,
      1,
    ),
    yaw: (keys.has('ArrowLeft') ? -1 : 0) + (keys.has('ArrowRight') ? 1 : 0),
    pitch: (keys.has('ArrowUp') ? 1 : 0) + (keys.has('ArrowDown') ? -1 : 0),
    boost: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  }
}

/** Pointer-down is positive `movementY`. Without invert, that pitches the nose down. */
export function lookPitchDelta(movementY: number, invert: boolean, sens: number): number {
  const sign = invert ? 1 : -1
  return sign * movementY * sens
}

function approach(current: number, target: number, maxDelta: number): number {
  const delta = target - current
  if (Math.abs(delta) <= maxDelta) return target
  return current + Math.sign(delta) * maxDelta
}

/** True only while boost is held, the brake is up, and the meter is past the floor. */
export function boostEngaged(cmd: { boost: boolean; brake: number }, meter: number): boolean {
  return cmd.boost && cmd.brake <= 0.05 && meter > FLIGHT.boostFloor
}

/** Integrate one flight step. Mutates `state`. Brake holds a hover. Releasing it recovers airspeed without steering the nose. */
export function stepFlight(state: FlightState, cmd: FlightCmd, dt: number): void {
  const F = FLIGHT
  dt = clamp(dt, 0, 0.05)
  state.reset = 0

  const yawDelta = cmd.lookYaw + cmd.yaw * F.yawRate * dt
  state.yaw += yawDelta
  state.pitch = clamp(state.pitch + cmd.lookPitch + cmd.pitch * F.pitchRate * dt, -F.pitchLimit, F.pitchLimit)
  const braking = cmd.brake > 0.05
  const yawRate = yawDelta / Math.max(dt, 1 / 240)
  state.roll = damp(state.roll, bankForYaw(yawRate, cmd.strafe), F.bankResponse, dt)

  const boosting = boostEngaged(cmd, state.boost)
  if (boosting) state.boost = Math.max(0, state.boost - F.boostDrain * dt)
  else if (!cmd.boost) state.boost = Math.min(1, state.boost + F.boostRegen * dt)

  let desired = F.cruise
  let rate = F.drag
  if (braking) {
    desired = 0
    rate = F.brake * (1 + clamp((state.speed - F.maxSpeed) / 25, 0, 1))
  } else if (boosting) {
    desired = F.boostMax
    rate = F.boostAccel
  } else if (cmd.thrust > 0.05) {
    desired = F.maxSpeed
    rate = F.accel
  } else if (state.speed < F.stallSpeed || state.speed > F.maxSpeed) {
    // Recover from a stop or shed boost overrun before settling into the normal coast.
    rate = F.accel
  }
  state.speed = approach(state.speed, desired, rate * dt)

  const forward = flightForward(state)
  if (!braking) {
    const gravity = forward.y > 0 ? F.climbBleed : F.diveGain
    state.speed -= forward.y * gravity * dt
  }
  state.speed = clamp(state.speed, -F.reverseMax, F.boostMax)

  // A fast flick should turn the rider, not kick them sideways.
  const turn = clamp(yawRate, -F.yawRate, F.yawRate)
  const slipTarget = clamp(
    cmd.strafe * F.strafeMax - turn * state.speed * F.driftSlip * (braking ? 2.2 : 0.25),
    -F.strafeMax * 1.8,
    F.strafeMax * 1.8,
  )
  // Preserve moving brake turns, then settle quickly for close positioning.
  const precision = braking ? clamp(1 - Math.abs(state.speed) / F.stallSpeed, 0, 1) : 0
  const response = braking && Math.abs(turn) > 0.1 ? F.driftAlign : F.align
  state.slip = damp(state.slip, slipTarget, response + precision * 10, dt)

  const air = Math.hypot(state.speed, state.slip)
  state.hoverAssist = braking || (state.hoverAssist && Math.abs(state.speed) < F.stallSpeed)
  const powered = state.hoverAssist || cmd.thrust > 0.05 || boosting
  const liftFactor = powered ? 1 : clamp(air / F.stallSpeed, 0, 1)
  const sink = (1 - liftFactor) * (1 - liftFactor) * F.sinkAccel
  state.vy = damp(state.vy, cmd.lift * F.liftMax - sink, F.liftResponse + precision * 10, dt)

  if (braking && state.speed === 0) {
    // Settle to an exact stop after a correction. Do not zero an impact or a held slide.
    if (!cmd.strafe && Math.abs(state.slip) < 0.05) state.slip = 0
    if (!cmd.lift && Math.abs(state.vy) < 0.05) state.vy = 0
  }

  const right = flightRight(state)
  const hx = forward.x * state.speed + right.x * state.slip
  const hz = forward.z * state.speed + right.z * state.slip
  const vertical = forward.y * state.speed + state.vy
  state.x += hx * dt
  state.y += vertical * dt
  state.z += hz * dt

  state.scrape = 0
  if (state.y < F.minY) {
    const impact = Math.max(0, -vertical)
    state.y = F.minY
    state.vy *= 0.15
    if (state.pitch < 0) state.pitch *= Math.exp(-4 * dt)
    state.speed *= Math.exp(-F.groundFriction * dt)
    state.slip *= Math.exp(-F.groundFriction * dt)
    state.scrape = clamp(impact / 14, 0, 1)
  }
  if (state.y > F.maxY) {
    state.y = F.maxY
    if (state.pitch > 0) state.pitch *= Math.exp(-3 * dt)
    state.vy = Math.min(state.vy, 0)
  }

  let e = Math.hypot(state.x / F.boundX, state.z / F.boundZ)
  if (e > F.cushion) {
    const rx = state.x / (F.boundX * F.boundX)
    const rz = state.z / (F.boundZ * F.boundZ)
    const nlen = Math.hypot(rx, rz) || 1
    const inx = rx / nlen
    const inz = rz / nlen
    const outward = hx * inx + hz * inz
    const pressure = clamp((e - F.cushion) / (1 - F.cushion), 0, 1.5)
    if (outward > 0) {
      state.speed -= outward * pressure * 0.8 * dt
      state.slip *= Math.exp(-pressure * 1.5 * dt)
    }
    state.scrape = Math.max(state.scrape, pressure * 0.45)
  }
  e = Math.hypot(state.x / F.boundX, state.z / F.boundZ)
  if (e > 1) {
    state.x /= e
    state.z /= e
  }

  state.stall = 1 - liftFactor
}
