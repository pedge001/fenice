import { createFlightState, stepFlight, type FlightCmd } from '../src/game/flight.ts'
import { createPredictor, predictStep, previewFlight, reconcile, sampleRemote, type RemoteSample } from '../src/net/predict.ts'
import { RoomHub, clampCommand, normalizeCode, spawnForSeat } from '../src/net/rooms.ts'
import { CODE_ALPHABET, CODE_LENGTH, SEAT_COUNT, TICK_DT } from '../src/net/types.ts'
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

function thrust(seq: number) {
  return { t: 'input' as const, seq, ...idle, thrust: 1 }
}

const hub = new RoomHub()
const host = hub.create()
check('create opens a room', host.ok)
if (!host.ok) throw new Error('create failed')
check(
  'join code is four unambiguous characters',
  host.room.code.length === CODE_LENGTH && [...host.room.code].every((ch) => CODE_ALPHABET.includes(ch)),
  host.room.code,
)
check('host takes seat 0', host.room.seat === 0 && host.room.seats.length === 1)

const other = new RoomHub()
const codes = new Set<string>()
for (let i = 0; i < 40; i++) {
  const made = other.create()
  if (made.ok) codes.add(made.room.code)
}
check('fresh rooms get distinct codes', codes.size === 40, `unique=${codes.size}`)

const guest = hub.join(host.room.code.toLowerCase())
check('join is case-insensitive', guest.ok && guest.ok && guest.room.seat === 1, guest.ok ? '' : guest.reason)
check('membership lists both flyers', host.ok && hub.seats(host.room.code)?.length === 2)

const missing = hub.join('nope')
check('unknown code is rejected', !missing.ok && missing.reason === 'unknown')
check('a bad code does not add a seat', hub.seats(host.room.code)?.length === 2)

const spaced = normalizeCode(` ${host.room.code.toLowerCase()} `)
check('codes ignore surrounding space', spaced === host.room.code)

const members: string[] = [host.room.playerId, guest.ok ? guest.room.playerId : '']
for (let seat = 2; seat < SEAT_COUNT; seat++) {
  const joined = hub.join(host.room.code)
  check(`seat ${seat} can join`, joined.ok && joined.room.seat === seat)
  if (joined.ok) members.push(joined.room.playerId)
}
const fifth = hub.join(host.room.code)
check('a fifth flyer is refused', !fifth.ok && fifth.reason === 'full')
check('a full room still has four seats', hub.seats(host.room.code)?.length === SEAT_COUNT)

const busy = hub.create(host.room.playerId)
check('a flyer already in a room cannot open another', !busy.ok && busy.reason === 'busy')

const left = hub.leave(members[1])
check('leaving frees a seat and keeps the room', left !== null && left.seats.length === 3)
const again = hub.join(host.room.code)
check('the freed seat can be taken', again.ok && again.room.seats.length === 4)
check(
  'remaining seats keep their numbers',
  left !== null && left.seats.some((seat) => seat.id === host.room.playerId && seat.seat === 0),
)

const solo = new RoomHub()
const maker = solo.create()
if (!maker.ok) throw new Error('solo create failed')
const friend = solo.join(maker.room.code)
if (!friend.ok) throw new Error('friend join failed')
solo.leave(maker.room.playerId)
check('the room stays after the host leaves', solo.seats(maker.room.code)?.length === 1)
check('the other flyer keeps their seat', solo.seats(maker.room.code)?.[0]?.seat === 1)
solo.leave(friend.room.playerId)
check('an empty room is dropped', solo.seats(maker.room.code) === null)

const sim = new RoomHub()
const flyer = sim.create()
if (!flyer.ok) throw new Error('sim create failed')
const before = sim.pose(flyer.room.playerId)
sim.pushInput(flyer.room.playerId, { ...thrust(1), x: 999, y: 1, z: 2 } as never)
sim.tick()
const after = sim.pose(flyer.room.playerId)
check('an input seq is acknowledged', after?.seq === 1)
check(
  'a client position is ignored',
  before !== null && after !== null && after.x !== 999 && Math.abs(after.x - before.x) < 30,
  `x=${after?.x}`,
)
check('the server moved the flyer', before !== null && after !== null && after.z !== before.z, `z ${before?.z} -> ${after?.z}`)

