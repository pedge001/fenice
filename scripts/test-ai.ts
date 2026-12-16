import { AI_LEVEL } from '../src/game/ai.ts'
import { botCommand, type BotRead } from '../src/game/ai.ts'
import { FLIGHT, flightForward, type FlightState } from '../src/game/flight.ts'
import { hoopMarks } from '../src/game/hoop-marks.ts'
import { MATCH, matchSpawn, planBySeat, SEAT_PLAN } from '../src/game/match-plan.ts'
import { MatchSim } from '../src/game/match.ts'
import { QUAFFLE } from '../src/game/quaffle.ts'
import { RoomHub } from '../src/net/rooms.ts'
import { TICK_DT, type AiLevel } from '../src/net/types.ts'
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

const brake = {
  lookYaw: 0,
  lookPitch: 0,
  yaw: 0,
  pitch: 0,
  thrust: 0,
  brake: 1,
  strafe: 0,
  lift: 0,
  boost: false,
}

function live(level: AiLevel, bots: boolean[]): MatchSim {
  const states = [0, 1, 2, 3].map((seat) => matchSpawn(seat))
  const match = new MatchSim(states, bots, level)
  match.phase = 'live'
  match.countdown = 0
  return match
}

function carry(match: MatchSim, seat: number): void {
  match.carrier = seat
  match.quaffle.carried = true
  match.quaffle.caughtBy = seat
  match.quaffle.charge = 0
  match.quaffle.lock = 0
  match.quaffle.releases = 0
}

function northHoop(): { x: number; y: number; z: number } {
  const hoop = hoopMarks().find((item) => item.facing === -1 && item.x === 0)
  if (!hoop) throw new Error('missing north hoop')
  return hoop
}

function park(match: MatchSim, seat: number, point: { x: number; y: number; z: number }): void {
  const state = match.states[seat]
  state.x = point.x
  state.y = point.y
  state.z = point.z
  state.yaw = 0
  state.pitch = 0
  state.roll = 0
  state.speed = 0
  state.slip = 0
  state.vy = 0
  state.boost = 1
  match.hold(seat, brake)
}

/** Field bot, open hoop, nose offset by `yaw`. Returns whether Ember scored. */
function shotFrom(level: AiLevel, yaw: number): { goal: boolean; shot: boolean; detail: string } {
  const match = live(level, [true, false, false, false])
  const hoop = northHoop()
  const rider = match.states[0]
  rider.x = hoop.x
  rider.y = hoop.y
  rider.z = hoop.z + 93.1 // Same angular size as the old 70 m fixture at 5×.
  rider.yaw = yaw
  rider.pitch = 0
  rider.roll = 0
  rider.speed = FLIGHT.cruise
  rider.slip = 0
  rider.vy = 0
  rider.boost = 1
  carry(match, 0)
  park(match, 1, { x: 180, y: 20, z: 180 })
  park(match, 2, { x: -180, y: 20, z: 180 })
  park(match, 3, { x: 0, y: 20, z: 220 })
  let shot = false
  for (let i = 0; i < 240; i++) {
    match.tick(TICK_DT)
    if (match.quaffle.releases > 0 && match.quaffle.releaseKind === 'shot') shot = true
    if (match.scores[0] > 0) return { goal: true, shot: true, detail: `tick=${i}` }
  }
  const state = match.states[0]
  return {
    goal: false,
    shot,
    detail: `shot=${shot} score=${match.scores[0]} releases=${match.quaffle.releases} kind=${match.quaffle.releaseKind} yaw=${state.yaw.toFixed(3)} z=${state.z.toFixed(1)}`,
  }
}

check('easy reacts slower than normal, and normal slower than hard', AI_LEVEL.easy.react > AI_LEVEL.normal.react && AI_LEVEL.normal.react > AI_LEVEL.hard.react)
check('easy allows a wider miss than hard', AI_LEVEL.easy.shootSlop > AI_LEVEL.normal.shootSlop && AI_LEVEL.normal.shootSlop > AI_LEVEL.hard.shootSlop)
check('hard passes on a smaller advantage', AI_LEVEL.hard.passMargin < AI_LEVEL.normal.passMargin && AI_LEVEL.normal.passMargin < AI_LEVEL.easy.passMargin)
check('the default practice level is normal', AI_LEVEL.normal.react === 0.2)

const aligned = shotFrom('normal', 0)
check('a field AI shoots an open hoop', aligned.goal, aligned.detail)

