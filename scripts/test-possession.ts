import { createFlightState, flightForward, FLIGHT, stepFlight } from '../src/game/flight.ts'
import {
  createSeatFollow,
  createTeammateState,
  flyerVelocity,
  idleCommand,
  interceptTime,
  mixPose,
  otherFlyer,
  passDirection,
  POSSESSION,
  riderPoint,
  segmentHitsRider,
  shortestTurn,
  stepPossession,
  takePossession,
  type RiderBody,
  type SeatFollow,
} from '../src/game/possession.ts'
import { createQuaffleState, passExitSpeed, QUAFFLE, type QuaffleState, type Vec } from '../src/game/quaffle.ts'
import { getWorldScale, setWorldScale, WORLD_SCALE_DEFAULT, WORLD_SCALE_MAX, WORLD_SCALE_MIN } from '../src/game/scale.ts'
import type { FlightState } from '../src/game/flight.ts'

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

const dt = 0.016

function bodies(flyers: [FlightState, FlightState], aim: Vec): [RiderBody, RiderBody] {
  return [0, 1].map((i) => {
    const state = flyers[i]
    return {
      pos: { x: state.x, y: state.y, z: state.z },
      vel: flyerVelocity(state),
      nose: flightForward(state),
      anchor: riderPoint(state, QUAFFLE.carry),
      aim,
      speed: state.speed,
    }
  }) as [RiderBody, RiderBody]
}

function pair(): [FlightState, FlightState] {
  const lead = createFlightState()
  return [lead, createTeammateState(lead)]
}

check('blend is 0.18 s', POSSESSION.blendSeconds === 0.18)
check('the other flyer is the one you are not', otherFlyer(0) === 1 && otherFlyer(1) === 0)

const turn = shortestTurn(3, -3)
check('yaw takes the short arc across π', turn > 0 && turn < 0.4, `turn=${turn}`)
check('a small yaw delta is itself', Math.abs(shortestTurn(0.2, 0.5) - 0.3) < 1e-9)

const mixed = mixPose(
  { x: 0, y: 8, z: 16, yaw: 3, pitch: 0 },
  { x: 10, y: 8, z: 4, yaw: -3, pitch: 0.4 },
  0.5,
)
check('blend halfway moves position halfway', Math.abs(mixed.x - 5) < 1e-9 && Math.abs(mixed.z - 10) < 1e-9)
check('blend halfway yaw stays near π', Math.abs(Math.abs(mixed.yaw) - Math.PI) < 0.2, `yaw=${mixed.yaw}`)
check('blend halfway eases pitch', Math.abs(mixed.pitch - 0.2) < 1e-9)
const ended = mixPose(
  { x: 0, y: 0, z: 0, yaw: 0.2, pitch: -0.1 },
  { x: 4, y: 2, z: -6, yaw: 1.1, pitch: 0.3 },
  1,
)
check(
  'blend at 1 lands on the target',
  ended.x === 4 && ended.z === -6 && Math.abs(ended.yaw - 1.1) < 1e-6 && Math.abs(ended.pitch - 0.3) < 1e-9,
  `yaw=${ended.yaw}`,
)

const stay = createSeatFollow()
stay.carrier = -1
check('catching on the current seat does not switch', takePossession(stay, 0) === false && stay.seat === 0 && stay.blend === 0)
check('that catch still records the carrier', stay.carrier === 0)
const moved = createSeatFollow()
moved.carrier = 0
const did = takePossession(moved, 1)
check('a catch by the other flyer switches the seat', did && moved.seat === 1 && moved.carrier === 1)
check('the switch starts a 0.18 s blend', moved.blend === POSSESSION.blendSeconds)

check(
  'a segment through the flyer is a catch',
  segmentHitsRider({ x: 0, y: 8, z: 2 }, { x: 0, y: 8, z: -2 }, { x: 0, y: 8, z: 0 }),
)
check(
  'a segment 5 m away is not a catch',
  !segmentHitsRider({ x: 0, y: 8, z: 0 }, { x: 0, y: 8, z: -8 }, { x: 6, y: 8, z: -4 }),
)

const from = { x: 0, y: 8, z: 0 }
const ahead = { x: 0, y: 8, z: -12 }
const away = { x: 0, y: 0, z: -27 }
const passSpeed = 32 + 0.35 * 27
const eta = interceptTime(from, passSpeed, ahead, away)
check('an in-lane pass meets before the watch expires', eta > 0.2 && eta < 1.5, `t=${eta}`)
const dir = passDirection(from, passSpeed, ahead, away)
check('the pass aims at the other flyer, not a side miss', dir.z < -0.9 && Math.abs(dir.x) < 0.05, `dir=${dir.x},${dir.z}`)

