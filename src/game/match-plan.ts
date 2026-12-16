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
export type SeatJob = 'field' | 'seeker' | 'wing' | 'defender' | 'goalie'

export interface SeatPlan {
  seat: number
  team: TeamId
  role: SeatJob
}

/** Only seats 0–3 can be picked. Keep those network IDs stable across matches. */
export const SEAT_PLAN: readonly SeatPlan[] = [
  { seat: 0, team: 0, role: 'field' },
  { seat: 1, team: 0, role: 'seeker' },
  { seat: 2, team: 1, role: 'field' },
  { seat: 3, team: 1, role: 'seeker' },
  { seat: 4, team: 0, role: 'wing' },
  { seat: 5, team: 1, role: 'wing' },
  { seat: 6, team: 0, role: 'defender' },
  { seat: 7, team: 1, role: 'defender' },
  { seat: 8, team: 0, role: 'goalie' },
  { seat: 9, team: 1, role: 'goalie' },
]

export function planBySeat(seat: number): SeatPlan {
  return SEAT_PLAN[seat] ?? SEAT_PLAN[0]
}

export function planFor(team: TeamId, role: SeatJob): SeatPlan | null {
  return SEAT_PLAN.find((plan) => plan.team === team && plan.role === role) ?? null
}

export function teammateSeat(seat: number): number {
  return seat < 4 ? seat ^ 1 : planBySeat(seat).team * 2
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
  const home = plan.team === 0 ? 1 : -1
  if (plan.role === 'seeker') state.z = 11 * s * home
  if (plan.role === 'wing') Object.assign(state, { x: -10 * s * home, y: 11 * s, z: 12 * s * home })
  if (plan.role === 'defender') Object.assign(state, { x: 3 * s * home, y: 10 * s, z: 28 * s * home })
  if (plan.role === 'goalie') Object.assign(state, { x: 0, y: 14.6 * s, z: 39 * s * home })
  state.yaw = plan.team === 0 ? 0 : Math.PI
  state.pitch = 0
  state.roll = 0
  state.speed = plan.role === 'goalie' ? 0 : FLIGHT.cruise
  state.slip = 0
  state.vy = 0
  state.stall = 0
  state.scrape = 0
  state.reset = 0
  return state
}

/** The seeker seat keeps that name for the whole match. There is no timed swap. */
export function roleLabel(role: SeatJob): string {
  return role[0].toUpperCase() + role.slice(1)
}

type Point = { x: number; y: number; z: number }

/** Shared by the pass guide and simulation. Human aim selects a teammate.
 * AI favors reachable, open outlets with progress toward the scoring end. */
export function passingTarget(seat: number, riders: readonly (Point | undefined)[], aim: Point | null): number {
  if (riders.length <= 4) return teammateSeat(seat)
  const from = riders[seat]
  if (!from) return -1
  const team = planBySeat(seat).team
  let best = -Infinity
  let target = -1
  riders.forEach((mate, i) => {
    if (!mate || i === seat || planBySeat(i).team !== team) return
    const dx = mate.x - from.x, dy = mate.y - from.y, dz = mate.z - from.z
    const distance = Math.hypot(dx, dy, dz) || .01
    let score: number
    if (aim) {
      score = (dx * aim.x + dy * aim.y + dz * aim.z) / distance - Math.min(.06, distance / 4000)
    } else {
      let space = 24
      riders.forEach((r, j) => {
        if (r && planBySeat(j).team !== team) space = Math.min(space, Math.hypot(mate.x-r.x, mate.y-r.y, mate.z-r.z))
      })
      score = (team ? dz : -dz) * .42 + space - distance * .24 - Math.max(0, distance - 105)
    }
    if (score > best) {
      target = i
      best = score
    }
  })
  return target
}