const pair = new RoomHub()
const lead = pair.create()
const wing = lead.ok ? pair.join(lead.room.code) : null
if (!lead.ok || !wing || !wing.ok) throw new Error('pair failed')
for (let seq = 1; seq <= 15; seq++) pair.pushInput(lead.room.playerId, thrust(seq))
for (let i = 0; i < 15; i++) pair.tick()
const leadPose = pair.pose(lead.room.playerId)
const wingPose = pair.pose(wing.room.playerId)
check('only the flyer who sent input is stepped', leadPose !== null && wingPose !== null && leadPose.z < wingPose.z - 1, `lead=${leadPose?.z} wing=${wingPose?.z}`)
check('the quiet flyer stays on the server spawn', wingPose !== null && Math.abs(wingPose.z - spawnForSeat(1).z) < 1e-6)

const predicted = createPredictor(spawnForSeat(0))
const mirror = new RoomHub()
const local = mirror.create()
if (!local.ok) throw new Error('mirror create failed')
for (let seq = 1; seq <= 12; seq++) {
  const cmd = { ...idle, thrust: 1, lookYaw: seq === 3 ? 2 : 0.02 }
  predictStep(predicted, cmd)
  mirror.pushInput(local.room.playerId, { t: 'input', seq, ...cmd })
  mirror.tick()
}
const serverPose = mirror.pose(local.room.playerId)
check(
  'prediction matches the server step',
  serverPose !== null &&
    Math.hypot(predicted.state.x - serverPose.x, predicted.state.y - serverPose.y, predicted.state.z - serverPose.z) < 1e-6 &&
    Math.abs(predicted.state.yaw - serverPose.yaw) < 1e-6,
  `pred=${predicted.state.z} srv=${serverPose?.z}`,
)
check('look is clamped to half a radian', Math.abs(clampCommand({ ...idle, lookYaw: 2 }).lookYaw) === 0.5)

if (serverPose) {
  predicted.state.x += 0.1
  const kept = reconcile(predicted, serverPose)
  check('a small gap is kept', kept === 'keep' && Math.abs(predicted.state.x - (serverPose.x + 0.1)) < 1e-6)
  predicted.state.x += 5
  const rewound = reconcile(predicted, serverPose)
  check(
    'a large gap rewinds to the server pose',
    rewound === 'rewind' && Math.abs(predicted.state.x - serverPose.x) < 1e-6,
    `x=${predicted.state.x} srv=${serverPose.x}`,
  )
}

const ahead = createPredictor(spawnForSeat(0))
const auth = new RoomHub()
const pilot = auth.create()
if (!pilot.ok) throw new Error('pilot failed')
const first = { ...idle, thrust: 1 }
predictStep(ahead, first)
auth.pushInput(pilot.room.playerId, { t: 'input', seq: 1, ...first })
auth.tick()
const second = { ...idle, yaw: 1 }
predictStep(ahead, second)
const ack = auth.pose(pilot.room.playerId)
if (!ack) throw new Error('missing ack')
const caught = reconcile(ahead, ack)
check('an unacked command is replayed instead of snapping', caught === 'keep')
const manual = spawnForSeat(0)
stepFlight(manual, clampCommand(first), TICK_DT)
stepFlight(manual, clampCommand(second), TICK_DT)
check(
  'the kept pose still includes the unacked step',
  Math.abs(ahead.state.z - manual.z) < 1e-6 && Math.abs(ahead.state.yaw - manual.yaw) < 1e-6,
)

const pending = { ...idle, lookYaw: 0.2, lookPitch: -0.07, thrust: 1 }
const beforePreview = JSON.stringify(ahead)
const preview = previewFlight(ahead.state, pending, TICK_DT / 2, false)
check('subtick steering is visible before sending', preview.yaw === ahead.state.yaw + 0.2 && preview.z < ahead.state.z)
check('preview does not mutate commands or prediction', JSON.stringify(ahead) === beforePreview)
const carrier = createPredictor({ ...ahead.state, speed: 43 })
const prior = { ...ack, ...carrier.state, seq: 0 }
predictStep(carrier, pending, true)
const carrySpeed = carrier.state.speed
carrier.state.x += 10
check('reconciliation keeps the carrier speed limit', reconcile(carrier, prior) === 'rewind' && carrier.state.speed === carrySpeed)
const fastCarrier = createPredictor({ ...ahead.state, speed: 80 })
predictStep(fastCarrier, first, true)
check('carrier eases out of boost while holding thrust', fastCarrier.state.speed > 78 && fastCarrier.state.speed < 80)
for (let i = 0; i < 35; i++) predictStep(fastCarrier, first, true)
check('carrier returns to the normal carry limit', fastCarrier.state.speed === 41)
const hoverHub = new RoomHub()
const hoverPilot = hoverHub.create()
if (!hoverPilot.ok) throw Error('hover room failed')
for (let seq = 1; seq <= 30; seq++) {
  hoverHub.pushInput(hoverPilot.room.playerId, { ...idle, t: 'input', brake: 1, seq })
  hoverHub.tick()
}
const hovering = hoverHub.pose(hoverPilot.room.playerId)!
const corrected = createPredictor(spawnForSeat(0))
reconcile(corrected, hovering)
predictStep(corrected, idle)
check('server rewind preserves hover lift through takeoff', hovering.hoverAssist === true &&
  corrected.state.vy === 0 && corrected.state.speed > 0)
