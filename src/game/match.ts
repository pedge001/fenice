import { botCommand } from './ai.ts'
import { ARENA } from './arena.ts'
import {
  applyKnock,
  createBludgers,
  createRiderGuards,
  createSwing,
  dropFromHit,
  scaleStick,
  stepBludgers,
  type BludgerState,
  type RiderGuard,
  type SwingState,
} from './bludger.ts'
import { flightForward, stepFlight, type FlightCmd, type FlightState } from './flight.ts'
import { clamp } from './math.ts'
import { MATCH, matchSpawn, planBySeat, roleLabel, teammateSeat, type TeamId } from './match-plan.ts'
import { createSeatFollow, flyerVelocity, idleCommand, passDirection, riderPoint, segmentHitsRider } from './possession.ts'
import {
  applyCarrySpeed,
  createQuaffleState,
  passExitSpeed,
  QUAFFLE,
  shotMeter,
  stepQuaffle,
  type QuaffleInput,
  type QuaffleState,
  type Vec,
} from './quaffle.ts'
import { SNITCH, createSnitchState, stepSnitch, type SnitchState } from './snitch.ts'
import type { MatchSnapshot } from '../net/types.ts'

export interface MatchAction {
  pass: boolean
  shoot: boolean
  bat: boolean
  /** Client hold in seconds. Null when this seat is not reporting one. */
  hold?: number | null
  /** Client aim. Null uses the flight nose. */
  aim?: Vec | null
  /** Keep the current shoot hold. A missed packet is not a release. */
  repeat?: boolean
}

interface Held {
  cmd: FlightCmd
  pass: boolean
  shoot: boolean
  bat: boolean
  shootLeft: number
  hold: number | null
  aim: Vec | null
}

const AI_STEP = 0.1

function blankHeld(): Held {
  return { cmd: idleCommand(), pass: false, shoot: false, bat: false, shootLeft: 0, hold: null, aim: null }
}

function unitAim(raw: Vec | null | undefined): Vec | null {
  if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y) || !Number.isFinite(raw.z)) return null
  const len = Math.hypot(raw.x, raw.y, raw.z)
  if (len < 1e-4) return null
  return { x: raw.x / len, y: raw.y / len, z: raw.z / len }
}

/**
 * One 2v2 match. The room server is the only caller that advances a live game.
 * Tests call the same `tick`. Flight uses `stepFlight`. Cruise is not touched.
 */
export class MatchSim {
  readonly states: FlightState[]
  bots: boolean[]
  phase: MatchSnapshot['phase'] = 'countdown'
  clock: number = MATCH.seconds
  countdown: number = MATCH.countdown
  elapsed = 0
  scores: [number, number] = [0, 0]
  carrier = -1
  winner: -1 | 0 | 1 = -1
  reason: MatchSnapshot['reason'] = ''
  goalFlash = 0
  goalTeam: -1 | 0 | 1 = -1
  catchFlash = 0
  catchTeam: -1 | 0 | 1 = -1
  banner = ''
  bannerTime = 0
  freeze = 0
  readonly quaffle: QuaffleState = createQuaffleState()
  readonly bludgers: [BludgerState, BludgerState] = createBludgers()
  readonly snitch: SnitchState = createSnitchState(7)
  private readonly swings: SwingState[] = [createSwing(), createSwing(), createSwing(), createSwing()]
  private readonly guards: RiderGuard[] = createRiderGuards(4)
  private readonly held: Held[] = [blankHeld(), blankHeld(), blankHeld(), blankHeld()]
  private readonly impacts = [0, 0, 0, 0]
  private readonly contact = [0, 0, 0, 0]
  private aiWait = 0
  private passTo = -1

  constructor(states: FlightState[], bots: boolean[]) {
    this.states = states
    this.bots = bots.slice()
    this.respawn(true)
    this.quaffle.x = QUAFFLE.restart.x
    this.quaffle.y = QUAFFLE.restart.y
    this.quaffle.z = QUAFFLE.restart.z
  }

  /** Replace the command used the next time this seat is stepped. Edges last one tick. */
  hold(seat: number, cmd: FlightCmd, action: Partial<MatchAction> = {}): void {
    const slot = this.held[seat]
    if (!slot) return
    slot.cmd = cmd
    if (action.repeat) return
    slot.pass = action.pass === true
    slot.shoot = action.shoot === true
    slot.bat = action.bat === true
    if (action.hold == null || !Number.isFinite(action.hold)) slot.hold = null
    else slot.hold = clamp(action.hold, 0, 2)
    slot.aim = unitAim(action.aim)
  }

