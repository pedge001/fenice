import { FLIGHT } from '../src/game/flight.ts'
import { HOOP_LAYOUT, HOOP_MESH, hoopMarks } from '../src/game/hoop-marks.ts'
import { getWorldScale } from '../src/game/scale.ts'
import {
  applyCarrySpeed,
  createQuaffleState,
  crossesHoop,
  passExitSpeed,
  passLead,
  QUAFFLE,
  shotAimError,
  shotCharge,
  shotDirection,
  shotExitSpeed,
  shotVelocity,
  stepQuaffle,
  type QuaffleInput,
  type QuaffleState,
  type Vec,
} from '../src/game/quaffle.ts'

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

const scale = getWorldScale()
const north = hoopMarks().filter((h) => h.facing < 0)
const south = hoopMarks().filter((h) => h.facing > 0)
check('three hoops per end', north.length === 3 && south.length === 3, `n=${north.length} s=${south.length}`)
check(
  'hoop radii scale with the stadium',
  north.some((h) => Math.abs(h.r - 2.85 * scale) < 1e-6) &&
    north.some((h) => Math.abs(h.r - 2.45 * scale) < 1e-6) &&
    north.some((h) => Math.abs(h.r - 2.15 * scale) < 1e-6),
)
check(
  'hoop mesh layout stays at 1x',
  HOOP_LAYOUT.some((h) => h.r === 2.85) && HOOP_LAYOUT.some((h) => h.y === 7.6),
)
check('goal is 10', QUAFFLE.goalPoints === 10)
check('carry socket is in front of the rig', QUAFFLE.carry.z < -0.5 && QUAFFLE.carry.x > 0)

const right = north.find((h) => h.x > 0)!
const through: [Vec, Vec] = [
  { x: right.x, y: right.y, z: right.z + 0.8 },
  { x: right.x, y: right.y, z: right.z - 0.8 },
]
check('center of a north hoop scores', crossesHoop(through[0], through[1], right))
const wide = right.r - QUAFFLE.radius + 0.04
check(
  'outside the opening does not score',
  !crossesHoop(
    { x: right.x + wide, y: right.y, z: right.z + 0.8 },
    { x: right.x + wide, y: right.y, z: right.z - 0.8 },
    right,
  ),
)
const lip = right.r - QUAFFLE.radius
check(
  'opening is the hoop radius minus the quaffle radius',
  crossesHoop(
    { x: right.x + lip, y: right.y, z: right.z + 0.6 },
    { x: right.x + lip, y: right.y, z: right.z - 0.6 },
    right,
  ),
)
check(
  'flying back out does not score',
  !crossesHoop(
    { x: right.x, y: right.y, z: right.z - 0.8 },
    { x: right.x, y: right.y, z: right.z + 0.8 },
    right,
  ),
)
const southRight = south.find((h) => h.x > 0)!
check(
  'south hoop scores toward +Z',
  crossesHoop(
    { x: southRight.x, y: southRight.y, z: southRight.z - 0.8 },
    { x: southRight.x, y: southRight.y, z: southRight.z + 0.8 },
    southRight,
  ),
)

function idleInput(over: Partial<QuaffleInput> = {}): QuaffleInput {
  return {
    dt: 0.016,
    anchor: { x: 0, y: 8, z: 0 },
    aim: { x: 0, y: 0, z: -1 },
    nose: { x: 0, y: 0, z: -1 },
    rider: { x: 0, y: 8, z: 4 },
    riderVel: { x: 0, y: 0, z: -10 },
    carrierSpeed: 20,
    pass: false,
    shootHeld: false,
    ...over,
  }
}

function fly(q: QuaffleState, seconds: number, input: QuaffleInput): void {
  const steps = Math.round(seconds / input.dt)
  for (let i = 0; i < steps; i++) stepQuaffle(q, input)
}

const goal = createQuaffleState()
goal.x = right.x
goal.y = right.y
goal.z = right.z + 1.2
goal.vx = 0
goal.vy = 0
goal.vz = -30
fly(goal, 0.12, idleInput())
check(
  'a loose crossing adds 10 and returns the ball',
  goal.score === 10 && goal.x === QUAFFLE.restart.x && goal.y === QUAFFLE.restart.y && goal.z === QUAFFLE.restart.z,
  `score=${goal.score} pos=${goal.x},${goal.y},${goal.z}`,
)
check('a goal cannot be caught on the restart', goal.lock > 0 && !goal.carried)

