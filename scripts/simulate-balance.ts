import { createBoostPads, stepBoostPads } from '../src/game/boost-pads.ts'
import { MatchSim } from '../src/game/match.ts'
import { matchSpawn, MATCH } from '../src/game/match-plan.ts'
import { hoopMarks } from '../src/game/hoop-marks.ts'
import { QUAFFLE } from '../src/game/quaffle.ts'
import type { AiLevel } from '../src/game/ai.ts'
import { createSnitchState } from '../src/game/snitch.ts'
import { TICK_DT } from '../src/net/types.ts'

// Identical edge shots isolate defense from differences in opposing shooting accuracy.
function defenseTrial(level: AiLevel) {
  const hoop = hoopMarks().find((h) => h.x === 0 && h.facing === 1)!
  let saves = 0,
    attempts = 0
  for (const x of [-55, -43, -30, -15, 0, 15, 30, 43, 55])
    for (const frames of [5, 8, 14, 20, 30, 40, 50, 60]) {
      const sim = new MatchSim([0, 1, 2, 3].map(matchSpawn), [true, false, false, false], level)
      sim.phase = 'live'
      const t = frames * TICK_DT
      Object.assign(sim.states[0], { x, y: hoop.y, z: hoop.z + 5, speed: 18, yaw: 0 })
      Object.assign(sim.quaffle, {
        x: hoop.r * 0.8,
        z: hoop.z - 40 * t,
        y: hoop.y + QUAFFLE.shotDrop * 0.5 * t * (t + TICK_DT),
        vz: 40,
        shotFlight: true,
        releases: 1,
        releaseKind: 'shot',
      })
      sim.shotFrom = 2
      for (let j = 0; j < frames + 2; j++) sim.tick(TICK_DT)
      attempts++
      saves += sim.stats[0].saves
    }
  return { saves, attempts }
}

for (const level of ['easy', 'normal', 'hard'] as const) {
  let steals = 0,
    saves = 0,
    pickups = 0,
    guards = 0,
    attempts = 0,
    shots = 0,
    passes = 0
  const times: number[] = []
  let goals = 0,
    catches = 0,
    extra = 0
  for (let seed = 1; seed <= 20; seed++) {
    const sim = new MatchSim([0, 1, 2, 3].map(matchSpawn), [true, true, true, true], level)
    Object.assign(sim.snitch, createSnitchState(seed))
    const pads = createBoostPads()
    sim.pads = pads
    let before = sim.view()
    for (let i = 0; i < 600 / TICK_DT && sim.phase !== 'over'; i++) {
      const live = pads.map((p) => p.live)
      const releases = sim.quaffle.releases
      sim.tick(TICK_DT)
      const after = sim.view()
      for (let seat = 0; seat < 4; seat++) {
        if (after.defend?.[seat] && !before.defend?.[seat]) guards++
        if ((after.tackle?.[seat] || after.tackleCool?.[seat]) && !before.tackle?.[seat] && !before.tackleCool?.[seat])
          attempts++
      }
      before = after
      if (sim.quaffle.releases > releases) {
        if (sim.quaffle.releaseKind === 'shot') shots++
        else passes++
      }
      stepBoostPads(pads, sim.states, TICK_DT)
      pickups += pads.filter((p, i) => live[i] && !p.live).length
    }
    if (sim.phase !== 'over' || sim.elapsed < MATCH.seconds - MATCH.finalWindow - 0.001)
      throw Error(level + ' seed ' + seed)
    for (const row of sim.stats) {
      steals += row.steals
      saves += row.saves
    }
    times.push(sim.elapsed)
    if (sim.elapsed > MATCH.seconds + 0.1) extra++
    goals += sim.quaffle.score / 10
    catches += sim.stats.reduce((sum, s) => sum + s.catches, 0)
  }
  times.sort((a, b) => a - b)
  console.log({
    level,
    defenseTrial: defenseTrial(level),
    goals,
    shots,
    passes,
    attempts,
    steals,
    guards,
    saves,
    pickups,
    catches,
    extra,
    seconds: [times[0], (times[9] + times[10]) / 2, times.at(-1)!].map(Math.round),
  })
}
