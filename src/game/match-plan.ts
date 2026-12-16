import { createFlightState, FLIGHT, type FlightState } from './flight.ts'
import { getWorldScale } from './scale.ts'

/** Five minutes, then a 45 second extra period if the score is level. */
export const MATCH = {
  earlyPoints: 20,
  finalWindow: 60,
  returnDelay: 60,
  looseLimit: 18,
  seconds: 5 * 60,
  countdown: 3,
  extra: 45,
  banner: 3,
} as const

export const TEAM_NAME = ['Ember', 'Indigo'] as const

export type TeamId = 0 | 1
export type SeatJob = 'field' | 'seeker'

export interface SeatPlan {
  seat: number
  team: TeamId
  role: SeatJob
}

/** Seat 0 and 1 are Ember. Seat 2 and 3 are Indigo. The odd seat on a side is the seeker. */
export const SEAT_PLAN: readonly SeatPlan[] = [
  { seat: 0, team: 0, role: 'field' },
  { seat: 1, team: 0, role: 'seeker' },
  { seat: 2, team: 1, role: 'field' },
  { seat: 3, team: 1, role: 'seeker' },
]

export function planBySeat(seat: number): SeatPlan {
  return SEAT_PLAN[seat] ?? SEAT_PLAN[0]
}

export function planFor(team: TeamId, role: SeatJob): SeatPlan | null {
  return SEAT_PLAN.find((plan) => plan.team === team && plan.role === role) ?? null
}

export function teammateSeat(seat: number): number {
  return seat ^ 1
}

/**
 * Match lanes. Ember defends the south hoops and flies toward −Z.
 * Indigo defends the north hoops and flies toward +Z.
 * Offsets are 1× meters times the world scale. Speed is cruise.
 */
export function matchSpawn(seat: number): FlightState {
  const plan = planBySeat(seat)
  const s = getWorldScale()
  const state = createFlightState()
  const side = plan.role === 'field' ? -1 : 1
  state.x = 4 * side * s
  state.y = 8 * s
  state.z = plan.team === 0 ? 18 * s : -18 * s
  state.yaw = plan.team === 0 ? 0 : Math.PI
  state.pitch = 0
  state.roll = 0
  state.speed = FLIGHT.cruise
  state.slip = 0
  state.vy = 0
  state.stall = 0
  state.scrape = 0
  state.reset = 0
  return state
}

/** The seeker seat keeps that name for the whole match. There is no timed swap. */
export function roleLabel(role: SeatJob): 'Field' | 'Seeker' {
  return role === 'seeker' ? 'Seeker' : 'Field'
}
