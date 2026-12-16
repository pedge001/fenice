import { hoopMarks } from '../src/game/hoop-marks.ts'
import { FLIGHT } from '../src/game/flight.ts'
import { BLUDGER } from '../src/game/bludger.ts'
import { DEFENSE } from '../src/game/defense.ts'
import { MATCH, matchSpawn } from '../src/game/match-plan.ts'
import { MatchSim } from '../src/game/match.ts'
import { QUAFFLE } from '../src/game/quaffle.ts'
import { SNITCH } from '../src/game/snitch.ts'
import { getWorldScale } from '../src/game/scale.ts'
import type { FlightCmd } from '../src/game/flight.ts'

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

const idle: FlightCmd = {
  lookYaw: 0,
  lookPitch: 0,
  yaw: 0,
  pitch: 0,
  thrust: 0,
  brake: 0,
  strafe: 0,
  lift: 0,
  boost: false,
}

check('cruise is 33.75 m/s', FLIGHT.cruise === 33.75, `cruise=${FLIGHT.cruise}`)
check('boost speed is 82.5 m/s', FLIGHT.boostMax === 82.5, `boost=${FLIGHT.boostMax}`)
check('world scale is 6.65', getWorldScale() === 6.65, `scale=${getWorldScale()}`)
check('a goal is 10', QUAFFLE.goalPoints === 10)
check('a snitch catch is 30', SNITCH.points === 30)
check('the cap is 5 minutes', MATCH.seconds === 300)
check('extra time is 45 seconds', MATCH.extra === 45)
check('the flyer hit body is still 0.6 m', BLUDGER.body === 0.6)
check('steal reach is a couple of meters', DEFENSE.stealReach === 2.2)
check('the steal window is under half a second', DEFENSE.stealWindow === 0.36 && DEFENSE.stealWindow < 0.5)
check('the steal cooldown is a couple of seconds', DEFENSE.stealCooldown === 2.2)
check('the block body is near the flyer hit', DEFENSE.body === 0.65)
check('defend shrinks the ring without closing it', DEFENSE.defendShrink === 0.68 && DEFENSE.defendShrink > 0.4 && DEFENSE.defendShrink < 0.9)

function fresh(): MatchSim {
  const states = [0, 1, 2, 3].map((seat) => matchSpawn(seat))
  const sim = new MatchSim(states, [false, false, false, false])
  sim.phase = 'live'
  for (const ball of sim.bludgers) {
    ball.x = 400
    ball.y = 80
    ball.z = 400
    ball.vx = 0
    ball.vy = 0
    ball.vz = 0
  }
  return sim
}

function place(sim: MatchSim, seat: number, x: number, y: number, z: number, yaw: number, speed = 20): void {
  const state = sim.states[seat]
  state.x = x
  state.y = y
  state.z = z
  state.yaw = yaw
  state.pitch = 0
  state.roll = 0
  state.speed = speed
  state.slip = 0
  state.vy = 0
  state.stall = 0
  sim.hold(seat, idle)
}

function carry(sim: MatchSim, seat: number): void {
  sim.carrier = seat
  sim.quaffle.carried = true
  sim.quaffle.caughtBy = seat
  sim.quaffle.passFlight = false
  sim.quaffle.releases = 0
  sim.quaffle.lock = 0
  sim.quaffle.charge = 0
  sim.quaffle.vx = 0
  sim.quaffle.vy = 0
  sim.quaffle.vz = 0
  sim.shotFrom = -1
}

const connected = fresh()
place(connected, 0, 0, 20, 0, 0, 20)
place(connected, 2, 0, 20, 2.15, 0, 20)
place(connected, 1, 40, 20, 40, 0, 0)
place(connected, 3, -40, 20, 40, 0, 0)
carry(connected, 0)
connected.hold(2, idle, { tackle: true })
connected.tick(0.05)
check(
  'a steal in reach knocks the quaffle loose toward the tackler',
  connected.carrier === -1 &&
    connected.quaffle.carried === false &&
    connected.quaffle.vz > 4 &&
    connected.scores[0] === 0,
  `carrier=${connected.carrier} carried=${connected.quaffle.carried} vz=${connected.quaffle.vz.toFixed(2)}`,
)

check('clean tackle recovers earlier than a miss', connected.view().tackleCool?.[2] === DEFENSE.stealRecovery &&
  DEFENSE.stealRecovery < DEFENSE.stealCooldown)
const missed = fresh()
place(missed, 0, 0, 20, 0, 0, 20)
place(missed, 2, 0, 20, 1.8, Math.PI, 20)
place(missed, 1, 50, 20, 50, 0, 0)
place(missed, 3, -50, 20, 50, 0, 0)
carry(missed, 0)
missed.hold(2, idle, { tackle: true })
for (let i = 0; i < 20 && (missed.view().tackleCool?.[2] ?? 0) <= 0; i++) {
  missed.tick(0.05)
  missed.hold(2, idle)
}
const cool = missed.view().tackleCool?.[2] ?? 0
check(
  'a steal that does not face the carrier goes on cooldown',
  missed.quaffle.carried === true &&
    missed.carrier === 0 &&
    (missed.view().tackle?.[2] ?? 1) === 0 &&
    cool > 1,
  `carried=${missed.quaffle.carried} window=${missed.view().tackle?.[2]} cool=${cool}`,
)
place(missed, 0, 0, 20, 0, 0, 0)
place(missed, 2, 0, 20, 1.8, 0, 0)
carry(missed, 0)
missed.hold(2, idle, { tackle: true })
missed.tick(0.05)
check(
  'a second tackle during the cooldown does not knock the quaffle loose',
  missed.quaffle.carried === true && missed.carrier === 0 && (missed.view().tackleCool?.[2] ?? 0) > 0,
  `carried=${missed.quaffle.carried} carrier=${missed.carrier} cool=${missed.view().tackleCool?.[2]}`,
)

