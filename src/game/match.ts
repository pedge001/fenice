import { hoopMarks } from './hoop-marks.ts'
import { AI_LEVEL, botCommand, type AiLevel } from './ai.ts'
import { ARENA } from './arena.ts'
import {
  DEFENSE,
  looseToward,
  nearOwnHoop,
  resolveShotBlock,
  stealConnects,
  teamOf,
} from './defense.ts'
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
import { flightForward, type FlightCmd, type FlightState } from './flight.ts'
import { clamp } from './math.ts'
import { MATCH, matchSpawn, planBySeat, roleLabel, passingTarget, type TeamId } from './match-plan.ts'
import { createSeatFollow, flyerVelocity, idleCommand, receiveCommand, receivePoint, passDirection, riderPoint, segmentHitsRider } from './possession.ts'
import {
  crossesHoop,
  stepRiderFlight,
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
  /** Edge. Opens the steal window. */
  tackle: boolean
  /** Held. Shrinks your rings while you are in range. */
  defend: boolean
}

interface Held {
  cmd: FlightCmd
  pass: boolean
  shoot: boolean
  bat: boolean
  tackle: boolean
  defend: boolean
  shootLeft: number
  hold: number | null
  aim: Vec | null
}

interface Guard {
  /** Seconds left in the steal window. */
  window: number
  /** Seconds until Tackle can open again. */
  cool: number
  /** Seconds left on the shrunk rings. */
  guard: number
  /** Seconds until Defend can shrink again. */
  guardCool: number
}

const AI_STEP = 0.1

function blankHeld(): Held {
  return { cmd: idleCommand(), pass: false, shoot: false, bat: false, tackle: false, defend: false, shootLeft: 0, hold: null, aim: null }
}

function unitAim(raw: Vec | null | undefined): Vec | null {
  if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y) || !Number.isFinite(raw.z)) return null
  const len = Math.hypot(raw.x, raw.y, raw.z)
  if (len < 1e-4) return null
  return { x: raw.x / len, y: raw.y / len, z: raw.z / len }
}

function blankGuard(): Guard {
  return { window: 0, cool: 0, guard: 0, guardCool: 0 }
}

