import { attackRing, botCommand, inbound, type AiLevel, type BotRead } from '../src/game/ai.ts'
import { matchSpawn } from '../src/game/match-plan.ts'
import { MatchSim } from '../src/game/match.ts'
import { hoopMarks } from '../src/game/hoop-marks.ts'
import { TICK_DT } from '../src/net/types.ts'
import { Training } from '../src/game/training.ts'

function check(name: string, ok: boolean) {
  if (!ok) throw Error(name)
  console.log('ok  ' + name)
}
function setup(level: AiLevel) {
  const sim = new MatchSim([0, 1, 2, 3].map(matchSpawn), [true, false, false, false], level)
  sim.phase = 'live'
  for (const [seat, r] of sim.states.entries())
    Object.assign(r, { x: seat * 40, y: 32, z: 0, speed: 0, yaw: 0, pitch: 0 })
  return sim
}
const sim = setup('hard')
const self = sim.states[0]
const enemy = sim.states[2]
const read: BotRead = {
  self,
  seat: 0,
  level: 'hard',
  role: 'field',
  team: 0,
  riders: sim.states,
  carrier: -1,
  quaffle: sim.quaffle,
  shootLeft: 0,
  bludgers: [],
  snitch: null,
}
const south = hoopMarks().find((h) => h.facing === 1 && h.x === 0)!
const north = hoopMarks().find((h) => h.facing === -1 && h.x === 0)!
Object.assign(self, { z: south.z, y: south.y })
Object.assign(sim.quaffle, { x: 6, y: south.y + 3, z: south.z - 40, vz: 40, shotFlight: true })
check('defender sets up without wasting the guard window', inbound(read)?.t === 1 && !botCommand(read).defend)
sim.quaffle.z = south.z - 11
check('hard defender guards just before the crossing', !!botCommand(read).defend)
read.defense = { cool: 0, window: 0, guard: 0, guardCool: 1 }
check('defender respects cooldown', !botCommand(read).defend)
sim.quaffle.vz = -40
check('outbound shot ignored', !inbound(read))
const drill = new Training('Defend')
drill.sim.phase = 'live'
drill.sim.setBot(0, true)
for (let i = 0; i < 45; i++) drill.sim.tick(TICK_DT)
check(
  'bot saves an edge shot through the match simulation',
  drill.sim.stats[0].saves === 1 && drill.sim.scores[1] === 0,
)
Object.assign(self, { z: 0, y: 32, speed: 27 })
Object.assign(enemy, { x: 0, z: -4, speed: 20 })
read.carrier = 2
check('closing speed puts a target inside the steal window', !!botCommand(read).tackle)
read.defense.cool = 1
check('a recovering defender holds the tackle', !botCommand(read).tackle)
read.defense.cool = 0
enemy.speed = 38
check('defender pursues instead of tackling a receding rider', !botCommand(read).tackle)
enemy.speed = 20
sim.carrier = 2
sim.quaffle.carried = true
sim.quaffle.caughtBy = 2
for (let i = 0; i < 15; i++) sim.tick(TICK_DT)
check('bot completes a legal steal', sim.stats[0].steals === 1)
Object.assign(self, { x: 0, y: north.y, z: north.z + 65, speed: 27, yaw: 0 })
Object.assign(enemy, { x: 0, y: north.y, z: north.z + 16 })
read.carrier = 0
check('hard looks past a covered center ring', attackRing(read, [enemy]).x !== 0)
check('easy favors the closest target', attackRing({ ...read, level: 'easy' }, [enemy]).x === 0)
enemy.x = 100
const holds = (['easy', 'normal', 'hard'] as const).map((level) => botCommand({ ...read, level }).shootLeft)
check('open shot timing varies by difficulty', holds[0] > 0.12 && holds[0] < holds[1] && holds[1] < holds[2])
self.z = north.z + 25
check('a close finish uses less windup', botCommand(read).shootLeft < holds[2])
for (const level of ['easy', 'normal', 'hard'] as const) {
  const match = setup(level)
  Object.assign(match.states[0], { x: -7, z: 0, speed: 18, yaw: 0 })
  for (let i = 0; i < 180 && match.carrier < 0; i++) match.tick(TICK_DT)
  check(level + ' breaks a tight orbit to collect a stationary ball', match.carrier === 0)
}

function armed(level: AiLevel) {
  const match = setup(level)
  const r = match.states[0]
  Object.assign(r, { x: 0, y: north.y, z: north.z + 65, speed: 27 })
  Object.assign(match.quaffle, { x: r.x, y: r.y, z: r.z, carried: true, caughtBy: 0 })
  match.carrier = 0
  return match
}
const speeds = (['easy', 'normal', 'hard'] as const).map((level) => {
  const match = armed(level)
  for (let i = 0; i < 30 && !match.quaffle.releases; i++) match.tick(TICK_DT)
  return match.quaffle.releaseSpeed
})
check(
  'the server produces different exit speeds for the three holds',
  speeds[0] > 24 && speeds[0] < speeds[1] && speeds[1] < speeds[2] && Math.abs(speeds[2] - 40) < 0.01,
)
const interrupted = armed('hard')
for (let i = 0; i < 5; i++) interrupted.tick(TICK_DT)
check('bot has begun charging', interrupted.quaffle.charge > 0)
interrupted.quaffle.carried = false
interrupted.carrier = -1
interrupted.quaffle.charge = 0
interrupted.tick(TICK_DT)
Object.assign(interrupted.quaffle, { carried: true, caughtBy: 0 })
interrupted.carrier = 0
for (let i = 0; i < 13; i++) interrupted.tick(TICK_DT)
check('lost possession cancels the original release', interrupted.quaffle.releases === 0)

const late = setup('normal')
const seekerRead: BotRead = {
  ...read, seat: 1, role: 'seeker', level: 'normal', team: 0, carrier: -1, shootLeft: 0,
  self: late.states[1], riders: late.states, bludgers: [],
  quaffle: { x: 0, y: 32, z: -60, vx: 0, vy: 0, vz: 0 },
  snitch: { live: true, x: 80, y: 32, z: -60, vx: 0, vy: 0, vz: 0, speed: 28 },
}
check('seeker avoids a losing final catch and pursues the ball',
  botCommand(seekerRead).cmd.yaw > 0 && botCommand({ ...seekerRead, needGoal: true }).cmd.yaw < 0)
