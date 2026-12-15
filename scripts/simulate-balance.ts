import { createBoostPads, stepBoostPads } from '../src/game/boost-pads.ts'
import { MatchSim } from '../src/game/match.ts'
import { matchSpawn, MATCH } from '../src/game/match-plan.ts'
import { createSnitchState } from '../src/game/snitch.ts'
import { TICK_DT } from '../src/net/types.ts'

for (const level of ['easy', 'normal', 'hard'] as const) {
  const times: number[] = []
  let goals = 0,
    catches = 0,
    extra = 0
  for (let seed = 1; seed <= 20; seed++) {
    const sim = new MatchSim([0, 1, 2, 3].map(matchSpawn), [true, true, true, true], level)
    Object.assign(sim.snitch, createSnitchState(seed))
    const pads = createBoostPads()
    sim.pads = pads
    for (let i = 0; i < 600 / TICK_DT && sim.phase !== 'over'; i++) {
      sim.tick(TICK_DT)
      stepBoostPads(pads, sim.states, TICK_DT)
    }
    if (sim.phase !== 'over' || sim.elapsed < MATCH.seconds - MATCH.finalWindow - 0.001)
      throw Error(level + ' seed ' + seed)
    times.push(sim.elapsed)
    if (sim.elapsed > MATCH.seconds + 0.1) extra++
    goals += sim.quaffle.score / 10
    catches += sim.stats.reduce((sum, s) => sum + s.catches, 0)
  }
  times.sort((a, b) => a - b)
  console.log({
    level,
    goals,
    catches,
    extra,
    seconds: [times[0], (times[9] + times[10]) / 2, times.at(-1)!].map(Math.round),
  })
}