  setBot(seat: number, bot: boolean): void {
    if (this.bots[seat] === undefined) return
    this.bots[seat] = bot
  }

  tick(dt: number): void {
    dt = Math.min(Math.max(dt, 0), 0.05)
    this.goalFlash = Math.max(0, this.goalFlash - dt)
    this.catchFlash = Math.max(0, this.catchFlash - dt)
    this.bannerTime = Math.max(0, this.bannerTime - dt)
    if (this.bannerTime <= 0) this.banner = ''

    if (this.phase === 'over') return

    if (this.phase === 'countdown') {
      this.countdown -= dt
      if (this.countdown <= 0) {
        this.countdown = 0
        this.phase = 'live'
        this.looseSnitch()
      }
      this.clearEdges()
      return
    }

    if (this.freeze > 0) {
      this.freeze -= dt
      this.decayGuards(dt)
      this.clearEdges()
      return
    }

    this.looseSnitch()
    this.think(dt)
    this.fly(dt)
    this.iron(dt)
    if (this.phaseNow() === 'over') return
    this.ball(dt)
    if (this.phaseNow() === 'over') return
    this.mote(dt)
    if (this.phaseNow() === 'over') return
    this.advanceClock(dt)
    this.clearEdges()
  }

  view(): MatchSnapshot {
    const q = this.quaffle
    return {
      phase: this.phase,
      clock: Math.max(0, this.clock),
      countdown: Math.max(0, this.countdown),
      scores: [this.scores[0], this.scores[1]],
      carrier: q.carried ? this.carrier : -1,
      charge: q.carried ? shotMeter(q.charge) : 0,
      quaffle: { x: q.x, y: q.y, z: q.z },
      bludgers: this.bludgers.map((ball) => ({ x: ball.x, y: ball.y, z: ball.z })),
      snitch: {
        x: this.snitch.x,
        y: this.snitch.y,
        z: this.snitch.z,
        speed: this.snitch.live ? this.snitch.speed : 0,
        live: this.snitch.live && !this.snitch.caught,
        caught: this.snitch.caught,
      },
      goal: this.goalFlash,
      crossing: this.goalFlash > 0 ? q.crossing : null,
      releases: q.releases,
      releaseKind: q.releaseKind,
      impacts: this.impacts.slice(),
      goalTeam: this.goalTeam,
      catch: this.catchFlash,
      catchTeam: this.catchTeam,
      winner: this.winner,
      reason: this.reason,
      roles: this.states.map((_, seat) => roleLabel(planBySeat(seat).role)),
      warn: this.guards.map((guard) => guard.warn),
      swing: this.swings.map((swing) => swing.time),
      banner: this.banner,
    }
  }

  private respawn(resetBoost: boolean): void {
    for (let seat = 0; seat < this.states.length; seat++) {
      const state = this.states[seat]
      const boost = state.boost
      const next = matchSpawn(seat)
      Object.assign(state, next)
      if (!resetBoost) state.boost = boost
    }
    this.carrier = -1
    this.passTo = -1
  }

  private clearEdges(): void {
    for (const slot of this.held) {
      slot.pass = false
      slot.bat = false
    }
  }

  private decayGuards(dt: number): void {
    for (const guard of this.guards) {
      guard.warn = Math.max(0, guard.warn - dt)
      if (guard.stickTime > 0) {
        guard.stickTime = Math.max(0, guard.stickTime - dt)
        if (guard.stickTime <= 0) guard.stick = 1
      }
    }
  }

  private think(dt: number): void {
    this.aiWait += dt
    if (this.aiWait < AI_STEP) return
    this.aiWait = 0
    for (let seat = 0; seat < this.states.length; seat++) {
      if (!this.bots[seat]) continue
      const slot = this.held[seat]
      const act = botCommand({
        seat,
        team: planBySeat(seat).team,
        role: planBySeat(seat).role,
        self: this.states[seat],
        riders: this.states,
        carrier: this.quaffle.carried ? this.carrier : -1,
        quaffle: this.quaffle,
        bludgers: this.bludgers,
        snitch: this.snitch.live ? this.snitch : null,
        shootLeft: slot.shootLeft,
      })
      slot.cmd = act.cmd
      slot.pass = act.pass
      slot.shoot = act.shoot
      slot.bat = act.bat
      slot.shootLeft = act.shootLeft
      slot.hold = null
      slot.aim = null
    }
  }

