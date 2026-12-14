/** Slice 6 speaks this over the same Node server's WebSocket upgrade. Not used in Slice 1. */

export interface RiderSnapshot {
  id: string
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  speed: number
}

export type ClientMessage =
  | { t: 'join'; code: string; name: string }
  | { t: 'input'; seq: number; yaw: number; pitch: number; throttle: number; boost: boolean }

export type ServerMessage =
  | { t: 'welcome'; playerId: string }
  | { t: 'state'; tick: number; riders: RiderSnapshot[] }

/** Later modes plug in beside free flight. The world stays put. */
export type ModeId = 'flight' | 'match'