function stepBoth(
  flyers: [FlightState, FlightState],
  follow: SeatFollow,
  ball: QuaffleState,
  actions: { pass: boolean; shootHeld: boolean },
): boolean {
  const seat = follow.seat
  stepFlight(flyers[0], idleCommand(), dt)
  stepFlight(flyers[1], idleCommand(), dt)
  return stepPossession(follow, ball, {
    dt,
    pass: actions.pass,
    shootHeld: actions.shootHeld,
    flyers: bodies(flyers, flightForward(flyers[seat])),
  })
}

const looseFlyers = pair()
const looseBall = createQuaffleState()
const looseSeat = createSeatFollow()
for (let i = 0; i < 20; i++) stepBoth(looseFlyers, looseSeat, looseBall, { pass: false, shootHeld: false })
check('a loose quaffle does not switch the seat', looseSeat.seat === 0 && looseSeat.carrier === -1 && !looseBall.carried)

const selfFlyers = pair()
selfFlyers[0].x = 0
selfFlyers[0].y = 8
selfFlyers[0].z = 0
selfFlyers[0].yaw = 0
selfFlyers[0].pitch = 0
selfFlyers[0].speed = 8
const selfBall = createQuaffleState()
selfBall.x = 0
selfBall.y = 8
selfBall.z = -0.4
selfBall.vz = -2
const selfSeat = createSeatFollow()
stepPossession(selfSeat, selfBall, {
  dt,
  pass: false,
  shootHeld: false,
  flyers: bodies(selfFlyers, { x: 0, y: 0, z: -1 }),
})
check('flying into a loose quaffle keeps your seat', selfBall.carried && selfSeat.seat === 0 && selfSeat.carrier === 0, `carried=${selfBall.carried} seat=${selfSeat.seat}`)

const shotFlyers = pair()
const shotBall = createQuaffleState()
shotBall.carried = true
const shotSeat = createSeatFollow()
shotSeat.carrier = 0
for (let i = 0; i < 30; i++) stepBoth(shotFlyers, shotSeat, shotBall, { pass: false, shootHeld: true })
stepBoth(shotFlyers, shotSeat, shotBall, { pass: false, shootHeld: false })
for (let i = 0; i < 40; i++) stepBoth(shotFlyers, shotSeat, shotBall, { pass: false, shootHeld: false })
check('a shot does not switch the seat', shotSeat.seat === 0 && !shotBall.carried, `seat=${shotSeat.seat} carried=${shotBall.carried}`)

const flyers = pair()
const ball = createQuaffleState()
ball.carried = true
const follow = createSeatFollow()
follow.carrier = 0
const startMate = { x: flyers[1].x, y: flyers[1].y, z: flyers[1].z }
let swapped = false
let blendOnSwap = 0
let frames = 0
for (let i = 0; i < 200; i++) {
  frames = i
  swapped = stepBoth(flyers, follow, ball, { pass: i === 0, shootHeld: false })
  if (swapped) {
    blendOnSwap = follow.blend
    break
  }
}
check('a pass the teammate catches switches the seat', swapped && follow.seat === 1 && follow.carrier === 1 && ball.carried, `swapped=${swapped} seat=${follow.seat} carrier=${follow.carrier} carried=${ball.carried} frames=${frames}`)
check('the switch blend is just under 0.18 s', blendOnSwap > 0.15 && blendOnSwap <= 0.18, `blend=${blendOnSwap}`)
const hopped = Math.hypot(flyers[1].x - startMate.x, flyers[1].z - startMate.z)
// Pass speed is unchanged, so the longer 5× gap takes most of the 3 s watch. A teleport would clear the pitch.
check(
  'the catch does not teleport the carrier',
  hopped < FLIGHT.cruise * POSSESSION.passWatch,
  `hop=${hopped.toFixed(2)}`,
)
check('you are sitting on the flyer who has the ball', follow.seat === 1 && follow.carrier === 1)
check('the flyer you left is still somewhere else', Math.hypot(flyers[0].x - flyers[1].x, flyers[0].z - flyers[1].z) > 4)

let held = true
for (let i = 0; i < 40; i++) {
  stepBoth(flyers, follow, ball, { pass: false, shootHeld: false })
  held = held && ball.carried && follow.seat === 1 && follow.carrier === 1
}
check('the teammate holds the quaffle after the catch', held)
check('the blend finishes and does not go negative', follow.blend === 0)