  private fly(dt: number): void {
    for (let seat = 0; seat < this.states.length; seat++) {
      const state = this.states[seat]
      const slot = this.held[seat]
      const cmd = scaleStick(slot.cmd, this.guards[seat]?.stick ?? 1)
      const carrying = this.quaffle.carried && this.carrier === seat
      const boostBefore = state.boost
      if (carrying) applyCarrySpeed(state, cmd, boostBefore)
      stepFlight(state, cmd, dt)
      if (carrying) applyCarrySpeed(state, cmd, boostBefore)
      if (slot.shootLeft > 0 && !this.bots[seat]) slot.shootLeft = Math.max(0, slot.shootLeft - dt)
    }
  }

  private iron(dt: number): void {
    const riders = this.states.map((state) => ({ x: state.x, y: state.y, z: state.z }))
    const swings = this.states.map((state, seat) => {
      const slot = this.held[seat]
      return {
        swing: this.swings[seat],
        aim: flightForward(state),
        nose: flightForward(state),
        striker: seat,
        edge: slot.bat,
      }
    })
    const result = stepBludgers(this.bludgers, swings[0].swing, this.guards, {
      dt,
      swing: swings[0].edge,
      aim: swings[0].aim,
      nose: swings[0].nose,
      striker: 0,
      riders,
      swings: swings.slice(1),
    })
    const follow = createSeatFollow()
    follow.carrier = this.carrier
    for (const hit of result.hits) {
      const state = this.states[hit.rider]
      if (!state) continue
      const vel = flyerVelocity(state)
      this.impacts[hit.rider]++
      applyKnock(state, hit.knock)
      if (dropFromHit(this.quaffle, follow, hit.rider, vel)) {
        this.carrier = -1
        this.passTo = -1
      }
    }
  }

  private body(seat: number, aim: Vec): QuaffleInput {
    const state = this.states[seat]
    return {
      dt: 0,
      anchor: riderPoint(state, QUAFFLE.carry),
      aim,
      nose: flightForward(state),
      rider: { x: state.x, y: state.y, z: state.z },
      riderVel: flyerVelocity(state),
      carrierSpeed: state.speed,
      pass: false,
      shootHeld: false,
      catcherId: seat,
    }
  }

  private ball(dt: number): void {
    const q = this.quaffle
    const before = q.score
    const prev = { x: q.x, y: q.y, z: q.z }
    const carrier = q.carried ? this.carrier : -1
    let aim: Vec = { x: 0, y: 0, z: -1 }
    let pass = false
    let shoot = false
    if (carrier >= 0) {
      const slot = this.held[carrier]
      const mate = this.states[teammateSeat(carrier)]
      aim = slot.aim ?? flightForward(this.states[carrier])
      pass = slot.pass
      shoot = slot.shoot
      if (pass && mate) {
        const from = riderPoint(this.states[carrier], QUAFFLE.carry)
        aim = passDirection(from, passExitSpeed(this.states[carrier].speed), mate, flyerVelocity(mate))
        this.passTo = teammateSeat(carrier)
      }
      q.caughtBy = carrier
    }
    const primary = carrier >= 0 ? this.body(carrier, aim) : this.body(0, aim)
    if (carrier < 0) {
      primary.rider = { x: 0, y: ARENA.maxY * 8, z: 0 }
      primary.riderVel = { x: 0, y: 0, z: 0 }
      primary.catcherId = -1
    }
    primary.dt = dt
    primary.pass = pass
    primary.shootHeld = shoot
    primary.aim = aim
    if (carrier >= 0) {
      const slot = this.held[carrier]
      if (!shoot && slot.hold != null) {
        const released = slot.hold
        slot.hold = null
        if (released > 0) primary.shootHold = released
      } else if (shoot && slot.hold != null) {
        primary.shootHold = slot.hold
      }
    }
    const catchers = carrier >= 0 ? [] : this.states.map((_, seat) => {
      const input = this.body(seat, flightForward(this.states[seat]))
      input.dt = dt
      return input
    })
    stepQuaffle(q, { ...primary, catchers })

    if (q.score === before && !q.carried && this.passTo >= 0) {
      const target = this.states[this.passTo]
      if (target && segmentHitsRider(prev, q, target)) {
        q.carried = true
        q.caughtBy = this.passTo
        q.passFlight = false
        q.lob = -1
        q.charge = 0
        q.shotFlight = false
        q.vx = 0
        q.vy = 0
        q.vz = 0
      }
    }
    if (q.carried) this.carrier = q.caughtBy
    else if (carrier >= 0) {
      this.carrier = -1
    }

    if (q.score === before || this.phaseNow() === 'over') return
    const facing = q.lastFacing
    const team: TeamId | null = facing === -1 ? 0 : facing === 1 ? 1 : null
    if (team === null) return
    this.scores[team] += QUAFFLE.goalPoints
    this.goalFlash = 1.35
    this.goalTeam = team
    this.carrier = -1
    this.passTo = -1
    if (this.phase === 'extra') {
      this.finish(team, 'extra')
      return
    }
    this.freeze = MATCH.freeze
    this.respawn(false)
    q.x = QUAFFLE.restart.x
    q.y = QUAFFLE.restart.y
    q.z = QUAFFLE.restart.z
    q.carried = false
    q.vx = 0
    q.vy = 0
    q.vz = 0
  }