const carried = createQuaffleState()
carried.carried = true
carried.x = right.x
carried.y = right.y
carried.z = right.z + 1
fly(
  carried,
  0.1,
  idleInput({
    anchor: { x: right.x, y: right.y, z: right.z - 1 },
    rider: { x: right.x, y: right.y, z: right.z - 1 },
  }),
)
check('carrying the quaffle through a hoop scores', carried.score === 10 && !carried.carried, `score=${carried.score} carried=${carried.carried}`)

check('short hold does not shoot', shotCharge(0.11) == null)
check('minimum hold is charge 0', shotCharge(0.12) === 0)
check('full hold is charge 1', shotCharge(0.45) === 1 && shotCharge(0.8) === 1)
check('shot speed runs from 24 to 40', shotExitSpeed(0) === 24 && shotExitSpeed(1) === 40)

const aimed = shotDirection({ x: 0, y: 0, z: -1 }, { x: right.x, y: right.y, z: right.z + 20 })
check('a centered aim stays on the hoop', Math.abs(aimed.x) < 1e-6 && aimed.z < 0)

const off = Math.sin((3 * Math.PI) / 180)
const assisted = shotDirection(
  { x: off, y: 0, z: -Math.cos((3 * Math.PI) / 180) },
  { x: 0, y: 8, z: 0 },
  [{ x: 0, y: 8, z: -20, r: 2, facing: -1 }],
)
check('assist moves 40% of the way to the hoop', assisted.x < off * 0.7 && assisted.x > 0, `x=${assisted.x}`)
const far = shotDirection({ x: 0.2, y: 0, z: -1 }, { x: 0, y: 8, z: 0 }, [
  { x: 0, y: 8, z: -(QUAFFLE.assistRange + 15), r: 2, facing: -1 },
])
check('a hoop past assist range is not assisted', Math.abs(far.x - normalizeX(0.2)) < 1e-6, `x=${far.x}`)
const wideAim = shotDirection(
  { x: Math.sin((10 * Math.PI) / 180), y: 0, z: -Math.cos((10 * Math.PI) / 180) },
  { x: 0, y: 8, z: 0 },
  [{ x: 0, y: 8, z: -20, r: 2, facing: -1 }],
)
check('a hoop outside 6° is not assisted', Math.abs(wideAim.x - Math.sin((10 * Math.PI) / 180)) < 1e-6)

function normalizeX(x: number): number {
  const z = -1
  const len = Math.hypot(x, z)
  return x / len
}

check('pass speed adds the carrier', passExitSpeed(20) === 32 + 7 && passExitSpeed(-4) === 32)
check('pass lead is 0.28 s of velocity', Math.abs(passLead({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }).x - 2.8) < 1e-9)

for (const range of [12, 70, 140, 195]) {
  const hoop = hoopMarks().find(h => h.x === 0 && h.facing === -1)!
  const from = { x: 0, y: hoop.y, z: hoop.z + range }
  const velocity = shotVelocity(from, { x: 0, y: 0, z: -1 }, QUAFFLE.shotFullHold)!
  const t = range / -velocity.z
  const miss = velocity.y * t - QUAFFLE.shotDrop * t * (t + 1 / 30) / 2
  check('charged shot compensates for drop at ' + range + ' m', Math.abs(miss) < 0.25, String(miss))
}

const shot = createQuaffleState()
shot.carried = true
shot.x = 0
shot.y = 8
shot.z = 0
fly(shot, 0.05, idleInput({ shootHeld: true, anchor: { x: 0, y: 8, z: 0 } }))
check('a tap does not throw', shot.carried && shot.charge > 0)
fly(shot, 0.02, idleInput({ shootHeld: false, anchor: { x: 0, y: 8, z: 0 } }))
check('releasing a short charge keeps the quaffle', shot.carried && shot.charge === 0, `carried=${shot.carried} charge=${shot.charge}`)

const full = createQuaffleState()
full.carried = true
fly(full, 0.45, idleInput({ shootHeld: true, anchor: { x: 1, y: 8, z: 2 }, aim: { x: 0, y: 0, z: -1 } }))
fly(full, 0.016, idleInput({ shootHeld: false, anchor: { x: 1, y: 8, z: 2 }, aim: { x: 0, y: 0, z: -1 } }))
const shotSpeed = Math.hypot(full.vx, full.vy, full.vz)
check('a full hold leaves at 40 m/s along the aim', !full.carried && Math.abs(shotSpeed - 40) < 0.2 && full.vz < 0, `speed=${shotSpeed.toFixed(2)} vz=${full.vz.toFixed(2)}`)

