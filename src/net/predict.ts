import { stepRiderFlight } from '../game/quaffle.ts'
import { flightForward, flightRight, type FlightCmd, type FlightState } from '../game/flight.ts'
import { clampCommand } from './rooms.ts'
import { POS_SLACK_M, REMOTE_BUFFER_S, REMOTE_EXTRAP_S, TICK_DT, YAW_SLACK, type RiderSnapshot } from './types.ts'

export interface PredictSample {
  seq: number
  cmd: FlightCmd
  carrying: boolean
}

export interface Predictor {
  state: FlightState
  seq: number
  history: PredictSample[]
}

export type Reconcile = 'keep' | 'rewind'

export interface RemoteSample {
  t: number
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  speed: number
  slip: number
  vy: number
}

function cloneState(state: FlightState): FlightState {
  return { ...state }
}

export function stateFromSnapshot(snap: RiderSnapshot): FlightState {
  return {
    x: snap.x,
    y: snap.y,
    z: snap.z,
    yaw: snap.yaw,
    pitch: snap.pitch,
    roll: snap.roll,
    speed: snap.speed,
    slip: snap.slip,
    boost: snap.boost,
    hoverAssist: snap.hoverAssist ?? false,
    stall: snap.stall,
    reset: 0,
    scrape: snap.scrape,
    vy: snap.vy,
  }
}

export function createPredictor(state: FlightState): Predictor {
  return { state: cloneState(state), seq: 0, history: [] }
}

/** Render between network ticks without sending inputs or advancing the predictor. */
export function previewFlight(state: FlightState, cmd: FlightCmd, dt: number, carrying: boolean): FlightState {
  const pose = cloneState(state)
  stepRiderFlight(pose, clampCommand(cmd), dt, carrying)
  return pose
}

/** One local step at the server tick. Returns the seq to send with this command. */
export function predictStep(predictor: Predictor, cmd: FlightCmd, carrying = false): number {
  predictor.seq += 1
  const clamped = clampCommand(cmd)
  stepRiderFlight(predictor.state, clamped, TICK_DT, carrying)
  predictor.history.push({ seq: predictor.seq, cmd: clamped, carrying })
  if (predictor.history.length > 90) predictor.history.shift()
  return predictor.seq
}

function yawGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
}

/**
 * Replay inputs the server has not acknowledged yet.
 * If that replay is close to the pose already on screen, keep it.
 * A nudge every tick would be a second flight model.
 */
export function reconcile(predictor: Predictor, snap: RiderSnapshot): Reconcile {
  const replayed = stateFromSnapshot(snap)
  for (const sample of predictor.history) {
    if (sample.seq > snap.seq) stepRiderFlight(replayed, sample.cmd, TICK_DT, sample.carrying)
  }
  const dx = predictor.state.x - replayed.x
  const dy = predictor.state.y - replayed.y
  const dz = predictor.state.z - replayed.z
  const pos = Math.hypot(dx, dy, dz)
  const yaw = yawGap(predictor.state.yaw, replayed.yaw)
  predictor.history = predictor.history.filter((sample) => sample.seq > snap.seq)
  if (pos < POS_SLACK_M && yaw < YAW_SLACK && Math.abs(predictor.state.pitch - replayed.pitch) < YAW_SLACK) {
    predictor.state.hoverAssist = replayed.hoverAssist
    predictor.state.boost = replayed.boost
    return 'keep'
  }
  predictor.state = replayed
  return 'rewind'
}

function lerpAngle(from: number, to: number, u: number): number {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + gap * u
}

function poseAt(sample: RemoteSample, extra: number): RemoteSample {
  if (extra <= 0) return sample
  const forward = flightForward(sample)
  const right = flightRight(sample)
  return {
    ...sample,
    x: sample.x + (forward.x * sample.speed + right.x * sample.slip) * extra,
    y: sample.y + (forward.y * sample.speed + sample.vy) * extra,
    z: sample.z + (forward.z * sample.speed + right.z * sample.slip) * extra,
  }
}

/** Interpolate other flyers across a 100 ms buffer. Extrapolate at most 80 ms. */
export function sampleRemote(samples: RemoteSample[], now: number): RemoteSample | null {
  if (samples.length === 0) return null
  const target = now - REMOTE_BUFFER_S
  const first = samples[0]
  const last = samples[samples.length - 1]
  if (target <= first.t) return poseAt(first, 0)
  if (target >= last.t) return poseAt(last, Math.min(REMOTE_EXTRAP_S, target - last.t))
  let index = 0
  while (index + 1 < samples.length && samples[index + 1].t < target) index += 1
  const a = samples[index]
  const b = samples[index + 1]
  const span = b.t - a.t
  const u = span > 1e-6 ? (target - a.t) / span : 0
  return {
    t: target,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
    yaw: lerpAngle(a.yaw, b.yaw, u),
    pitch: a.pitch + (b.pitch - a.pitch) * u,
    roll: a.roll + (b.roll - a.roll) * u,
    speed: a.speed + (b.speed - a.speed) * u,
    slip: a.slip + (b.slip - a.slip) * u,
    vy: a.vy + (b.vy - a.vy) * u,
  }
}
