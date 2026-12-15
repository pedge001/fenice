/**
 * Rooms speak this on the WebSocket upgrade of the same Node server that
 * serves the client and `/health`. A client sends commands. It does not send a pose.
 */

export const SEAT_COUNT = 4
export const CODE_LENGTH = 4
export const TICK_HZ = 30
export const TICK_DT = 1 / TICK_HZ
/** Keep the local pose when a replay lands inside this distance. */
export const POS_SLACK_M = 0.4
/** Keep the local pose when a replay lands inside this yaw gap. */
export const YAW_SLACK = 0.15
/** Other flyers render this far behind the latest snapshot. */
export const REMOTE_BUFFER_S = 0.1
/** Do not extrapolate a remote flyer further than this past the last snapshot. */
export const REMOTE_EXTRAP_S = 0.08
/** Unambiguous characters. No 0, 1, I, or O. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface SeatInfo {
  seat: number
  id: string
}

/** Integrator state the server is willing to admit. Enough to replay `stepFlight`. */
export interface RiderSnapshot {
  id: string
  seat: number
  seq: number
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  speed: number
  slip: number
  boost: number
  vy: number
  stall: number
  scrape: number
}

export interface InputMessage {
  t: 'input'
  seq: number
  lookYaw: number
  lookPitch: number
  yaw: number
  pitch: number
  thrust: number
  brake: number
  strafe: number
  lift: number
  boost: boolean
}

export type ClientMessage =
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'leave' }
  | InputMessage

export type ServerMessage =
  | { t: 'welcome'; playerId: string; code: string; seat: number; seats: SeatInfo[] }
  | { t: 'room'; code: string; seats: SeatInfo[] }
  | { t: 'state'; tick: number; riders: RiderSnapshot[] }
  | { t: 'left' }
  | { t: 'error'; reason: 'unknown' | 'full' | 'busy' }

/** Later modes plug in beside free flight. The world stays put. */
export type ModeId = 'flight' | 'match'
