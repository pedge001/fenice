import { FLIGHT, boostEngaged, createFlightState, stepFlight, type FlightCmd, type FlightState } from '../src/game/flight.ts'
import { createPredictor, reconcile } from '../src/net/predict.ts'
import { RoomHub, spawnForSeat } from '../src/net/rooms.ts'
import { TICK_DT, type RiderSnapshot } from '../src/net/types.ts'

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

function ticks(state: FlightState, n: number, boost: boolean, lookYaw = 0): void {
  const cmd: FlightCmd = { ...idle, boost, lookYaw }
  for (let i = 0; i < n; i++) stepFlight(state, cmd, TICK_DT)
}

check('cruise is 33.75 m/s at 5x', FLIGHT.cruise === 33.75)
check('boost speed is 82.5 m/s at 5x', FLIGHT.boostMax === 82.5)
check('max speed stays 43 m/s', FLIGHT.maxSpeed === 43)
check('boost drains at 0.34 per second', FLIGHT.boostDrain === 0.34)
check('boost refills at 0.1 per second', FLIGHT.boostRegen === 0.1)
check('boost floor is 0.16', FLIGHT.boostFloor === 0.16)
check('regen is slower than drain', FLIGHT.boostRegen < FLIGHT.boostDrain)

const full = createFlightState()
full.pitch = 0
full.y = 40
full.speed = FLIGHT.cruise
full.boost = 1
ticks(full, 30, true)
check(
  'holding boost drains the meter for one second',
  Math.abs(full.boost - (1 - FLIGHT.boostDrain)) < 1e-6,
  `boost=${full.boost}`,
)
check('that second of boost climbs past the normal cap', full.speed > FLIGHT.maxSpeed + 4, `speed=${full.speed.toFixed(2)}`)

const coast = createFlightState()
coast.pitch = 0
coast.y = 40
coast.speed = FLIGHT.cruise
coast.boost = 0.2
ticks(coast, 30, false)
check(
  'letting go refills slowly',
  Math.abs(coast.boost - (0.2 + FLIGHT.boostRegen)) < 1e-6,
  `boost=${coast.boost}`,
)
check('a second of refill is less than a second of drain', coast.boost - 0.2 < FLIGHT.boostDrain - 1e-6)

const dry = createFlightState()
dry.pitch = 0
dry.y = 40
dry.speed = FLIGHT.cruise
dry.boost = 0
ticks(dry, 20, true)
check('an empty meter stays empty while boost is held', dry.boost === 0, `boost=${dry.boost}`)
check('empty boost does not raise speed', dry.speed < FLIGHT.cruise + 1, `speed=${dry.speed.toFixed(2)}`)
check('empty boost is not engaged', boostEngaged({ boost: true, brake: 0 }, 0) === false)

const floor = createFlightState()
floor.pitch = 0
floor.y = 40
floor.speed = FLIGHT.cruise
floor.boost = FLIGHT.boostFloor
ticks(floor, 15, true)
check(
  'at the floor, holding boost does nothing',
  floor.boost === FLIGHT.boostFloor && floor.speed < FLIGHT.cruise + 1,
  `boost=${floor.boost} speed=${floor.speed.toFixed(2)}`,
)

const armed = createFlightState()
armed.pitch = 0
armed.y = 40
armed.speed = FLIGHT.cruise
armed.boost = 0
ticks(armed, 49, false)
check('a dry meter can climb past the floor', armed.boost > FLIGHT.boostFloor, `boost=${armed.boost}`)
armed.boost = 0.5
ticks(armed, 20, true)
check(
  'past the floor, boost drains and speeds up',
  armed.boost < 0.5 - 0.15 && armed.speed > FLIGHT.maxSpeed,
  `boost=${armed.boost.toFixed(3)} speed=${armed.speed.toFixed(2)}`,
)

const hub = new RoomHub()
const joined = hub.create()
if (!joined.ok) throw new Error('room create failed')
const id = joined.room.playerId
const opened = hub.tick()
check('room snapshot omits field pickups', opened.length === 1 && !('pads' in opened[0]))
for (let seq = 1; seq <= 8; seq++) {
  hub.pushInput(id, { t: 'input', seq, ...idle, boost: true })
  hub.tick()
}
const drained = hub.pose(id)
check(
  'the server drains boost while it is held',
  drained !== null && Math.abs(drained.boost - (1 - 8 * FLIGHT.boostDrain * TICK_DT)) < 1e-6,
  `boost=${drained?.boost}`,
)

const away = new RoomHub()
const turned = away.create()
if (!turned.ok) throw new Error('turn room failed')
const pilot = turned.room.playerId
for (let seq = 1; seq <= 3; seq++) {
  away.pushInput(pilot, { t: 'input', seq, ...idle, lookYaw: 0.5 })
  away.tick()
}
for (let seq = 4; seq <= 123; seq++) {
  away.pushInput(pilot, { t: 'input', seq, ...idle, boost: true })
  away.tick()
}
const empty = away.pose(pilot)
check(
  'the server ignores boost once the meter is at the floor',
  empty !== null && empty.boost <= FLIGHT.boostFloor + 1e-6 && empty.speed < FLIGHT.boostMax - 8,
  `boost=${empty?.boost} speed=${empty?.speed}`,
)
const frozen = empty?.boost ?? -1
for (let seq = 124; seq <= 143; seq++) {
  away.pushInput(pilot, { t: 'input', seq, ...idle, boost: true })
  away.tick()
}
const held = away.pose(pilot)
check(
  'holding boost at the floor does not refill on the server',
  held !== null && Math.abs(held.boost - frozen) < 1e-6 && held.speed < (empty?.speed ?? 99),
  `boost=${held?.boost} speed=${held?.speed}`,
)

const local = createPredictor(spawnForSeat(0))
local.state.boost = 0.2
const snap: RiderSnapshot = {
  id: 'f1',
  seat: 0,
  seq: 0,
  x: local.state.x,
  y: local.state.y,
  z: local.state.z,
  yaw: local.state.yaw,
  pitch: local.state.pitch,
  roll: local.state.roll,
  speed: local.state.speed,
  slip: local.state.slip,
  boost: 0.65,
  vy: local.state.vy,
  stall: local.state.stall,
  scrape: local.state.scrape,
}
const kept = reconcile(local, snap)
check(
  'a kept pose still takes the server meter',
  kept === 'keep' && Math.abs(local.state.boost - 0.65) < 1e-6 && Math.abs(local.state.x - snap.x) < 1e-6,
  `boost=${local.state.boost}`,
)

if (failed > 0) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('boost ok')