function northHoop() {
  const hoop = hoopMarks().find((mark) => mark.facing === -1 && mark.x === 0)
  if (!hoop) throw new Error('missing north hoop')
  return hoop
}

function armShot(sim: MatchSim, hoop: { x: number; y: number; z: number }, fromSeat: number): void {
  sim.quaffle.carried = false
  sim.quaffle.passFlight = false
  sim.quaffle.releaseKind = 'shot'
  sim.quaffle.releases = 1
  sim.quaffle.lock = 0
  sim.quaffle.charge = 0
  sim.quaffle.lob = -1
  sim.quaffle.score = 0
  sim.quaffle.x = hoop.x
  sim.quaffle.y = hoop.y
  sim.quaffle.z = hoop.z + 8
  sim.quaffle.vx = 0
  sim.quaffle.vy = 0
  sim.quaffle.vz = -200
  sim.carrier = -1
  sim.shotFrom = fromSeat
  sim.shotOrigin = { x: hoop.x, y: hoop.y, z: hoop.z + 40 }
  sim.scores[0] = 0
  sim.scores[1] = 0
}

const hoop = northHoop()
const blocked = fresh()
armShot(blocked, hoop, 0)
place(blocked, 0, 30, 20, 0, 0, 0)
place(blocked, 2, hoop.x, hoop.y, hoop.z + 5, 0, FLIGHT.cruise)
place(blocked, 1, -30, 20, 0, 0, 0)
place(blocked, 3, 0, 20, 0, 0, 0)
blocked.tick(0.05)
check(
  'a body in the lane keeps the shot out of the hoop',
  blocked.scores[0] === 0 && blocked.scores[1] === 0 && blocked.quaffle.z > hoop.z,
  `scores=${blocked.scores.join(',')} z=${blocked.quaffle.z.toFixed(2)} hoop=${hoop.z.toFixed(2)}`,
)

const ownBody = fresh()
armShot(ownBody, hoop, 0)
place(ownBody, 0, hoop.x, hoop.y, hoop.z + 5, 0, FLIGHT.cruise)
place(ownBody, 1, 40, 20, 0, 0, 0)
place(ownBody, 2, -40, 20, 0, 0, 0)
place(ownBody, 3, 0, 12, 0, 0, 0)
ownBody.tick(0.05)
check(
  'the striker is not blocked by their own body',
  ownBody.scores[0] === 10 && ownBody.scores[1] === 0,
  `scores=${ownBody.scores.join(',')}`,
)

const open = fresh()
armShot(open, hoop, 0)
place(open, 0, 30, 20, 0, 0, 0)
place(open, 2, 80, hoop.y, hoop.z + 5, 0, 0)
place(open, 1, -30, 20, 0, 0, 0)
place(open, 3, 0, 20, 0, 0, 0)
open.tick(0.05)
check('the same lane scores when nobody is in it', open.scores[0] === 10, `scores=${open.scores.join(',')}`)

function southHoop() {
  const mark = hoopMarks().find((item) => item.facing === 1 && item.x === 0)
  if (!mark) throw new Error('missing south hoop')
  return mark
}

const south = southHoop()
const fullOpen = south.r - QUAFFLE.radius
const shrunkOpen = south.r * DEFENSE.defendShrink - QUAFFLE.radius
const edge = (fullOpen + shrunkOpen) / 2
check('the edge shot fits the open ring and misses the shrunk one', edge < fullOpen && edge > shrunkOpen, `edge=${edge} full=${fullOpen} shrunk=${shrunkOpen}`)

function edgeShot(sim: MatchSim, defend: boolean): void {
  sim.quaffle.carried = false
  sim.quaffle.passFlight = false
  sim.quaffle.releases = 0
  sim.quaffle.lock = 0.2
  sim.quaffle.score = 0
  sim.quaffle.x = south.x + edge
  sim.quaffle.y = south.y
  sim.quaffle.z = south.z - 0.4
  sim.quaffle.vx = 0
  sim.quaffle.vy = 0
  sim.quaffle.vz = 80
  sim.carrier = -1
  sim.shotFrom = -1
  sim.scores[0] = 0
  sim.scores[1] = 0
  place(sim, 0, south.x, south.y, south.z - 12, 0, FLIGHT.cruise)
  place(sim, 1, 0, 20, 0, 0, 0)
  place(sim, 2, -40, 20, 0, 0, 0)
  place(sim, 3, 40, 20, 0, 0, 0)
  sim.hold(0, idle, { defend })
  sim.tick(0.05)
}

const saved = fresh()
edgeShot(saved, true)
check(
  'defend turns an edge goal into a miss',
  saved.scores[0] === 0 && saved.scores[1] === 0 && (saved.view().defend?.[0] ?? 0) > 0,
  `scores=${saved.scores.join(',')} defend=${saved.view().defend?.[0]}`,
)

const scored = fresh()
edgeShot(scored, false)
check('the same edge shot scores without defend', scored.scores[1] === 10 && scored.scores[0] === 0, `scores=${scored.scores.join(',')}`)

if (failed > 0) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('defense ok')