let back = false
for (let i = 0; i < 200; i++) {
  back = stepBoth(flyers, follow, ball, { pass: i === 0, shootHeld: false })
  if (back) break
}
check('passing back switches you onto the other flyer', back && follow.seat === 0 && follow.carrier === 0 && ball.carried, `seat=${follow.seat} carrier=${follow.carrier} carried=${ball.carried}`)

const missFlyers = pair()
const missBall = createQuaffleState()
missBall.carried = true
const missSeat = createSeatFollow()
missSeat.carrier = 0
stepBoth(missFlyers, missSeat, missBall, { pass: true, shootHeld: false })
for (let i = 0; i < 220; i++) {
  missFlyers[1].x = missBall.x + 20
  missFlyers[1].y = missBall.y
  missFlyers[1].z = missBall.z
  stepPossession(missSeat, missBall, {
    dt,
    pass: false,
    shootHeld: false,
    flyers: bodies(missFlyers, { x: 0, y: 0, z: -1 }),
  })
}
check('a pass that never reaches them does not switch', missSeat.seat === 0 && !missBall.carried && missSeat.passTo === -1, `seat=${missSeat.seat} carried=${missBall.carried} passTo=${missSeat.passTo}`)

function teammateGap(scale: number): { ahead: number; side: number; lift: number; sep: number } {
  const lead = createFlightState()
  const mate = createTeammateState(lead)
  const nose = flightForward(lead)
  const right = { x: Math.cos(lead.yaw), y: 0, z: Math.sin(lead.yaw) }
  const dx = mate.x - lead.x
  const dy = mate.y - lead.y
  const dz = mate.z - lead.z
  return {
    ahead: dx * nose.x + dy * nose.y + dz * nose.z,
    side: dx * right.x + dz * right.z,
    lift: dy,
    sep: Math.hypot(dx, dy, dz),
  }
}

const gap = teammateGap(getWorldScale())
check(
  'teammate spawn lift uses the world scale',
  Math.abs(gap.lift - POSSESSION.lift * getWorldScale()) < 1e-9,
  `lift=${gap.lift}`,
)
check(
  'teammate spawn sits a scaled gap ahead',
  gap.sep > POSSESSION.ahead * getWorldScale() * 0.9 && gap.sep < POSSESSION.ahead * getWorldScale() * 1.4,
  `sep=${gap.sep.toFixed(2)}`,
)
const lead = createFlightState()
const mate = createTeammateState(lead)
const fromAnchor = riderPoint(lead, QUAFFLE.carry)
const aimed = passDirection(fromAnchor, passExitSpeed(lead.speed), { x: mate.x, y: mate.y, z: mate.z }, flyerVelocity(mate))
const toMate = {
  x: mate.x - fromAnchor.x,
  y: mate.y - fromAnchor.y,
  z: mate.z - fromAnchor.z,
}
const toLen = Math.hypot(toMate.x, toMate.y, toMate.z) || 1
const aimDot = (aimed.x * toMate.x + aimed.y * toMate.y + aimed.z * toMate.z) / toLen
check('a pass aims at the scaled teammate', aimDot > 0.9 && toLen > POSSESSION.ahead * getWorldScale() * 0.8, `dot=${aimDot.toFixed(3)} dist=${toLen.toFixed(2)}`)

setWorldScale(WORLD_SCALE_MIN)
const gapMin = teammateGap(WORLD_SCALE_MIN)
check(
  'teammate gap follows the 3× minimum',
  Math.abs(gapMin.lift - POSSESSION.lift * WORLD_SCALE_MIN) < 1e-9 && gapMin.sep < gap.sep * 0.85,
  `lift=${gapMin.lift} sep=${gapMin.sep.toFixed(2)}`,
)
setWorldScale(WORLD_SCALE_MAX)
const gapMax = teammateGap(WORLD_SCALE_MAX)
check(
  'teammate gap follows the 7× maximum',
  Math.abs(gapMax.lift - POSSESSION.lift * WORLD_SCALE_MAX) < 1e-9 &&
    Math.abs(gapMax.sep / gap.sep - WORLD_SCALE_MAX / WORLD_SCALE_DEFAULT) < 0.02,
  `lift=${gapMax.lift} sep=${gapMax.sep.toFixed(2)} ratio=${(gapMax.sep / gap.sep).toFixed(3)}`,
)
setWorldScale(WORLD_SCALE_DEFAULT)
check('world scale restores to the default', getWorldScale() === WORLD_SCALE_DEFAULT)

if (failed) {
  console.error(`${failed} possession checks failed`)
  process.exit(1)
}
console.log('possession checks passed')
