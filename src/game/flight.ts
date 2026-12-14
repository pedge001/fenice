import { ARENA } from './arena.ts'
import { clamp, damp } from './math.ts'

export const FLIGHT = {
  minY: ARENA.minY,
  maxY: ARENA.maxY,
  boundX: ARENA.boundX,
  boundZ: ARENA.boundZ,
  stallSpeed: 12,
  maxSpeed: 34,
  boostMax: 54,
  reverseMax: 5,
  yawRate: 1.25,
  pitchRate: 0.85,
  pitchLimit: 1.02,
  speedResponse: 1.25,
  boostDrain: 0.33,
  boostRegen: 0.16,
  climbBleed: 8,
  diveGain: 5,
  sinkAccel: 16,
  groundFriction: 0.55,
  stallHold: 2.05,
  resetSeconds: 1.25,
  cushion: 0.9,
  spawn: { x: -3.5, y: 8.2, z: 16, yaw: 0.06, pitch: -0.045, speed: 26, throttle: 0.72 },
} as const

export interface FlightState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  speed: number
  throttle: number
  boost: number
  stall: number
  reset: number
  scrape: number
  vy: number
}

export interface FlightCmd {
  stickX: number
  stickY: number
  lookYaw: number
  lookPitch: number
  lever: number | null
  throttleNudge: number
  boost: boolean
}

export function createFlightState(): FlightState {
  const s = FLIGHT.spawn
  return {
    x: s.x,
    y: s.y,
    z: s.z,
    yaw: s.yaw,
    pitch: s.pitch,
    roll: 0,
    speed: s.speed,
    throttle: s.throttle,
    boost: 1,
    stall: 0,
    reset: 0,
    scrape: 0,
    vy: 0,
  }
}

export function flightForward(state: FlightState): { x: number; y: number; z: number } {
  const cp = Math.cos(state.pitch)
  return {
    x: Math.sin(state.yaw) * cp,
    y: Math.sin(state.pitch),
    z: -Math.cos(state.yaw) * cp,
  }
}

/** Integrate one flight step. Mutates `state`. Airspeed carries the broom; below stall speed it sinks. */
export function stepFlight(state: FlightState, cmd: FlightCmd, dt: number): void {
  const F = FLIGHT
  dt = clamp(dt, 0, 0.05)

  if (state.reset > 0) {
    const k = 1 - Math.exp(-3.4 * dt)
    const g = F.spawn
    state.x += (g.x - state.x) * k
    state.y += (g.y - state.y) * k
    state.z += (g.z - state.z) * k
    const dyaw = Math.atan2(Math.sin(g.yaw - state.yaw), Math.cos(g.yaw - state.yaw))
    state.yaw += dyaw * k
    state.pitch += (g.pitch - state.pitch) * k
    state.roll += (0 - state.roll) * k
    state.speed += (g.speed - state.speed) * k
    state.throttle += (g.throttle - state.throttle) * k
    state.vy += (0 - state.vy) * k
    state.stall = 0
    state.scrape = 0
    state.reset = Math.max(0, state.reset - dt)
    return
  }

  if (cmd.lever != null) {
    state.throttle = damp(state.throttle, clamp(cmd.lever, 0, 1), 10, dt)
  } else {
    state.throttle = clamp(state.throttle + cmd.throttleNudge * 0.62 * dt, 0, 1)
  }

  const boosting = cmd.boost && state.boost > 0.03
  state.boost = boosting
    ? Math.max(0, state.boost - F.boostDrain * dt)
    : Math.min(1, state.boost + F.boostRegen * dt)

  const cap = boosting ? F.boostMax : F.maxSpeed
  const desired = state.throttle * cap
  state.speed = damp(state.speed, desired, F.speedResponse, dt)
  if (cmd.throttleNudge < 0 && cmd.lever == null) {
    state.speed = Math.max(-F.reverseMax, state.speed + cmd.throttleNudge * 18 * dt)
  }

  state.yaw += cmd.stickX * F.yawRate * dt + cmd.lookYaw
  state.pitch = clamp(
    state.pitch + cmd.stickY * F.pitchRate * dt + cmd.lookPitch,
    -F.pitchLimit,
    F.pitchLimit,
  )
  const targetRoll = clamp(-cmd.stickX * 0.45 - cmd.lookYaw * 8, -0.55, 0.55)
  state.roll = damp(state.roll, targetRoll, 6, dt)

  const forward = flightForward(state)
  if (forward.y > 0) state.speed -= forward.y * F.climbBleed * dt
  else state.speed += -forward.y * F.diveGain * dt
  state.speed = clamp(state.speed, -F.reverseMax, cap)

  const lift = clamp(Math.abs(state.speed) / F.stallSpeed, 0, 1)
  const sink = (1 - lift) * (1 - lift) * F.sinkAccel
  state.vy = damp(state.vy, -sink, 2.4, dt)

  const vertical = forward.y * state.speed + state.vy
  state.x += forward.x * state.speed * dt
  state.y += vertical * dt
  state.z += forward.z * state.speed * dt

  state.scrape = 0
  if (state.y < F.minY) {
    const impact = Math.max(0, -vertical)
    state.y = F.minY
    state.vy *= 0.2
    if (state.pitch < 0) state.pitch *= Math.exp(-4 * dt)
    state.speed *= Math.exp(-F.groundFriction * dt)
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
    const outward = forward.x * state.speed * inx + forward.z * state.speed * inz
    const pressure = clamp((e - F.cushion) / (1 - F.cushion), 0, 1.5)
    if (outward > 0) state.speed -= outward * pressure * 0.8
    state.scrape = Math.max(state.scrape, pressure * 0.45)
  }
  e = Math.hypot(state.x / F.boundX, state.z / F.boundZ)
  if (e > 1) {
    state.x /= e
    state.z /= e
  }

  const stalled = Math.abs(state.speed) < F.stallSpeed * 0.42 && state.y <= F.minY + 0.3
  state.stall = stalled ? state.stall + dt : Math.max(0, state.stall - dt * 0.65)
  if (state.stall >= F.stallHold) {
    state.reset = F.resetSeconds
    state.stall = 0
  }
}