const passing = live('normal', [true, false, false, false])
const hoop = northHoop()
const carrier = passing.states[0]
carrier.x = 0
carrier.y = 36
carrier.z = 90
carrier.yaw = 0
carrier.pitch = 0
carrier.speed = FLIGHT.cruise
carrier.slip = 0
carrier.vy = 0
carrier.boost = 1
carry(passing, 0)
park(passing, 1, { x: hoop.x, y: hoop.y, z: hoop.z + 48 })
park(passing, 2, { x: 200, y: 20, z: 200 })
park(passing, 3, { x: -200, y: 20, z: 200 })
let passed = false
for (let i = 0; i < 90 && !passed; i++) {
  passing.tick(TICK_DT)
  passed = passing.quaffle.releases > 0 && passing.quaffle.releaseKind === 'pass'
}
check('a field AI passes when a teammate has the better shot', passed, `releases=${passing.quaffle.releases} kind=${passing.quaffle.releaseKind}`)

const chasing = live('normal', [false, true, false, false])
const seeker = chasing.states[1]
chasing.snitch.live = true
chasing.snitch.over = false
chasing.snitch.caught = false
chasing.snitch.x = seeker.x
chasing.snitch.y = seeker.y
chasing.snitch.z = seeker.z - 55
chasing.snitch.speed = 28
chasing.snitch.vx = 0
chasing.snitch.vy = 0
chasing.snitch.vz = -28
chasing.snitch.wait = 4
const beforeGap = Math.hypot(chasing.snitch.x - seeker.x, chasing.snitch.y - seeker.y, chasing.snitch.z - seeker.z)
for (let i = 0; i < 30; i++) chasing.tick(TICK_DT)
const afterGap = Math.hypot(chasing.snitch.x - seeker.x, chasing.snitch.y - seeker.y, chasing.snitch.z - seeker.z)
const nose = flightForward(seeker)
const toward = nose.x * (chasing.snitch.x - seeker.x) + nose.z * (chasing.snitch.z - seeker.z) > 0
check('a seeker AI chases the snitch', beforeGap - afterGap > 8 && toward, `gap ${beforeGap.toFixed(1)} -> ${afterGap.toFixed(1)} toward=${toward}`)

const angles = [0.16, 0.22, 0.28, 0.34]
let easyMiss = 0
let hardMiss = 0
const notes: string[] = []
for (const yaw of angles) {
  const easy = shotFrom('easy', yaw)
  const hard = shotFrom('hard', yaw)
  if (!easy.goal) easyMiss += 1
  if (!hard.goal) hardMiss += 1
  notes.push(`${yaw}: easy ${easy.goal ? 'goal' : 'miss'} (${easy.detail}) hard ${hard.goal ? 'goal' : 'miss'} (${hard.detail})`)
}
check('easy misses more shots than hard', easyMiss > hardMiss, `easy ${easyMiss} hard ${hardMiss} ${notes.join(' | ')}`)

function states(): FlightState[] {
  return [0, 1, 2, 3].map((seat) => matchSpawn(seat))
}

function brain(level: AiLevel, seat: number, riders: FlightState[], carrier: number): BotRead {
  const plan = planBySeat(seat)
  return {
    seat,
    team: plan.team,
    role: plan.role,
    level,
    self: riders[seat],
    riders,
    carrier,
    quaffle: { x: 0, y: 30, z: 0, vx: 0, vy: 0, vz: 0 },
    bludgers: [
      { x: 500, y: 10, z: 500, vx: 0, vy: 0, vz: 0 },
      { x: -500, y: 10, z: 500, vx: 0, vy: 0, vz: 0 },
    ],
    snitch: { x: riders[seat].x, y: riders[seat].y, z: riders[seat].z - 100, live: true, speed: 28, vx: 0, vy: 0, vz: -28 },
    shootLeft: 0,
  }
}

const far = states()
const open = brain('normal', 0, far, 0)
const mark = northHoop()
far[0].x = 0
far[0].y = 36
far[0].z = 90
far[0].yaw = 0
far[0].pitch = 0
far[1].x = mark.x
far[1].y = mark.y
far[1].z = mark.z + 48
far[2].x = 220
far[2].z = 220
far[3].x = -220
far[3].z = 220
const passAct = botCommand(open)
check('the pass decision is a pass, not a shot', passAct.pass && !passAct.shoot)

const aimed = states()
const shotRead = brain('normal', 0, aimed, 0)
aimed[0].x = mark.x
aimed[0].y = mark.y
aimed[0].z = mark.z + 60
aimed[0].yaw = 0
aimed[0].pitch = 0
aimed[1].z = 200
aimed[2].z = 200
aimed[3].z = 200
const shotAct = botCommand(shotRead)
check('an aligned field AI starts a shot', shotAct.shoot && shotAct.shootLeft > QUAFFLE.shotMinHold && !shotAct.pass)

