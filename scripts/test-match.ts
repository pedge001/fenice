import { hoopMarks } from '../src/game/hoop-marks.ts'
import { FLIGHT, stepFlight } from '../src/game/flight.ts'
import { riderPoint } from '../src/game/possession.ts'
import { MATCH, matchSpawn, passingTarget, SEAT_PLAN } from '../src/game/match-plan.ts'
import { MatchSim } from '../src/game/match.ts'
import { BLUDGER } from '../src/game/bludger.ts'
import { QUAFFLE } from '../src/game/quaffle.ts'
import { SNITCH } from '../src/game/snitch.ts'
import { snitchVolume } from '../src/game/snitch.ts'
import { RoomHub } from '../src/net/rooms.ts'
import { TICK_DT } from '../src/net/types.ts'
import { createFeniceServer } from '../server/index.mjs'

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

const idle = {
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
check('a goal is 10', QUAFFLE.goalPoints === 10)
check('a snitch catch is 30', SNITCH.points === 30)
check('the cap is 5 minutes', MATCH.seconds === 300)
check('extra time is 45 seconds', MATCH.extra === 45)
check('iron balls still knock at 16 m/s', BLUDGER.knockback === 16)

check(
  'two teams, one seeker each',
  SEAT_PLAN.length === 10 &&
    SEAT_PLAN.filter((seat) => seat.team === 0).length === 5 &&
    SEAT_PLAN.filter((seat) => seat.team === 1).length === 5 &&
    SEAT_PLAN.filter((seat) => seat.role === 'field').length === 2 &&
    SEAT_PLAN.filter((seat) => seat.team === 0 && seat.role === 'seeker').length === 1 &&
    SEAT_PLAN.filter((seat) => seat.team === 1 && seat.role === 'seeker').length === 1,
)

function fresh(): MatchSim {
  const states = [0, 1, 2, 3].map((seat) => matchSpawn(seat))
  return new MatchSim(states, [false, false, false, false])
}

const labels = fresh()
labels.phase = 'live'
check(
  'the seeker seat starts as the seeker',
  labels.view().roles.join(',') === 'Field,Seeker,Field,Seeker',
  labels.view().roles.join(','),
)
labels.elapsed = 59.97
labels.clock = 400
labels.tick(0.05)
check(
  'there is no role swap at 60 seconds',
  labels.elapsed >= 60 &&
    labels.view().roles.join(',') === 'Field,Seeker,Field,Seeker' &&
    labels.banner === '',
  `elapsed=${labels.elapsed} roles=${labels.view().roles.join(',')} banner=${labels.banner}`,
)

const opened = fresh()
opened.countdown = 0.01
opened.tick(0.02)
check(
  'the snitch is live when the match starts',
  opened.phase === 'live' && opened.snitch.live && opened.elapsed === 0,
  `phase=${opened.phase} live=${opened.snitch.live} elapsed=${opened.elapsed}`,
)

const clock = fresh()
clock.phase = 'live'
for (let i = 0; i < 30; i++) clock.tick(TICK_DT)
check('the clock counts down', clock.clock < 300 && clock.clock > 298, `clock=${clock.clock}`)

for (const facing of [-1, 1]) {
  const sim = fresh()
  sim.phase = 'live'
  const hoop = hoopMarks().find((h) => h.facing === facing && h.x === 0)!
  const receiver = facing === -1 ? 2 : 0
  const cmd = { ...idle, strafe: 0.4, yaw: 0.2, boost: true }
  const expected = sim.states.map((state, i) => {
    Object.assign(state, { x: i * 10, y: 48 + i, z: -30 + i * 18, yaw: i * 0.4, speed: 36, boost: 0.66 })
    sim.hold(i, cmd)
    const pose = { ...state }
    stepFlight(pose, cmd, TICK_DT)
    return pose
  })
  Object.assign(sim.quaffle, { x: hoop.x, y: hoop.y, z: hoop.z - facing * 0.5, vz: facing * 40 })
  sim.tick(TICK_DT)
  const view = sim.view()
  const at = riderPoint(expected[receiver], QUAFFLE.carry)
  check('goal preserves four uninterrupted flight paths ' + facing, JSON.stringify(sim.states) === JSON.stringify(expected))
  check('conceding field seat has the ball in hand ' + facing,
    view.carrier === receiver && sim.quaffle.caughtBy === receiver && view.charge === 0 &&
    Math.hypot(at.x - view.quaffle.x, at.y - view.quaffle.y, at.z - view.quaffle.z) < 1e-6)
  sim.hold(receiver, idle, { pass: true })
  sim.tick(TICK_DT)
  check('play and clock continue on the next tick ' + facing,
    sim.clock < view.clock && sim.quaffle.releases === 1 && sim.quaffle.releaseKind === 'pass' && sim.quaffle.score === 10)
}

const handoff = fresh()
handoff.phase = 'live'
const defended = hoopMarks().find(h => h.x === 0 && h.facing === -1)!
Object.assign(handoff.states[2], { x: 0, y: defended.y, z: defended.z + 6, yaw: 0 })
Object.assign(handoff.quaffle, { x: 0, y: defended.y, z: defended.z + 0.4, vz: -40 })
for (let step = 0; step < 10; step++) handoff.tick(TICK_DT)
check('handoff while crossing the defended hoop cannot score twice', handoff.states[2].z < defended.z &&
  handoff.carrier === 2 && handoff.scores[0] === 10 && handoff.quaffle.score === 10)

const parked = fresh()
parked.phase = 'live'
parked.carrier = 0
Object.assign(parked.quaffle, { carried: true, caughtBy: 0 })
parked.hold(0, { ...idle, thrust: 1, brake: 1, boost: true })
for (let i = 0; i < 30; i++) parked.tick(TICK_DT)
const stopped = { ...parked.states[0] }
parked.hold(0, { ...idle, brake: 1, yaw: 1, pitch: 0.4 })
for (let i = 0; i < 24; i++) parked.tick(TICK_DT)
const pivot = parked.states[0]
check('brake overrides thrust and boost and allows aiming while stationary',
  stopped.speed === 0 && stopped.boost === 1 && pivot.yaw > 1 && pivot.pitch > 0 &&
  pivot.x === stopped.x && pivot.y === stopped.y && pivot.z === stopped.z && parked.carrier === 0)
parked.hold(0, { ...idle, brake: 1, lift: 1, strafe: 1 }, { pass: true })
for (let i = 0; i < 12; i++) parked.tick(TICK_DT)
check('hover allows passing, strafing and climbing', pivot.y > stopped.y + 3 && pivot.slip > 10 &&
  pivot.speed === 0 && parked.quaffle.releaseKind === 'pass' && parked.quaffle.releases === 1)

const goal = fresh()
goal.phase = 'live'
const north = hoopMarks().find((hoop) => hoop.facing === -1 && hoop.x === 0)
if (!north) throw new Error('missing north hoop')
goal.quaffle.x = north.x
goal.quaffle.y = north.y
goal.quaffle.z = north.z + 0.5
goal.quaffle.vx = 0
goal.quaffle.vy = 0
goal.quaffle.vz = -40
goal.quaffle.carried = false
goal.quaffle.lock = 0
goal.tick(TICK_DT)
check('a north hoop is 10 for Ember', goal.scores[0] === 10 && goal.scores[1] === 0, `scores=${goal.scores.join(',')}`)
check('a goal does not end the match', goal.phase === 'live')
check(
  'replay keeps the crossing after the handoff',
  goal.view().crossing?.z === north.z && goal.view().quaffle.z !== north.z,
)

const own = fresh()
own.phase = 'live'
const south = hoopMarks().find((hoop) => hoop.facing === 1 && hoop.x === 0)
if (!south) throw new Error('missing south hoop')
own.quaffle.x = south.x
own.quaffle.y = south.y
own.quaffle.z = south.z - 0.5
own.quaffle.vz = 40
own.quaffle.carried = false
own.quaffle.lock = 0
own.tick(TICK_DT)
check('a south hoop is 10 for Indigo', own.scores[1] === 10 && own.scores[0] === 0, `scores=${own.scores.join(',')}`)

const knock = fresh()
knock.phase = 'live'
const rider = knock.states[0]
rider.x = 0
rider.y = 40
rider.z = 0
rider.yaw = 0
rider.pitch = 0
rider.speed = 0
rider.slip = 0
rider.vy = 0
const iron = knock.bludgers[0]
iron.mode = 'live'
iron.target = -1
iron.striker = -1
iron.immune = 0
iron.live = 0.2
iron.quiet = [0, 0, 0, 0]
iron.x = 0
iron.y = 40
iron.z = 0.4
iron.vx = 0
iron.vy = 0
iron.vz = -38
const before = rider.speed
knock.tick(TICK_DT)
check(
  'an iron ball adds 16 m/s of knockback',
  rider.speed > before + 12,
  `speed ${before} -> ${rider.speed}`,
)

function parkOnMote(sim: MatchSim, seat: number): void {
  const vol = snitchVolume()
  const y = (vol.minY + vol.maxY) * 0.5
  const state = sim.states[seat]
  state.x = 10
  state.y = y
  state.z = 10
  state.yaw = 0
  state.pitch = 0
  state.roll = 0
  state.speed = 28
  state.slip = 0
  state.vy = 0
  sim.snitch.live = true
  sim.snitch.over = false
  sim.snitch.caught = false
  sim.snitch.x = 10
  sim.snitch.y = y
  sim.snitch.z = 10
  sim.snitch.yaw = 0
  sim.snitch.speed = 28
  sim.snitch.wait = 5
  sim.snitch.vx = 0
  sim.snitch.vy = 0
  sim.snitch.vz = -28
  for (let i = 0; i < 4; i++) sim['contact'][i] = 0
}

function catchAttempt(seat: number, elapsed: number, indigoPoints = 0): MatchSim {
  const sim = fresh()
  sim.phase = 'live'
  sim.elapsed = elapsed
  sim.clock = MATCH.seconds - elapsed
  sim.scores[1] = indigoPoints
  parkOnMote(sim, seat)
  for (let i = 0; i < 4; i++) {
    if (i !== seat) sim.states[i].y = 4
  }
  for (let i = 0; i < 6; i++) sim.tick(TICK_DT)
  return sim
}

const opening = catchAttempt(1, 4)
check(
  'early catch earns 20, keeps play live and rests the ember',
  opening.phase === 'live' && opening.scores[0] === 20 && opening.view().catchPoints === 20 && !opening.view().snitch.live && opening.stats[1].catches === 1,
)
for (let i = 0; i < 1810; i++) opening.tick(TICK_DT)
check('ember returns after one minute', opening.view().snitch.live)
const seeker = catchAttempt(1, 250)
check(
  'a catch ends play in the final minute',
  seeker.phase === 'over' && seeker.reason === 'snitch' && seeker.scores[0] === 30,
  `phase=${seeker.phase} scores=${seeker.scores.join(',')} reason=${seeker.reason}`,
)

const later = catchAttempt(1, 180)
check(
  'a seeker can still catch after 60 seconds',
  later.phase === 'live' && later.scores[0] === 20,
  `phase=${later.phase} scores=${later.scores.join(',')} reason=${later.reason}`,
)

const indigo = catchAttempt(3, 90)
check(
  'the other seeker can catch for the whole match',
  indigo.phase === 'live' && indigo.scores[1] === 20,
  `phase=${indigo.phase} scores=${indigo.scores.join(',')} reason=${indigo.reason}`,
)

check(
  'postmatch contains catches for all four seats',
  seeker.view().stats?.length === 4 && seeker.view().stats?.[1].catches === 1,
)
const behind = catchAttempt(1, 260, 40)
check('a late catch still awards the higher score the win', behind.winner === 1 && behind.scores[0] === 30)
const levelCatch = catchAttempt(1, 260, 30)
check('a late equalizer opens overtime', levelCatch.phase === 'extra' && levelCatch.snitch.live)
const banked = seeker.scores[0]
seeker.quaffle.x = north.x
seeker.quaffle.y = north.y
seeker.quaffle.z = north.z + 0.5
seeker.quaffle.vz = -40
seeker.quaffle.carried = false
seeker.quaffle.lock = 0
seeker.tick(TICK_DT)
check('nothing scores after the catch', seeker.scores[0] === banked && seeker.scores[1] === 0, `scores=${seeker.scores.join(',')}`)

const field = catchAttempt(0, 4)
check('the field seat cannot catch the snitch', field.phase === 'live' && field.snitch.caught === false && field.scores[0] === 0 && field.scores[1] === 0, `phase=${field.phase} scores=${field.scores.join(',')} caught=${field.snitch.caught}`)

const fieldLater = catchAttempt(2, 240)
check('a field seat still cannot catch after 60 seconds', fieldLater.phase === 'live' && fieldLater.snitch.caught === false && fieldLater.scores[0] === 0 && fieldLater.scores[1] === 0, `phase=${fieldLater.phase} caught=${fieldLater.snitch.caught}`)

function bothSwing(elapsed: number): boolean {
  const sim = fresh()
  sim.phase = 'live'
  sim.elapsed = elapsed
  sim.clock = 400
  for (let seat = 0; seat < 4; seat++) sim.hold(seat, idle, { bat: true })
  sim.tick(TICK_DT)
  return sim.view().swing.every((time) => time >= 0)
}
check('field and seeker can both swing for the whole match', bothSwing(12) && bothSwing(90))

const timeUp = fresh()
timeUp.phase = 'live'
timeUp.clock = TICK_DT
timeUp.scores = [20, 10]
timeUp.tick(TICK_DT)
check('time awards the higher score', timeUp.phase === 'over' && timeUp.winner === 0 && timeUp.reason === 'clock', `phase=${timeUp.phase} winner=${timeUp.winner} reason=${timeUp.reason}`)

const tied = fresh()
tied.phase = 'live'
tied.clock = TICK_DT
tied.scores = [10, 10]
tied.tick(TICK_DT)
check('a tie plays 45 seconds', tied.phase === 'extra' && tied.clock > 44 && tied.clock <= 45, `phase=${tied.phase} clock=${tied.clock}`)

const drawn = fresh()
drawn.phase = 'extra'
drawn.clock = TICK_DT
drawn.scores = [10, 10]
drawn.tick(TICK_DT)
check('a second tie is a draw', drawn.phase === 'over' && drawn.winner === -1 && drawn.reason === 'draw', `winner=${drawn.winner} reason=${drawn.reason}`)

const sudden = fresh()
sudden.phase = 'extra'
sudden.clock = 20
sudden.quaffle.x = north.x
sudden.quaffle.y = north.y
sudden.quaffle.z = north.z + 0.5
sudden.quaffle.vz = -40
sudden.quaffle.carried = false
sudden.quaffle.lock = 0
sudden.tick(TICK_DT)
check('the next goal in extra time ends it', sudden.phase === 'over' && sudden.reason === 'extra' && sudden.winner === 0 && sudden.scores[0] === 10, `phase=${sudden.phase} reason=${sudden.reason} scores=${sudden.scores.join(',')}`)

for (const team of [0, 1]) {
  const roles = SEAT_PLAN.filter(p => p.team === team).map(p => p.role).sort()
  check('each team has five distinct jobs', roles.join() === 'defender,field,goalie,seeker,wing')
}
const full = new MatchSim(SEAT_PLAN.map(p => matchSpawn(p.seat)), SEAT_PLAN.map(p => p.seat !== 0))
full.phase = 'live'
full.carrier = 0
Object.assign(full.quaffle, { carried: true, caughtBy: 0 })
const wing = full.states[4]
const source = full.states[0]
const aimWing = { x: wing.x - source.x, y: wing.y - source.y, z: wing.z - source.z }
check('aim picks the wing across seat pairs', passingTarget(0, full.states, aimWing) === 4)
full.hold(0, idle, { pass: true, aim: aimWing })
full.tick(TICK_DT)
check('the pass travels to the wing', !full.quaffle.carried && full.quaffle.passFlight)
for (let i = 0; i < 110 && !full.quaffle.carried; i++) full.tick(TICK_DT)
check('the AI wing meets the player pass', full.quaffle.carried && full.carrier === 4, String(full.carrier))
check('goalies keep opposite ends', full.states[8].z > 200 && full.states[9].z < -200)
check('defenders stay between midfield and their goalie', full.states[6].z > 0 && full.states[6].z < full.states[8].z &&
  full.states[7].z < 0 && full.states[7].z > full.states[9].z)
const lobby = new RoomHub()
const captain = lobby.create()
if (!captain.ok) throw Error('room')
for (let i = 1; i < 4; i++) check('human can join before kickoff', lobby.join(captain.room.code).ok)
check('fifth human refused', !lobby.join(captain.room.code).ok)
check('AI-only goalie cannot be selected', !lobby.pick(captain.room.playerId, 0, 'goalie').ok)
const filled = lobby.start(captain.room.playerId)
check('four humans play with six AI', filled.ok && filled.seats.length === 10 && filled.seats.filter(s => s.bot).length === 6)
lobby.leave(captain.room.playerId)
const continued = lobby.tick()[0]
check('a departed rider gets AI cover without shrinking the squad', continued.riders.length === 10 &&
  continued.match?.bots?.filter(Boolean).length === 7)

const hub = new RoomHub()
const host = hub.create()
if (!host.ok) throw new Error('create failed')
const started = hub.start(host.room.playerId)
check('start fills the room', started.ok && started.ok && started.seats.length === 10)
const mine = started.ok ? started.seats.find((seat) => seat.id === host.room.playerId) : undefined
const mates = started.ok ? started.seats.filter((seat) => seat.bot && mine && seat.team === mine.team) : []
const foes = started.ok ? started.seats.filter((seat) => seat.bot && mine && seat.team !== mine.team) : []
check('one player gets four AI teammates', mates.length === 4 && mates[0].role === 'seeker', `mates=${mates.length} role=${mates[0]?.role}`)
check('the other side is filled too', foes.length === 5, `foes=${foes.length}`)

check('an active match cannot be reset by a rematch request', !hub.rematch(host.room.playerId).ok)
const again = hub.start(host.room.playerId)
check('a match cannot be started twice', !again.ok && again.reason === 'closed')

hub.pushInput(host.room.playerId, { t: 'input', seq: 1, ...idle, thrust: 1, x: 9999, y: 1, z: 2, score: 500 } as never)
for (let i = 0; i < 120; i++) hub.tick()
const pose = hub.pose(host.room.playerId)
const board = hub.matchOf(host.room.playerId)
check('a client cannot set the score', board !== null && board.scores[0] === 0 && board.scores[1] === 0, `scores=${board?.scores.join(',')}`)
check('a client cannot set its position', pose !== null && pose.x !== 9999, `x=${pose?.x}`)
check('cruise is still 33.75 after the match steps', FLIGHT.cruise === 33.75)

hub.pushInput(host.room.playerId, { t: 'input', seq: 2, ...idle, lookYaw: 0.18, lookPitch: 0.07, lift: 1 })
hub.tick()
const turnedOnce = hub.pose(host.room.playerId)!
hub.tick()
const held = hub.pose(host.room.playerId)!
check('late packet holds lift without repeating a pointer turn',
  held.yaw === turnedOnce.yaw && held.pitch === turnedOnce.pitch && held.vy > turnedOnce.vy)

let moved = hub.tick()
for (let i = 0; i < 90; i++) moved = hub.tick()
const room = moved.find((item) => item.code === host.room.code)
const bot = room?.riders.find((rider) => rider.id === 'ai1')
const spawnZ = matchSpawn(1).z
check('the AI teammate flies', bot !== undefined && Math.abs(bot.z - spawnZ) > 4, `z=${bot?.z} spawn=${spawnZ}`)

const picked = new RoomHub()
const opener = picked.create()
if (!opener.ok) throw new Error('pick create failed')
const movedSeat = picked.pick(opener.room.playerId, 1, 'field')
check('a flyer can take Indigo field', movedSeat.ok && movedSeat.seats.some((seat) => seat.id === opener.room.playerId && seat.seat === 2 && seat.team === 1 && seat.role === 'field'))
const blocked = picked.pick(opener.room.playerId, 1, 'field')
check('the seat they already hold is not taken', blocked.ok === true)
const seekerSeat = picked.pick(opener.room.playerId, 0, 'seeker')
check(
  'a flyer can take the seeker seat',
  seekerSeat.ok && seekerSeat.seats.some((seat) => seat.id === opener.room.playerId && seat.seat === 1 && seat.role === 'seeker'),
)

function shotSpeedOf(sim: MatchSim): number {
  const q = sim.quaffle
  return Math.hypot(q.vx, q.vy, q.vz)
}

function armed(): MatchSim {
  const sim = fresh()
  sim.phase = 'live'
  sim.quaffle.carried = true
  sim.carrier = 0
  return sim
}

const shotAim = { x: 0, y: 0, z: -1 }
function windUp(sim: MatchSim, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    sim.hold(0, idle, { shoot: true, hold: 0.45, aim: shotAim })
    sim.tick(TICK_DT)
  }
}
const forged = armed()
forged.hold(0, idle, { shoot: false, hold: 0.45, aim: shotAim })
forged.tick(TICK_DT)
check('release alone cannot create charge', forged.quaffle.carried)
const sweetServer = armed()
windUp(sweetServer, 14)
sweetServer.hold(0, idle, { shoot: false, hold: QUAFFLE.shotFullHold, aim: shotAim })
sweetServer.tick(TICK_DT)
const sweetServerSpeed = shotSpeedOf(sweetServer)
check(
  'the server turns a sweet-spot hold and aim into the full shot',
  !sweetServer.quaffle.carried &&
    Math.abs(sweetServerSpeed - 40) < 0.5 &&
    sweetServer.quaffle.vz < 0 &&
    sweetServer.quaffle.vy > 1,
  `speed=${sweetServerSpeed.toFixed(2)} vy=${sweetServer.quaffle.vy.toFixed(2)} vz=${sweetServer.quaffle.vz.toFixed(2)}`,
)
const shortServer = armed()
windUp(shortServer, 6)
shortServer.hold(0, idle, { shoot: false, hold: 0.2, aim: shotAim })
shortServer.tick(TICK_DT)
check(
  'the server makes a short hold slower and lower than the sweet spot',
  shotSpeedOf(shortServer) < sweetServerSpeed - 4 && shortServer.quaffle.vy < sweetServer.quaffle.vy,
  `short=${shotSpeedOf(shortServer).toFixed(2)} vy=${shortServer.quaffle.vy.toFixed(2)}`,
)
const tapServer = armed()
tapServer.hold(0, idle, { shoot: false, hold: 0.05, aim: shotAim })
tapServer.tick(TICK_DT)
check('the server ignores a hold under the floor', tapServer.quaffle.carried)
const heldServer = armed()
windUp(heldServer, 8)
heldServer.hold(0, idle, { shoot: true, hold: 0.3, aim: shotAim })
heldServer.tick(TICK_DT)
check(
  'holding keeps the ball and fills the charge meter',
  heldServer.quaffle.carried && heldServer.view().charge > 0.35 && heldServer.view().charge < 0.55,
  `charge=${heldServer.view().charge}`,
)
heldServer.hold(0, idle, { repeat: true })
heldServer.tick(TICK_DT)
check('a missed packet does not release the shot', heldServer.quaffle.carried)

function waitOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', () => reject(new Error('socket failed')))
  })
}

function nextMatch(ws: WebSocket, pred: (msg: { t?: string }) => boolean, ms = 1500): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMessage)
      reject(new Error('timed out waiting for a match message'))
    }, ms)
    function onMessage(ev: MessageEvent): void {
      const msg = JSON.parse(String(ev.data)) as { t?: string }
      if (!pred(msg)) return
      clearTimeout(timer)
      ws.removeEventListener('message', onMessage)
      resolve(msg as Record<string, unknown>)
    }
    ws.addEventListener('message', onMessage)
  })
}

const server = createFeniceServer()
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
const address = server.address()
const port = typeof address === 'object' && address ? address.port : 0
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
await waitOpen(ws)
const welcomePromise = nextMatch(ws, (msg) => msg.t === 'welcome')
ws.send(JSON.stringify({ t: 'create' }))
const welcome = await welcomePromise
const statePromise = nextMatch(
  ws,
  (msg) => msg.t === 'state' && (msg as { match?: { phase?: string } | null }).match?.phase === 'countdown',
)
ws.send(JSON.stringify({ t: 'start' }))
const state = await statePromise
const match = state.match as { phase: string; clock: number; scores: number[]; roles: string[] }
const riders = state.riders as unknown[]
check('the socket match is on the same server', match.phase === 'countdown' && match.clock === 300 && match.scores[0] === 0 && match.scores[1] === 0, `phase=${match?.phase}`)
check('the socket state has ten flyers', riders.length === 10)
check('roles travel with the state', match.roles[0] === 'Field' && match.roles[1] === 'Seeker', match.roles.join(','))

ws.close()
server.closeAllConnections()
await new Promise<void>((resolve) => server.close(() => resolve()))

if (failed > 0) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('match ok')
