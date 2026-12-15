import { snitchVolume } from './snitch.ts'
import { MatchSim } from './match.ts'
import { matchSpawn, MATCH } from './match-plan.ts'
import { hoopMarks } from './hoop-marks.ts'
import { createBoostPads, stepBoostPads } from './boost-pads.ts'
import { idleCommand } from './possession.ts'
import { TICK_DT } from '../net/types.ts'
import type { FlightCmd } from './flight.ts'
import type { MatchAction } from './match.ts'

export const drills = {
  Shoot: 'Hold Shoot or F. Release at the gold notch.',
  Pass: 'Face the lead diamond and tap Pass or E.',
  Tackle: 'Close to 2 m behind the carrier. Tap Tackle or T.',
  Defend: 'Hold Defend or R just before the shot reaches the ring.',
  Seek: 'Follow the ember. Match its speed and touch it.',
}
export type Drill = keyof typeof drills

/** A private, untimed copy of the match. Resetting a drill recreates every cooldown. */
export class Training {
  readonly sim = new MatchSim([0, 1, 2, 3].map(matchSpawn), [false, false, false, false])
  readonly pads = createBoostPads()
  readonly seat: number
  result = ''
  readonly drill: Drill
  private readonly scripted: number[]
  constructor(drill: Drill) {
    this.drill = drill
    const sim = this.sim
    sim.countdown = 2
    this.seat = drill === 'Seek' ? 1 : 0
    const hoop = hoopMarks().find((h) => h.x === 0 && h.facing === (drill === 'Defend' ? 1 : -1))!
    const [self, mate, enemy, other] = sim.states
    Object.assign(self, { x: 0, y: hoop.y, z: hoop.z + 85, speed: 10, yaw: 0 })
    Object.assign(mate, { x: 24, y: hoop.y, z: self.z - 12, speed: 27, yaw: 0 })
    Object.assign(enemy, { x: 80, z: 0 })
    Object.assign(other, { x: -80, z: 0 })
    if (drill === 'Shoot') self.y += 16
    if (drill === 'Seek') {
      const { minY, maxY } = snitchVolume()
      const height = (minY + maxY) / 2
      Object.assign(mate, { x: 0, y: height, z: 40, speed: 27 })
      Object.assign(sim.snitch, {
        live: true,
        x: 0,
        y: height,
        z: 32,
        speed: 28,
        vx: 0,
        vy: 0,
        vz: -28,
        yaw: 0,
        wait: 4,
      })
    } else if (drill === 'Defend') {
      Object.assign(self, { z: hoop.z + 5, speed: 0 })
      Object.assign(sim.quaffle, {
        x: hoop.r * 0.8,
        y: hoop.y + 3,
        z: hoop.z - 52,
        vz: 40,
        shotFlight: true,
        releases: 1,
        releaseKind: 'shot',
      })
      sim.shotFrom = 2
    } else {
      if (drill === 'Tackle') {
        Object.assign(self, { z: 35, speed: 27 })
        Object.assign(enemy, { x: 0, y: self.y, z: 30, speed: 25, yaw: 0 })
      }
      sim.carrier = drill === 'Tackle' ? 2 : 0
      const r = sim.states[sim.carrier]
      Object.assign(sim.quaffle, { x: r.x, y: r.y, z: r.z, carried: true, caughtBy: sim.carrier })
    }
    // Scripted flyers keep the speed they were given. Coasting would climb to the new cruise and outrun a pass.
    this.scripted = sim.states.map((state) => state.speed)
  }
  step(cmd: FlightCmd, action: Partial<MatchAction>) {
    if (this.result) return
    const s = this.sim
    s.clock = MATCH.seconds
    s.hold(this.seat, cmd, action)
    for (let i = 0; i < 4; i++) {
      if (i === this.seat) continue
      // The pass drill's receiver is scripted at 27 m/s. Coasting up to cruise leaves the intercept.
      if (this.drill === 'Pass' && i === 1) s.states[i].speed = this.scripted[i]
      s.hold(i, idleCommand())
    }
    s.tick(TICK_DT)
    stepBoostPads(this.pads, s.states, TICK_DT)
    const stats = s.stats[this.seat]
    if (
      this.drill === 'Pass'
        ? s.carrier === 1 && s.quaffle.releaseKind === 'pass'
        : this.drill === 'Shoot'
          ? stats.goals > 0 && s.quaffle.releases > 0
          : this.drill === 'Tackle'
            ? stats.steals > 0
            : this.drill === 'Seek'
              ? stats.catches > 0
              : stats.saves > 0
    )
      this.result = 'Complete'
    else if (
      (this.drill === 'Shoot' && s.quaffle.z < hoopMarks().find((h) => h.x === 0 && h.facing === -1)!.z - 2) ||
      s.goalFlash > 0 ||
      (this.drill === 'Defend' && s.elapsed > 2)
    )
      this.result = 'Try again'
  }
}
