import { Training, drills, type Drill } from '../src/game/training.ts'
import { idleCommand, passLead } from '../src/game/possession.ts'
import { MatchSim } from '../src/game/match.ts'
import { matchSpawn, MATCH } from '../src/game/match-plan.ts'
import { TICK_DT } from '../src/net/types.ts'
import { FLIGHT } from '../src/game/flight.ts'
import { shotVelocity, QUAFFLE } from '../src/game/quaffle.ts'
import { BALL_BOX, BALL_GAP, offscreenBallCues } from '../src/game/markers.ts'
import { hoopMarks } from '../src/game/hoop-marks.ts'
import { botCommand, type BotRead } from '../src/game/ai.ts'

function check(name: string, ok: boolean) {
  if (!ok) throw Error(name)
  console.log('ok  ' + name)
}
const aim = { x: 0, y: Math.sin(-0.22), z: -Math.cos(0.22) }
for (const name of Object.keys(drills) as Drill[]) {
  const t = new Training(name)
  for (let n = 0; n < 61 && t.sim.phase === 'countdown'; n++) t.step(idleCommand(), {})
  check(name + ' countdown starts a fresh drill', t.sim.phase === 'live' && t.sim.elapsed === 0)
  for (let i = 0; i < 150 && !t.result; i++) {
    const thrust = (name === 'Tackle' && i < 11) || (name === 'Seek' && i < 10) ? 1 : 0
    t.step(
      { ...idleCommand(), thrust },
      {
        pass: name === 'Pass' && i === 1,
        shoot: name === 'Shoot' && i < 14,
        aim,
        hold: 0.45,
        tackle: name === 'Tackle' && i === 7,
        defend: name === 'Defend' && i >= 25,
      },
    )
  }
  check(name + ' drill can be completed with actual controls', t.result === 'Complete')
  if (name === 'Pass') {
    const s = t.sim
    const h = hoopMarks().find((h) => h.x === 0 && h.facing === -1)!
    Object.assign(s.states[1], { x: h.x, y: h.y, z: h.z + 1, speed: FLIGHT.cruise })
    Object.assign(s.quaffle, { x: h.x, y: h.y, z: h.z + 0.5 })
    s.tick(TICK_DT)
    check(
      'a completed pass into a carried finish credits both seats',
      s.stats[0].assists === 1 && s.stats[1].goals === 1,
    )
  } else check(name + ' earns one statistic', Object.values(t.sim.stats[t.seat]).reduce((a, b) => a + b, 0) === 1)
}
const sim = new MatchSim([0, 1, 2, 3].map(matchSpawn), [false, false, false, false])
sim.phase = 'live'
Object.assign(sim.quaffle, { y: 180, x: 60, score: 10, releases: 4 })
for (let i = 0; i < Math.floor((MATCH.looseLimit - 1) / TICK_DT); i++) sim.tick(TICK_DT)
check('loose ball reset gives advance notice', sim.view().banner.startsWith('Reset'))
for (let i = 0; i < 33; i++) sim.tick(TICK_DT)
check(
  'midfield restart preserves event history',
  sim.quaffle.x === 0 && sim.quaffle.score === 10 && sim.quaffle.releases === 4,
)
const v = shotVelocity({ x: 0, y: 10, z: 30 }, aim, 0.45)!
check('guide uses sweet spot velocity', Math.abs(Math.hypot(v.x, v.y, v.z) - 40) < 0.001)
check('tap has no shot guide', !shotVelocity(sim.quaffle, aim, 0.05))
const zero = { x: 0, y: 0, z: 0 }
const mate = { x: 0, y: 0, z: -40 }
const lead = passLead(zero, 40, mate, zero, { x: 0.1, y: 0, z: -1 })
check('directional pass stays in catch reach', lead.x > 0 && lead.x < QUAFFLE.catchRadius)
const gap = BALL_GAP.phone
for (const x of [-2, 0, 1, 2]) {
  const cues = offscreenBallCues(
    (['quaffle', 'snitch', 'iron', 'iron'] as const).map((kind, id) => ({
      kind,
      id: String(id),
      ndcX: x,
      ndcY: -2,
      ahead: true,
    })),
    BALL_BOX.phone,
    gap,
    null,
  )
  check(
    'four phone chips separate on a shared bearing ' + x,
    cues.every((a, i) => cues.slice(i + 1).every((b) => Math.hypot((a.x - b.x) / gap.x, (a.y - b.y) / gap.y) >= 0.999)),
  )
}
const read: BotRead = {
  seat: 0,
  team: 0,
  role: 'field',
  level: 'normal',
  self: sim.states[0],
  riders: sim.states,
  carrier: 2,
  quaffle: sim.quaffle,
  bludgers: [],
  snitch: null,
  shootLeft: 0,
}
Object.assign(read.self, { x: 0, y: 30, z: 0, yaw: 0, pitch: 0 })
Object.assign(sim.states[2], { x: 0, y: 30, z: -2, yaw: Math.PI })
check('nearby bot attempts a tackle', !!botCommand(read).tackle)
sim.carrier = 0
sim.quaffle.carried = true
check('carrier sees a tackle threat', !!sim.view().threats?.[0])
Object.assign(sim.bludgers[0], { mode: 'live', x: 10, y: 30, z: 0, vx: -30, vy: 0, vz: -read.self.speed })
check('incoming iron warning uses relative velocity', sim.view().threats?.[0] === 'Iron · right')
const ring = hoopMarks().find((h) => h.facing === 1)!
Object.assign(read.self, { x: ring.x, y: ring.y, z: ring.z })
Object.assign(sim.quaffle, { x: ring.x, y: ring.y, z: ring.z - 20 })
check('bot guards an incoming attack', !!botCommand(read).defend)
Object.assign(read.self, { x: 0, y: 30, z: 0, boost: 0.1 })
Object.assign(sim.quaffle, { x: 0, y: 30, z: -100 })
read.carrier = -1
check('depleted bot can recharge', !botCommand(read).cmd.boost)
read.level = 'easy'
check('easy bot releases boost below the activation floor', !botCommand(read).cmd.boost)