/**
 * Shared simulation for local solo play, drills and server-authoritative rooms.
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
  catchPoints = 0
  catchTeam: -1 | 0 | 1 = -1
  banner = ''
  bannerTime = 0
  readonly quaffle: QuaffleState = createQuaffleState()
  readonly bludgers: [BludgerState, BludgerState] = createBludgers()
  readonly snitch: SnitchState = createSnitchState(7)
  private readonly swings: SwingState[]
  private readonly guards: RiderGuard[]
  private readonly held: Held[]
  private readonly impacts
  private readonly contact
  private handoffUntil = 0
  private aiWait = 0
  private readonly aiCool
  private passer = -1
  private passTo = -1
  private passUntil = 0
  private assister = -1
  private scorer = -1
  private returnIn = 0
  private looseAge = 0
  private saved = false
  readonly stats

  private threat(seat: number) {
    const self = this.states[seat]
    const v = flyerVelocity(self)
    for (const b of this.bludgers) {
      if (b.mode !== 'live' || (b.striker === seat && b.immune > 0)) continue
      const x = b.x - self.x,
        y = b.y - self.y,
        z = b.z - self.z
      const u = b.vx - v.x,
        w = b.vy - v.y,
        l = b.vz - v.z
      const t = -(x * u + y * w + z * l) / Math.max(1, u * u + w * w + l * l)
      if (t <= 0 || t > 0.95 || Math.hypot(x + t * u, y + t * w, z + t * l) > 3) continue
      const side = x * Math.cos(self.yaw) + z * Math.sin(self.yaw)
      return side > 1 ? 'Iron · right' : side < -1 ? 'Iron · left' : 'Iron incoming'
    }
    if (this.carrier !== seat) return ''
    for (const [i, r] of this.states.entries()) {
      if (teamOf(i) === teamOf(seat) || this.guard[i].cool > 0) continue
      const dx = self.x - r.x,
        dy = self.y - r.y,
        dz = self.z - r.z
      const gap = Math.hypot(dx, dy, dz)
      const nose = flightForward(r)
      if (gap > 12 || dx * nose.x + dy * nose.y + dz * nose.z < gap * 0.52) continue
      const side = dx * Math.cos(self.yaw) + dz * Math.sin(self.yaw)
      return side > 1 ? 'Tackle · left' : side < -1 ? 'Tackle · right' : 'Tackle near'
    }
    return ''
  }
  /** Seat that released the live shot, or −1. */
  shotFrom = -1
  /** Where that shot left the hand. */
  shotOrigin: Vec = { x: 0, y: 0, z: 0 }
  private readonly guard: Guard[]
  /** Practice level for every empty seat. The room sets this before the countdown. */
  readonly level: AiLevel

  constructor(states: FlightState[], bots: boolean[], level: AiLevel = 'normal') {
    this.states = states
    this.stats = states.map(() => ({ goals: 0, assists: 0, steals: 0, saves: 0, catches: 0 }))
    this.aiCool = states.map(() => 0)
    this.contact = states.map(() => 0)
    this.impacts = states.map(() => 0)
    this.guard = states.map(() => blankGuard())
    this.held = states.map(() => blankHeld())
    this.guards = createRiderGuards(states.length)
    this.swings = states.map(() => createSwing())
    this.bots = bots.slice()
    this.level = level
    states.forEach((state, seat) => Object.assign(state, matchSpawn(seat)))
    this.quaffle.x = QUAFFLE.restart.x
    this.quaffle.y = QUAFFLE.restart.y
    this.quaffle.z = QUAFFLE.restart.z
  }

  /** Replace the command used the next time this seat is stepped. Edges last one tick. */
  hold(seat: number, cmd: FlightCmd, action: Partial<MatchAction> = {}): void {
    const slot = this.held[seat]
    if (!slot) return
    slot.cmd = cmd
    slot.defend = action.defend === true
    if (action.repeat) return
    slot.pass = action.pass === true
    slot.shoot = action.shoot === true
    slot.bat = action.bat === true
    if (action.hold == null || !Number.isFinite(action.hold)) slot.hold = null
    else slot.hold = clamp(action.hold, 0, 2)
    slot.aim = unitAim(action.aim)
    slot.tackle = action.tackle === true
  }

  setBot(seat: number, bot: boolean): void {
    if (this.bots[seat] === undefined) return
    if (this.bots[seat] !== bot) this.held[seat] = blankHeld()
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

    if (this.returnIn > 0) {
      this.returnIn = this.clock <= MATCH.finalWindow ? 0 : Math.max(0, this.returnIn - dt)
      if (!this.returnIn) Object.assign(this.snitch, createSnitchState(this.snitch.seed + 1))
    }
    this.looseSnitch()
    this.think(dt)
    this.fly(dt)
    this.iron(dt)
    if (this.phaseNow() === 'over') return
    this.stepDefense(dt)
    this.ball(dt)
    if (this.phaseNow() !== 'over') this.checkLoose(dt)
    if (this.phaseNow() === 'over') return
    this.mote(dt)
    if (this.phaseNow() === 'over') return
    this.advanceClock(dt)
    this.clearEdges()
  }

  private checkLoose(dt: number) {
    const q = this.quaffle
    if (q.carried) {
      this.looseAge = 0
      return
    }
    this.looseAge += dt
    if (this.looseAge < MATCH.looseLimit) return
    // Preserve cumulative score and event serials across a neutral restart.
    Object.assign(q, QUAFFLE.restart, {
      vx: 0,
      vy: 0,
      vz: 0,
      lock: QUAFFLE.restartLock,
      charge: 0,
      passFlight: false,
      shotFlight: false,
      travel: 0,
      lob: -1,
      caughtBy: -1,
    })
    this.assister = this.scorer = this.shotFrom = this.passTo = -1
    this.looseAge = 0
    this.banner = 'Ball at midfield'
    this.bannerTime = 1.5
  }

  view(): MatchSnapshot {
    const q = this.quaffle
    return {
      phase: this.phase,
      bots: this.bots.slice(),
      respawn: this.returnIn,
      threats: this.states.map((_, i) => this.threat(i)),
      stats: this.phase === 'over' ? this.stats.map((s) => ({ ...s })) : undefined,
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
      catchPoints: this.catchPoints,
      winner: this.winner,
      reason: this.reason,
      roles: this.states.map((_, seat) => roleLabel(planBySeat(seat).role)),
      warn: this.guards.map((guard) => guard.warn),
      swing: this.swings.map((swing) => swing.time),
      banner:
        this.looseAge >= MATCH.looseLimit - 3 ? 'Reset in ' + Math.ceil(MATCH.looseLimit - this.looseAge) : this.banner,
      tackle: this.guard.map((item) => item.window),
      tackleCool: this.guard.map((item) => item.cool),
      defend: this.guard.map((item) => item.guard),
    }
  }

  private clearEdges(): void {
    for (const slot of this.held) {
      slot.pass = false
      slot.bat = false
      slot.tackle = false
    }
  }

  private think(dt: number): void {
    for (let i = 0; i < this.held.length; i++) {
      const slot = this.held[i]
      if (!this.bots[i] || !slot.shoot) continue
      if (!this.quaffle.carried || this.carrier !== i) {
        slot.shoot = false
        slot.shootLeft = 0
        this.aiCool[i] = 0
        continue
      }
      slot.shootLeft = Math.max(0, slot.shootLeft - dt)
      if (!slot.shootLeft) {
        slot.shoot = false
        this.aiCool[i] = 0.15
      }
    }
    this.aiWait += dt
    if (this.aiWait < AI_STEP) return
    const step = this.aiWait
    this.aiWait = 0
    const react = AI_LEVEL[this.level].react
    for (let seat = 0; seat < this.states.length; seat++) {
      if (!this.bots[seat]) continue
      const slot = this.held[seat]
      if (slot.shootLeft > 0) {
        slot.shoot = true
        slot.cmd.yaw = 0
        slot.cmd.pitch = 0
        slot.cmd.lookYaw = 0
        slot.cmd.lookPitch = 0
        slot.cmd.boost = false
        slot.cmd.strafe = 0
        continue
      }
      this.aiCool[seat] -= step
      if (this.aiCool[seat] > 1e-6) continue
      const quaffle = this.quaffle
      const act = botCommand({
        defense: this.guard[seat],
        seat,
        team: planBySeat(seat).team,
        role: planBySeat(seat).role,
        level: this.level,
        needGoal: this.clock <= MATCH.finalWindow &&
          this.scores[planBySeat(seat).team] + SNITCH.points < this.scores[planBySeat(seat).team === 0 ? 1 : 0],
        self: this.states[seat],
        riders: this.states,
        carrier: quaffle.carried ? this.carrier : -1,
        quaffle,
        bludgers: this.bludgers,
        snitch: this.snitch.live && !this.snitch.caught ? this.snitch : null,
        shootLeft: 0,
      })
      slot.cmd = act.cmd
      slot.pass = act.pass
      slot.shoot = act.shoot
      slot.bat = act.bat
      slot.tackle = act.tackle === true
      slot.defend = act.defend === true
      slot.shootLeft = act.shootLeft
      slot.hold = act.shoot ? act.shootLeft : null
      slot.aim = null
      // Keep the hunt competitive early. Hard seekers switch to full reaction
      // speed for the final window and whenever they rejoin field play.
      const hunt =
        planBySeat(seat).role === 'seeker' &&
        this.level === 'hard' &&
        this.clock > MATCH.finalWindow &&
        this.snitch.live &&
        !this.snitch.caught
      this.aiCool[seat] = hunt ? AI_LEVEL.normal.react : react
    }
  }

  private fly(dt: number): void {
    for (let seat = 0; seat < this.states.length; seat++) {
      const state = this.states[seat]
      const slot = this.held[seat]
      const receiving = this.bots[seat] && seat === this.passTo && this.quaffle.passFlight && this.elapsed <= this.passUntil
      const cmd = receiving ? receiveCommand : scaleStick(slot.cmd, this.guards[seat]?.stick ?? 1)
      const carrying = this.quaffle.carried && this.carrier === seat
      stepRiderFlight(state, cmd, dt, carrying)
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
        this.assister = this.scorer = -1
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

  private stepDefense(dt: number): void {
    for (let seat = 0; seat < this.states.length; seat++) {
      const slot = this.held[seat]
      const guard = this.guard[seat]
      if (!slot || !guard) continue
      if (guard.cool > 0 && guard.window <= 0) guard.cool = Math.max(0, guard.cool - dt)
      const pressed = slot.tackle && this.carrier !== seat && guard.cool <= 0 && guard.window <= 0
      if (pressed) guard.window = DEFENSE.stealWindow
      if (guard.window > 0) {
        if (this.connectSteal(seat)) {
          guard.window = 0
          guard.cool = DEFENSE.stealRecovery
        } else {
          guard.window = Math.max(0, guard.window - dt)
          if (guard.window === 0) guard.cool = DEFENSE.stealCooldown
        }
      }
      const state = this.states[seat]
      const holding = slot.defend && nearOwnHoop(teamOf(seat), state)
      if (guard.guard > 0) {
        if (!holding) {
          guard.guard = 0
          guard.guardCool = DEFENSE.defendCooldown
        } else {
          guard.guard = Math.max(0, guard.guard - dt)
          if (guard.guard === 0) guard.guardCool = DEFENSE.defendCooldown
        }
      } else if (guard.guardCool > 0) {
        guard.guardCool = Math.max(0, guard.guardCool - dt)
      }
      if (guard.guard <= 0 && guard.guardCool <= 0 && holding) guard.guard = DEFENSE.defendWindow
    }
  }

  /** Knock the quaffle loose toward this seat. False when the window does not connect. */
  private connectSteal(seat: number): boolean {
    const carrier = this.carrier
    if (carrier < 0 || carrier === seat) return false
    if (teamOf(carrier) === teamOf(seat)) return false
    const holder = this.states[carrier]
    const tackler = this.states[seat]
    if (!holder || !tackler) return false
    const from = { x: holder.x, y: holder.y, z: holder.z }
    const to = { x: tackler.x, y: tackler.y, z: tackler.z }
    if (!stealConnects({
      tackler: to,
      tacklerNose: flightForward(tackler),
      tacklerVel: flyerVelocity(tackler),
      carrier: from,
      carrierVel: flyerVelocity(holder),
    })) return false
    const loose = looseToward(riderPoint(holder, QUAFFLE.carry), to)
    const q = this.quaffle
    q.carried = false
    q.caughtBy = -1
    q.passFlight = false
    q.lob = -1
    q.charge = 0
    this.stats[seat].steals++
    this.assister = this.scorer = -1
    q.shotFlight = false
    q.lock = QUAFFLE.releaseLock
    q.x = loose.x
    q.y = loose.y
    q.z = loose.z
    q.vx = loose.vx
    q.vy = loose.vy
    q.vz = loose.vz
    this.carrier = -1
    this.passTo = -1
    this.shotFrom = -1
    return true
  }

  private mouthScale(facing: -1 | 1): number {
    for (let seat = 0; seat < this.guard.length; seat++) {
      if (this.guard[seat].guard <= 0) continue
      if (teamOf(seat) === 0 ? facing === 1 : facing === -1) return DEFENSE.defendShrink
    }
    return 1
  }

  private ball(dt: number): void {
    const q = this.quaffle
    const before = q.score
    const prev = { x: q.x, y: q.y, z: q.z }
    const carrier = q.carried ? this.carrier : -1
    if (carrier >= 0) this.scorer = carrier
    if (this.elapsed > this.passUntil) this.passTo = -1
    let aim: Vec = { x: 0, y: 0, z: -1 }
    let pass = false
    let shoot = false
    if (carrier >= 0) {
      const slot = this.held[carrier]
      aim = slot.aim ?? flightForward(this.states[carrier])
      const target = slot.pass ? passingTarget(carrier, this.states, this.bots[carrier] ? null : aim) : -1
      const mate = this.states[target]
      pass = slot.pass && !!mate
      shoot = slot.shoot
      if (pass && mate) {
        const from = riderPoint(this.states[carrier], QUAFFLE.carry)
        const speed = passExitSpeed(this.states[carrier].speed)
        const meet = this.bots[target] ? receivePoint(from, speed, mate, dt) : mate
        aim = passDirection(from, speed, meet, this.bots[target] ? { x: 0, y: 0, z: 0 } : flyerVelocity(mate), slot.aim ?? undefined)
        this.passTo = target
        this.passer = carrier
        this.passUntil = this.elapsed + (this.bots[target] ? Math.min(5, Math.hypot(meet.x - from.x, meet.y - from.y, meet.z - from.z) / speed + .55) : 5)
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
    // Count only ticks in possession. Accept sub-tick release timing within one step.
    if (carrier >= 0 && !shoot && q.charge > 0) {
      const report = this.held[carrier].hold
      if (report != null && report > 0) primary.shootHold = clamp(report, q.charge - dt, q.charge + dt)
    }
    if (carrier >= 0) this.saved = false
    const striker = carrier >= 0 ? carrier : this.shotFrom
    const origin = carrier >= 0 ? { x: q.x, y: q.y, z: q.z } : this.shotOrigin
    const bodies = this.states.map((state, id) => ({ id, pos: { x: state.x, y: state.y, z: state.z } }))
    const catchers = carrier >= 0 ? [] : this.states.map((_, seat) => {
      const input = this.body(seat, flightForward(this.states[seat]))
      input.dt = dt
      return input
    })
    stepQuaffle(q, {
      ...primary,
      catchers,
      // A defender may already be crossing their own goal when the handoff occurs.
      // A release ends protection immediately, including during this step.
      mouth: (facing) => this.elapsed < this.handoffUntil && q.carried && facing === q.lastFacing
        ? 0 : this.mouthScale(facing),
      beforeScore: (state, from) => {
        const credit = (id: number) => {
          if (!this.saved && striker >= 0 && teamOf(id) !== teamOf(striker)) {
            this.stats[id].saves++
            this.saved = true
          }
        }
        if (resolveShotBlock(state, from, { striker, origin, bodies, onBlock: credit })) return
        if (striker < 0 || this.saved || !this.guard.some((g) => g.guard > 0)) return
        for (const hoop of hoopMarks()) {
          if (
            !crossesHoop(from, state, hoop) ||
            crossesHoop(from, state, { ...hoop, r: hoop.r * DEFENSE.defendShrink })
          )
            continue
          const id = this.guard.findIndex((g, i) => g.guard > 0 && teamOf(i) === (hoop.facing === 1 ? 0 : 1))
          if (id >= 0) credit(id)
        }
      },
    })
    if (carrier >= 0 && !q.carried && q.releaseKind === 'shot' && q.score === before && q.releases > 0) {
      this.shotFrom = carrier
      this.shotOrigin = origin
    }
    if (!q.carried || carrier < 0) this.handoffUntil = 0
    if (q.carried || q.score !== before) this.shotFrom = -1

    if (q.score === before && !q.carried && this.passTo >= 0) {
      const target = this.states[this.passTo]
      if (target && segmentHitsRider(prev, q, target, QUAFFLE.receiveRadius)) {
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
    if (q.carried) {
      if (carrier < 0) {
        this.assister = q.caughtBy === this.passTo ? this.passer : -1
        this.aiCool[q.caughtBy] = 0
        this.passTo = -1
      }
      this.carrier = q.caughtBy
    } else if (carrier >= 0) {
      this.carrier = -1
    }

    if (q.score === before || this.phaseNow() === 'over') return
    const facing = q.lastFacing
    const team: TeamId | null = facing === -1 ? 0 : facing === 1 ? 1 : null
    if (team === null) return
    if (this.scorer >= 0 && teamOf(this.scorer) === team) {
      this.stats[this.scorer].goals++
      if (this.assister >= 0 && this.assister !== this.scorer && teamOf(this.assister) === teamOf(this.scorer)) this.stats[this.assister].assists++
    }
    this.assister = this.scorer = -1
    this.scores[team] += QUAFFLE.goalPoints
    this.goalFlash = 1.35
    this.goalTeam = team
    this.carrier = -1
    this.passTo = -1
    if (this.phase === 'extra') {
      this.finish(team, 'extra')
      return
    }
    // Transfer possession at the current socket. The handoff itself is never
    // a swept ball trajectory and must not count as another hoop crossing.
    const receiver = team === 0 ? 2 : 0
    const rider = this.states[receiver]
    const socket = riderPoint(rider, QUAFFLE.carry)
    const velocity = flyerVelocity(rider)
    this.handoffUntil = this.elapsed + 1
    this.carrier = receiver
    Object.assign(q, socket, {
      carried: true, caughtBy: receiver, lock: 0,
      vx: velocity.x, vy: velocity.y, vz: velocity.z,
    })
    this.aiCool.fill(0)
  }

  private mote(dt: number): void {
    if (this.returnIn > 0) return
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
      this.catchPoints = this.phase === 'extra' || this.clock <= MATCH.finalWindow ? SNITCH.points : MATCH.earlyPoints
      this.scores[plan.team] += this.catchPoints
      this.snitch.caught = true
      this.snitch.over = true
      this.snitch.flash = 1.6
      this.snitch.vx = 0
      this.snitch.vy = 0
      this.snitch.vz = 0
      this.catchTeam = plan.team
      this.stats[seat].catches++
      this.contact.fill(0)
      if (this.phase === 'extra' || this.clock <= MATCH.finalWindow) {
        const [a, b] = this.scores
        if (a !== b) this.finish(a > b ? 0 : 1, 'snitch')
        else {
          this.phase = 'extra'
          this.clock = MATCH.extra
          this.returnIn = 0.01
          this.banner = 'Extra'
          this.bannerTime = MATCH.banner
        }
      } else this.returnIn = Math.min(MATCH.returnDelay, this.clock - MATCH.finalWindow)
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
    if (this.snitch.live || this.snitch.over || this.returnIn > 0) return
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