const low = states()
const poor = brain('hard', 1, low, -1)
poor.role = 'seeker'
poor.self = low[1]
low[1].boost = 0.2
low[1].yaw = 0
low[1].pitch = 0
const rich = brain('easy', 1, states(), -1)
rich.self.boost = 0.2
rich.self.yaw = 0
rich.self.pitch = 0
const spentHard = botCommand(poor)
const spentEasy = botCommand(rich)
check('hard keeps a low boost meter and easy spends it', spentEasy.cmd.boost && !spentHard.cmd.boost, `easy=${spentEasy.cmd.boost} hard=${spentHard.cmd.boost}`)
rich.self.boost = FLIGHT.boostFloor
check('easy releases the button when boost stops working', !botCommand(rich).cmd.boost)

const guard = states()
const wall = brain('normal', 0, guard, 2)
const south = hoopMarks().find((item) => item.facing === 1 && item.x === 0)
if (!south) throw new Error('missing south hoop')
guard[2].x = south.x
guard[2].y = south.y
guard[2].z = south.z - 90
guard[2].yaw = Math.PI
guard[0].x = south.x
guard[0].y = south.y
guard[0].z = south.z - 140
guard[0].yaw = 0
guard[0].pitch = 0
const wallAct = botCommand(wall)
check('a field AI on defense turns toward the lane in front of the carrier', wallAct.cmd.yaw > 0.5 && !wallAct.pass && !wallAct.shoot, `yaw=${wallAct.cmd.yaw}`)

const hub = new RoomHub()
const host = hub.create()
if (!host.ok) throw new Error('create failed')
check('a new room defaults to normal', hub.aiLevel(host.room.code) === 'normal')
const raised = hub.setLevel(host.room.playerId, 'hard')
check('the room accepts a level before the match', raised.ok && hub.aiLevel(host.room.code) === 'hard')
const junk = hub.setLevel(host.room.playerId, 'wild' as 'hard')
check('an unknown level is refused', !junk.ok && junk.reason === 'unknown')
const started = hub.start(host.room.playerId)
if (!started.ok) throw new Error('start failed')
const empty = started.seats.filter((seat) => seat.id !== host.room.playerId)
const filled = empty.every((seat) => {
  const plan = SEAT_PLAN[seat.seat]
  return seat.bot && seat.role === plan.role && seat.team === plan.team
})
check('an empty seat is filled by an AI of that seat\'s role', empty.length === 9 && filled, empty.map((seat) => `${seat.seat}:${seat.role}:${seat.bot}`).join(','))
check('the match runs at the room level', hub.matchLevel(host.room.playerId) === 'hard')
const locked = hub.setLevel(host.room.playerId, 'easy')
check('the level locks once the match starts', !locked.ok && locked.reason === 'closed' && hub.aiLevel(host.room.code) === 'hard')

const seekerRoom = new RoomHub()
const opener = seekerRoom.create()
if (!opener.ok) throw new Error('seeker room failed')
const took = seekerRoom.pick(opener.room.playerId, 0, 'seeker')
const began = seekerRoom.start(opener.room.playerId)
const fieldSeat = began.ok ? began.seats.find((seat) => seat.seat === 0) : undefined
check(
  'an empty field seat is a field AI',
  took.ok && fieldSeat !== undefined && fieldSeat.bot && fieldSeat.role === 'field',
  `role=${fieldSeat?.role} bot=${fieldSeat?.bot}`,
)

check(
  'cruise, boost, goal, snitch, and the clock stay on the 6.65× defaults',
  FLIGHT.cruise === 33.75 && FLIGHT.boostMax === 82.5 && QUAFFLE.goalPoints === 10 && MATCH.seconds === 300 && MATCH.extra === 45,
)

function waitOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', () => reject(new Error('socket failed')))
  })
}

function nextMessage(ws: WebSocket, pred: (msg: { t?: string }) => boolean, ms = 1500): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMessage)
      reject(new Error('timed out waiting for a room message'))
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
const welcomePromise = nextMessage(ws, (msg) => msg.t === 'welcome')
ws.send(JSON.stringify({ t: 'create' }))
const welcome = await welcomePromise
check('the welcome tells the client the level', welcome.level === 'normal', `level=${String(welcome.level)}`)
const roomPromise = nextMessage(ws, (msg) => msg.t === 'room')
ws.send(JSON.stringify({ t: 'level', level: 'easy' }))
const room = await roomPromise
check('the room echoes the level the client picked', room.level === 'easy', `level=${String(room.level)}`)
const statePromise = nextMessage(ws, (msg) => msg.t === 'state' && (msg as { match?: { phase?: string } | null }).match?.phase === 'countdown')
ws.send(JSON.stringify({ t: 'start' }))
const state = await statePromise
const riders = state.riders as { id: string }[]
check('the started room still has the empty seats', riders.length === 10, `riders=${riders.length}`)

ws.close()
server.closeAllConnections()
await new Promise<void>((resolve) => server.close(() => resolve()))

if (failed > 0) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('ai ok')