function releaseAt(hold: number, rand?: () => number): QuaffleState {
  const ball = createQuaffleState()
  ball.carried = true
  const anchor = { x: 0, y: 16, z: 24 }
  stepQuaffle(
    ball,
    idleInput({
      shootHeld: false,
      shootHold: hold,
      anchor,
      rider: anchor,
      aim: { x: 0, y: 0, z: -1 },
      shotRand: rand,
    }),
  )
  return ball
}

function dirOf(ball: QuaffleState): Vec {
  return { x: ball.dirX, y: ball.dirY, z: ball.dirZ }
}

function between(a: Vec, b: Vec): number {
  const da = Math.hypot(a.x, a.y, a.z) || 1
  const db = Math.hypot(b.x, b.y, b.z) || 1
  const dot = (a.x * b.x + a.y * b.y + a.z * b.z) / (da * db)
  return Math.acos(Math.min(1, Math.max(-1, dot)))
}

const sample = () => 0.37
const shortShot = releaseAt(0.2, sample)
const sweetShot = releaseAt(QUAFFLE.shotFullHold, sample)
const overShot = releaseAt(QUAFFLE.shotOverHold, sample)
const cappedShot = releaseAt(0.95, sample)
const shortSpeed = Math.hypot(shortShot.vx, shortShot.vy, shortShot.vz)
const sweetSpeed = Math.hypot(sweetShot.vx, sweetShot.vy, sweetShot.vz)
check(
  'a sweet-spot release is faster than a short release',
  sweetSpeed > shortSpeed + 5,
  `sweet=${sweetSpeed.toFixed(2)} short=${shortSpeed.toFixed(2)}`,
)
fly(shortShot, 0.4, idleInput())
fly(sweetShot, 0.4, idleInput())
check(
  'a sweet-spot release stays higher than a short release',
  sweetShot.y > shortShot.y + 0.5,
  `sweetY=${sweetShot.y.toFixed(2)} shortY=${shortShot.y.toFixed(2)}`,
)
check('sweet spot aim error is zero', shotAimError(QUAFFLE.shotFullHold) === 0)
check(
  'an over-charged release is less accurate than the sweet spot',
  between(dirOf(overShot), dirOf(sweetShot)) > between(dirOf(sweetShot), dirOf(releaseAt(QUAFFLE.shotFullHold, sample))) + 0.04,
  `over=${between(dirOf(overShot), dirOf(sweetShot)).toFixed(3)}`,
)
check(
  'holding past the cap uses the cap error',
  shotAimError(0.95) === shotAimError(QUAFFLE.shotOverHold) && between(dirOf(cappedShot), dirOf(overShot)) < 1e-6,
)
check('overcharge keeps full speed', Math.abs(Math.hypot(overShot.vx, overShot.vy, overShot.vz) - sweetSpeed) < 0.35)

const pass = createQuaffleState()
pass.carried = true
pass.x = 0
pass.y = 10
pass.z = 0
stepQuaffle(
  pass,
  idleInput({
    pass: true,
    anchor: { x: 0, y: 10, z: 0 },
    aim: { x: 0, y: 0, z: -1 },
    carrierSpeed: 20,
  }),
)
check('a pass uses 32 plus 0.35 of carrier speed', Math.abs(pass.releaseSpeed - 39) < 1e-6 && !pass.carried, `speed=${pass.releaseSpeed}`)
const beforeLob = createQuaffleState()
Object.assign(beforeLob, pass)
fly(beforeLob, 1.0, idleInput())
check(
  'a pass is straight before the lob distance',
  beforeLob.travel < QUAFFLE.lobAfter && Math.abs(beforeLob.vy) < 0.5,
  `travel=${beforeLob.travel.toFixed(2)} vy=${beforeLob.vy.toFixed(2)}`,
)
fly(beforeLob, (QUAFFLE.lobAfter - beforeLob.travel) / 39 + 0.2, idleInput())
check(
  'past the lob distance a pass lobs and keeps its speed',
  beforeLob.travel > QUAFFLE.lobAfter && beforeLob.vy > 0.2,
  `travel=${beforeLob.travel.toFixed(2)} vy=${beforeLob.vy.toFixed(2)}`,
)
const lobSpeed = Math.hypot(beforeLob.vx, beforeLob.vy, beforeLob.vz)
check('the lob keeps the pass speed', Math.abs(lobSpeed - 39) < 0.05, `speed=${lobSpeed.toFixed(3)}`)