const wrongPitch = { ...prior, pitch: 0.7 }
const stationary = createPredictor(prior)
check('pitch errors rewind even in a hover', reconcile(stationary, wrongPitch) === 'rewind')

const remote: RemoteSample[] = [
  { t: 0, x: 0, y: 10, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 30, slip: 0, vy: 0 },
  { t: 0.2, x: 0, y: 10, z: -6, yaw: 0, pitch: 0, roll: 0, speed: 30, slip: 0, vy: 0 },
]
const mid = sampleRemote(remote, 0.2)
check('remotes render 100 ms behind', mid !== null && Math.abs(mid.z - -3) < 1e-6, `z=${mid?.z}`)
const late = sampleRemote(remote, 0.2 + 0.1 + 0.2)
check(
  'remotes extrapolate at most 80 ms',
  late !== null && Math.abs(late.z - (-6 - 30 * 0.08)) < 1e-6,
  `z=${late?.z}`,
)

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
const livePort = typeof address === 'object' && address ? address.port : 0

const health = await fetch(`http://127.0.0.1:${livePort}/health`)
const healthBody = (await health.json()) as { ok?: boolean; service?: string }
check('health stays on the same server', health.status === 200 && healthBody.ok === true && healthBody.service === 'fenice')

const hostSocket = new WebSocket(`ws://127.0.0.1:${livePort}/ws`)
await waitOpen(hostSocket)
const welcomePromise = nextMatch(hostSocket, (msg) => msg.t === 'welcome')
hostSocket.send(JSON.stringify({ t: 'create' }))
const welcome = await welcomePromise
const code = String(welcome.code ?? '')
check('the socket returns a room code', code.length === CODE_LENGTH, code)

const guestSocket = new WebSocket(`ws://127.0.0.1:${livePort}/ws`)
await waitOpen(guestSocket)
const guestWelcomePromise = nextMatch(guestSocket, (msg) => msg.t === 'welcome')
const hostRoomPromise = nextMatch(hostSocket, (msg) => msg.t === 'room')
guestSocket.send(JSON.stringify({ t: 'join', code: code.toLowerCase() }))
const guestWelcome = await guestWelcomePromise
const hostRoom = await hostRoomPromise
const guestSeats = guestWelcome.seats as { seat: number }[]
const hostSeats = hostRoom.seats as { seat: number }[]
check('the joiner is told their seat', guestWelcome.seat === 1 && guestSeats.length === 2)
check('the host sees the new member', hostSeats.length === 2)

const bad = new WebSocket(`ws://127.0.0.1:${livePort}/ws`)
await waitOpen(bad)
const badError = nextMatch(bad, (msg) => msg.t === 'error')
bad.send(JSON.stringify({ t: 'join', code: 'ZZZZ' }))
const refused = await badError
check('the socket refuses an unknown code', refused.reason === 'unknown')

const movedPromise = nextMatch(
  hostSocket,
  (msg) => msg.t === 'state' && Array.isArray((msg as { riders?: { seq?: number }[] }).riders) &&
    ((msg as { riders: { seq?: number; id?: string }[] }).riders.some((rider) => rider.id === welcome.playerId && (rider.seq ?? 0) >= 1)),
)
hostSocket.send(JSON.stringify({ t: 'input', seq: 1, ...idle, thrust: 1, x: 999, y: 0, z: 0 }))
const moved = await movedPromise
const self = (moved.riders as { id: string; seq: number; x: number; z: number }[]).find((rider) => rider.id === welcome.playerId)
check('the socket state is the server pose', self !== undefined && self.x !== 999 && self.seq === 1, `x=${self?.x}`)

guestSocket.close()
const afterLeave = await nextMatch(hostSocket, (msg) => msg.t === 'room')
check('a closed socket drops that seat', (afterLeave.seats as unknown[]).length === 1)

hostSocket.close()
bad.close()
server.closeAllConnections()
await new Promise<void>((resolve) => server.close(() => resolve()))

if (failed > 0) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('rooms ok')