  private mote(dt: number): void {
    const riders = this.states.map((state) => ({ x: state.x, y: state.y, z: state.z }))
    stepSnitch(this.snitch, {
      dt,
      matchTime: this.elapsed,
      releaseAt: 0,
      riders,
      seeker: null,
      quaffleScore: this.scores[0] + this.scores[1],
    })
    if (!this.snitch.live || this.snitch.over) {
      this.contact.fill(0)
      return
    }
    for (let seat = 0; seat < this.states.length; seat++) {
      const plan = planBySeat(seat)
      if (plan.role !== 'seeker') {
        this.contact[seat] = 0
        continue
      }
      const state = this.states[seat]
      const gap = Math.hypot(this.snitch.x - state.x, this.snitch.y - state.y, this.snitch.z - state.z)
      const speed = Math.hypot(state.speed, state.slip)
      const speedOk = Math.abs(speed - this.snitch.speed) <= SNITCH.speedWindow
      if (gap <= SNITCH.overlap && speedOk) this.contact[seat] += dt
      else this.contact[seat] = 0
      if (this.contact[seat] < SNITCH.hold) continue
      this.scores[plan.team] += SNITCH.points
      this.snitch.caught = true
      this.snitch.over = true
      this.snitch.flash = 1.6
      this.snitch.vx = 0
      this.snitch.vy = 0
      this.snitch.vz = 0
      this.catchTeam = plan.team
      this.finish(plan.team, 'snitch')
      this.catchFlash = 1.6
      return
    }
  }

  private advanceClock(dt: number): void {
    this.elapsed += dt
    this.clock -= dt
    if (this.clock > 0) return
    this.clock = 0
    if (this.phase === 'live') {
      if (this.scores[0] === this.scores[1]) {
        this.phase = 'extra'
        this.clock = MATCH.extra
        this.banner = 'Extra'
        this.bannerTime = MATCH.banner
        return
      }
      this.finish(this.scores[0] > this.scores[1] ? 0 : 1, 'clock')
      return
    }
    if (this.scores[0] === this.scores[1]) this.finish(-1, 'draw')
    else this.finish(this.scores[0] > this.scores[1] ? 0 : 1, 'clock')
  }

  /** The snitch is loose for the whole live match. A second call leaves it where it is. */
  private looseSnitch(): void {
    if (this.snitch.live || this.snitch.over) return
    const riders = this.states.map((state) => ({ x: state.x, y: state.y, z: state.z }))
    stepSnitch(this.snitch, {
      dt: 0,
      matchTime: this.elapsed,
      releaseAt: 0,
      riders,
      seeker: null,
      quaffleScore: this.scores[0] + this.scores[1],
    })
  }

  private phaseNow(): MatchSnapshot['phase'] {
    return this.phase
  }

  private finish(winner: -1 | 0 | 1, reason: MatchSnapshot['reason']): void {
    this.phase = 'over'
    this.winner = winner
    this.reason = reason
    this.clock = Math.max(0, this.clock)
  }
}