const caught = createQuaffleState()
caught.x = 0
caught.y = 8
caught.z = -0.4
caught.vx = 0
caught.vy = 0
caught.vz = -2
stepQuaffle(
  caught,
  idleInput({
    rider: { x: 0, y: 8, z: 0 },
    riderVel: { x: 0, y: 0, z: -8 },
    nose: { x: 0, y: 0, z: -1 },
  }),
)
check('flying into a loose quaffle catches it', caught.carried, `lock=${caught.lock} z=${caught.z}`)

for (const [speed, shouldCatch] of [[FLIGHT.cruise, true], [FLIGHT.boostMax, false]] as const) {
  const loose = Object.assign(createQuaffleState(), { x: 1.35, y: 8, z: -0.55 })
  stepQuaffle(loose, idleInput({
    rider: { x: 0, y: 8, z: 0 }, riderVel: { x: 0, y: 0, z: -speed }, nose: { x: 0, y: 0, z: -1 },
  }))
  check('loose-ball reach at ' + speed, loose.carried === shouldCatch)
}

const heavy = createQuaffleState()
heavy.x = 0
heavy.y = 8
heavy.z = -0.5
heavy.vz = 28
stepQuaffle(
  heavy,
  idleInput({
    rider: { x: 0, y: 8, z: 0 },
    riderVel: { x: 0, y: 0, z: 0 },
    nose: { x: 0, y: 0, z: -1 },
  }),
)
check('relative speed of 22 or more does not catch', !heavy.carried)
check(
  'a missed catch rebounds at 0.45 of the normal speed',
  heavy.vz < 0 && Math.abs(Math.abs(heavy.vz) - 28 * QUAFFLE.rebound) < 1.2,
  `vz=${heavy.vz.toFixed(2)}`,
)

const blind = createQuaffleState()
blind.x = 0
blind.y = 8
blind.z = -0.4
blind.vz = -2
stepQuaffle(
  blind,
  idleInput({
    rider: { x: 0, y: 8, z: 0 },
    riderVel: { x: 0, y: 0, z: -4 },
    nose: { x: 1, y: 0, z: 0 },
  }),
)
check('the nose has to face the incoming quaffle', !blind.carried)

const farBall = createQuaffleState()
farBall.x = 3
farBall.y = 8
farBall.z = 0
stepQuaffle(farBall, idleInput({ rider: { x: 0, y: 8, z: 0 }, riderVel: { x: 0, y: 0, z: 0 } }))
check('a quaffle outside 1.15 m is not caught', !farBall.carried && farBall.x === 3)

const capped = { speed: FLIGHT.maxSpeed }
applyCarrySpeed(capped, { thrust: 1, brake: 0, boost: false }, 1)
check('carrying drops thrust speed by 2', capped.speed === FLIGHT.maxSpeed - 2, `speed=${capped.speed}`)
const boosted = { speed: FLIGHT.boostMax }
applyCarrySpeed(boosted, { thrust: 0, brake: 0, boost: true }, 1)
check('carrying drops boost speed by 2', boosted.speed === FLIGHT.boostMax - 2, `speed=${boosted.speed}`)
const braking = { speed: 40 }
applyCarrySpeed(braking, { thrust: 0, brake: 1, boost: false }, 1)
check('brake is not given a carry cap', braking.speed === 40)

check('post meets the underside of the ring', HOOP_MESH.tube > 0 && HOOP_MESH.baseH > 0 && HOOP_MESH.shaftUnit > 1)
check('assist range scales with the stadium', Math.abs(QUAFFLE.assistRange - 40 * scale) < 1e-6, `range=${QUAFFLE.assistRange}`)
check('pass lob distance scales with the stadium', Math.abs(QUAFFLE.lobAfter - 40 * scale) < 1e-6, `lob=${QUAFFLE.lobAfter}`)
check('quaffle restart height scales', Math.abs(QUAFFLE.restart.y - 8 * scale) < 1e-6, `y=${QUAFFLE.restart.y}`)
check('quaffle radius stays 0.22 m', QUAFFLE.radius === 0.22)

if (failed) {
  console.error(`${failed} quaffle checks failed`)
  process.exit(1)
}
console.log('quaffle checks passed')
