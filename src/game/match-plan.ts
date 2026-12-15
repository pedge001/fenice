import { createFlightState, FLIGHT, type FlightState } from './flight.ts'
import { getWorldScale } from './scale.ts'

/** Eight minutes, then a 45 second extra period if the score is level. */
export const MATCH = {
  seconds: 8 * 60,
  countdown: 3,
  extra: 45,
  /** The special seat becomes the seeker, and the snitch is released. */
  release: 60,
  freeze: 1.1,
  banner: 3,
} as const

export const TEAM_NAME = ['Ember', 'Indigo'] as const

export type TeamId = 0 | 1
export type SeatJob = 'field' | 'special'

export interface SeatPlan {
  seat: number
  team: TeamId
  role: SeatJob
}

/** Seat 0 and 1 are Ember. Seat 2 and 3 are Indigo. The odd seat on a side is special. */
export const SEAT_PLAN: readonly SeatPlan[] = [
  { seat: 0, team: 0, role: 'field' },
  { seat: 1, team: 0, role: 'special' },
  { seat: 2, team: 1, role: 'field' },
  { seat: 3, team: 1, role: 'special' },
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

export function roleLabel(role: SeatJob, elapsed: number): 'Field' | 'Beater' | 'Seeker' {
  if (role === 'field') return 'Field'
  return elapsed >= MATCH.release ? 'Seeker' : 'Beater'
}
