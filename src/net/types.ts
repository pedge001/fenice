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

/** Practice difficulty for every empty seat in a room. Normal is the default. */
export type AiLevel = 'easy' | 'normal' | 'hard'

export interface SeatInfo {
  seat: number
  id: string
  team: 0 | 1
  role: 'field' | 'seeker'
  bot: boolean
}

/** The match the server is willing to admit. Clients draw this. They do not score it. */
export interface RiderStats {
  goals: number
  assists: number
  steals: number
  saves: number
  catches: number
}
export interface MatchSnapshot {
  stats?: RiderStats[]
  respawn?: number
  threats?: string[]
  freeze?: number
  phase: 'countdown' | 'live' | 'extra' | 'over'
  clock: number
  countdown: number
  scores: [number, number]
  carrier: number
  /** Charge bar fill, 0 at the press and 1 at the overcharge cap. */
  charge: number
  quaffle: { x: number; y: number; z: number }
  bludgers: Array<{ x: number; y: number; z: number }>
  snitch: { x: number; y: number; z: number; speed: number; live: boolean; caught: boolean }
  goal: number
  crossing?: { x: number; y: number; z: number } | null
  releases?: number
  releaseKind?: 'pass' | 'shot'
  impacts?: number[]
  goalTeam: -1 | 0 | 1
  catch: number
  catchTeam: -1 | 0 | 1
  winner: -1 | 0 | 1
  reason: '' | 'snitch' | 'clock' | 'extra' | 'draw'
  roles: string[]
  warn: number[]
  swing: number[]
  banner: string
  /** Seconds left on each seat's steal window. The client draws this. */
  tackle?: number[]
  /** Seconds until that seat can open another steal window. */
  tackleCool?: number[]
  /** Seconds left on each seat's shrunk rings. */
  defend?: number[]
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
  /** Edges and the shoot hold. Ignored until a match is running. */
  pass?: boolean
  shoot?: boolean
  bat?: boolean
  /** Seconds the shoot button has been held. The server turns this into velocity. */
  hold?: number
  /** Camera aim. The server normalizes it. A missing aim uses the flight nose. */
  aimX?: number
  aimY?: number
  aimZ?: number
  /** Edge. Opens a steal window. The server tests the geometry. */
  tackle?: boolean
  /** Held. Shrinks your own rings while you are close to them. */
  defend?: boolean
}

export type ClientMessage =
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'pick'; team: 0 | 1; role: 'field' | 'seeker' }
  | { t: 'level'; level: AiLevel }
  | { t: 'start' }
  | { t: 'rematch' }
  | { t: 'leave' }
  | InputMessage

export type ServerMessage =
  | { t: 'welcome'; playerId: string; code: string; seat: number; seats: SeatInfo[]; level: AiLevel }
  | { t: 'room'; code: string; seats: SeatInfo[]; level: AiLevel }
  | { t: 'seat'; seat: number; team: 0 | 1; role: 'field' | 'seeker' }
  | { t: 'state'; tick: number; riders: RiderSnapshot[]; match: MatchSnapshot | null; pads: BoostPadSnapshot[] }
  | { t: 'left' }
  | { t: 'error'; reason: 'unknown' | 'full' | 'busy' | 'taken' | 'closed' }

/** A boost pad the server is willing to admit. The client draws it and does not refill from it. */
export interface BoostPadSnapshot {
  x: number
  y: number
  z: number
  live: boolean
}

/** Later modes plug in beside free flight. The world stays put. */
export type ModeId = 'flight' | 'match'
