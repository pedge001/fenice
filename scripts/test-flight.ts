import { Steering } from '../src/game/steering.ts'
import { Object3D, Vector3 } from 'three'
import { ARENA, standTop } from '../src/game/arena.ts'
import { BROOM_AXIS, yAxisAfterShaftRotation } from '../src/game/broom-axis.ts'
import {
  bankForYaw,
  createFlightState,
  FLIGHT,
  flightForward,
  lookPitchDelta,
  axesFromKeys,
  rigAngles,
  stepFlight,
  type FlightCmd,
  type FlightState,
} from '../src/game/flight.ts'
import { hoopMarks } from '../src/game/hoop-marks.ts'
import { profileFor } from '../src/game/quality.ts'
import { QUAFFLE } from '../src/game/quaffle.ts'
import { getWorldScale, setWorldScale, viewNow, WORLD_SCALE_DEFAULT, WORLD_SCALE_MAX, WORLD_SCALE_MIN } from '../src/game/scale.ts'

const still: FlightCmd = {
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

function run(seconds: number, mutate: (s: FlightState) => void, cmd: FlightCmd = still): FlightState {
  const state = createFlightState()
  mutate(state)
  const steps = Math.round(seconds / 0.016)
  for (let i = 0; i < steps; i++) stepFlight(state, cmd, 0.016)
  return state
}

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

const level = flightForward({ yaw: 0, pitch: 0 })
check('level forward is -Z', Math.abs(level.x) < 1e-9 && Math.abs(level.y) < 1e-9 && level.z === -1)

const axis = yAxisAfterShaftRotation()
check(
  'shaft thin end points forward',
  Math.abs(axis.x) < 1e-9 && Math.abs(axis.y) < 1e-6 && Math.abs(axis.z - BROOM_AXIS.forward.z) < 1e-6,
  `axis=${axis.z}`,
)
check(
  'tip leads grip, camera, then bristles',
  BROOM_AXIS.tip.z < BROOM_AXIS.grip.z &&
    BROOM_AXIS.grip.z < BROOM_AXIS.camera.z &&
    BROOM_AXIS.camera.z < BROOM_AXIS.bristle.z,
  `tip=${BROOM_AXIS.tip.z} grip=${BROOM_AXIS.grip.z} cam=${BROOM_AXIS.camera.z} bristle=${BROOM_AXIS.bristle.z}`,
)

const ahead = run(0.45, (s) => {
  s.x = 0
  s.z = 0
  s.yaw = 0
  s.pitch = 0
  s.speed = 30
  s.y = 12
})
check('flies along -Z', ahead.z < -8, `z=${ahead.z.toFixed(2)}`)

const yawed = run(0.45, (s) => {
  s.x = 0
  s.z = 0
  s.yaw = Math.PI / 2
  s.pitch = 0
  s.speed = 30
  s.y = 12
})
check('yaw 90 flies +X', yawed.x > 8 && Math.abs(yawed.z) < 4, `x=${yawed.x.toFixed(2)} z=${yawed.z.toFixed(2)}`)

const cruise = run(1.6, (s) => {
  s.pitch = 0
  s.speed = FLIGHT.cruise
  s.y = 10
  s.vy = 0
  s.slip = 0
})
check('cruise holds altitude', Math.abs(cruise.y - 10) < 0.6, `y=${cruise.y.toFixed(2)} speed=${cruise.speed.toFixed(2)}`)

const thrust = run(0.7, (s) => {
  s.speed = 16
  s.pitch = 0
  s.y = 12
}, { ...still, thrust: 1 })
check('thrust accelerates', thrust.speed > 36, `speed=${thrust.speed.toFixed(2)}`)

const braked = run(0.4, (s) => {
  s.speed = 40
  s.pitch = 0
  s.y = 14
}, { ...still, brake: 1 })
check('brake sheds speed', braked.speed < 16, `speed=${braked.speed.toFixed(2)}`)

const coast = run(0.5, (s) => {
  s.speed = 43
  s.pitch = 0
  s.y = 12
})
check(
  'drag eases toward cruise',
  coast.speed < 40 && coast.speed > FLIGHT.cruise,
  `speed=${coast.speed.toFixed(2)}`,
)

const sink = run(1.1, (s) => {
  s.speed = 2
  s.pitch = 0
  s.y = 16
  s.vy = 0
}, { ...still, brake: 1 })
check('braking holds a level hover', sink.speed === 0 && sink.stall === 0 && Math.abs(sink.y - 16) < 0.001, `y=${sink.y.toFixed(2)} speed=${sink.speed.toFixed(2)}`)

check('the crosshair points along the flight axis', BROOM_AXIS.cameraPitch === 0)
for (const hz of [30, 60, 120]) {
  const hover = { ...createFlightState(), pitch: 0, y: 40, speed: FLIGHT.boostMax }
  const stop = { ...still, brake: 1 }
  for (let i = 0; i < hz; i++) stepFlight(hover, stop, 1 / hz)
  check('braking from boost stops within a second at ' + hz, hover.speed === 0 && hover.y === 40)
  for (let i = 0; i < hz; i++) stepFlight(hover, { ...stop, pitch: 0.2, yaw: 1 }, 1 / hz)
  check('turn in place without sinking at ' + hz, hover.speed === 0 && hover.y === 40 && hover.pitch > 0.35)
  const pitch = hover.pitch
  for (let i = 0; i < hz / 2; i++) stepFlight(hover, still, 1 / hz)
  check('release keeps the chosen heading at ' + hz, hover.pitch === pitch && hover.speed > 12)
  const level = { ...hover, speed: 0, pitch: 0, vy: 0, hoverAssist: true }
  for (let i = 0; i < hz; i++) stepFlight(level, still, 1 / hz)
  check('level hover release has no dip at ' + hz, level.y === hover.y && level.speed > 15 && !level.hoverAssist)
  const slide = { ...createFlightState(), yaw: 0, pitch: 0, y: 40 }
  for (let i = 0; i < hz; i++) stepFlight(slide, { ...still, lift: 1, strafe: 1 }, 1 / hz)
  const x = slide.x, y = slide.y
  for (let i = 0; i < hz; i++) stepFlight(slide, still, 1 / hz)
  check('release stops slide and lift within 1.3 m at ' + hz, slide.x - x < 1.3 && slide.y - y < 1.3)
}

const steering = new Steering()
for (const hz of [20, 30, 60, 120]) {
  const pivot = { ...createFlightState(), speed: 0, pitch: 0, yaw: 0 }
  const start = { ...pivot }
  const stop = { ...still, brake: 1 }
  for (const left of [false, true]) {
    steering.turn(left)
    let largest = 0
    for (let i = 0; i < hz / 2; i++) {
      steering.sample(stop, 0, 0.5 / hz, false)
      const cmd = steering.sample(stop, 0, 1 / hz, true)
      largest = Math.max(largest, Math.abs(cmd.lookYaw))
      stepFlight(pivot, cmd, 1 / hz)
    }
    check('half turn stays inside the network limit at ' + hz + ' Hz, left=' + left,
      Math.abs(pivot.yaw - (left ? 0 : Math.PI)) < 1e-8 && largest <= 0.5 &&
      pivot.x === start.x && pivot.y === start.y && pivot.z === start.z)
  }
}
steering.turn(false)
const manual = { ...still, yaw: -1 }
const lowTurn = steering.sample(manual, 0, 1 / 30, true)
const fastTurn = steering.sample(manual, FLIGHT.boostMax, 1 / 30, true)
check('manual yaw cancels a turnaround', steering.sample(still, 0, 1 / 30, true).lookYaw === 0)
check('steering is quicker at hover and steadier at boost', lowTurn.lookYaw < 0 && fastTurn.yaw > -1)
const fine = { ...still, lookYaw: 0.002 }
check('small aim corrections stay within one percent', Math.abs(steering.sample(fine, 0, 1 / 30, true).lookYaw / fine.lookYaw - 1) < 0.01)
const trim = { ...createFlightState(), speed: 0, slip: 16, vy: 15, yaw: 0, pitch: 0 }
const startTrim = { ...trim }
for (let i = 0; i < 30; i++) stepFlight(trim, { ...still, brake: 1 }, 1 / 30)
check('hover slide and lift stop within half a metre', trim.x - startTrim.x < 0.5 && trim.y - startTrim.y < 0.5)

const lifted = run(0.7, (s) => {
  s.speed = FLIGHT.cruise
  s.pitch = 0
  s.y = 10
  s.vy = 0
}, { ...still, lift: 1 })
check('lift climbs', lifted.y > 14, `y=${lifted.y.toFixed(2)}`)

const boosted = run(0.75, (s) => {
  s.speed = 30
  s.pitch = 0
  s.boost = 1
  s.y = 12
}, { ...still, thrust: 1, boost: true })
check('boost exceeds max speed', boosted.speed > FLIGHT.maxSpeed + 6, `speed=${boosted.speed.toFixed(2)}`)

check('right yaw banks left-roll', bankForYaw(2.2, 0) < -0.5)
const banked = run(0.45, (s) => {
  s.speed = 32
  s.y = 12
  s.roll = 0
  s.pitch = 0
}, { ...still, yaw: 1 })
check('bank integrates', banked.roll < -0.45, `roll=${banked.roll.toFixed(3)}`)

const sliding = run(0.3, (s) => {
  s.speed = 36
  s.y = 14
  s.pitch = 0
  s.slip = 0
}, { ...still, yaw: 1, brake: 1 })
const turning = run(0.3, (s) => {
  s.speed = 36
  s.y = 14
  s.pitch = 0
  s.slip = 0
}, { ...still, yaw: 1 })
check(
  'brake drift slips more than a plain turn',
  Math.abs(sliding.slip) > Math.abs(turning.slip) + 1,
  `drift=${sliding.slip.toFixed(2)} turn=${turning.slip.toFixed(2)}`,
)

const walled = run(0.4, (s) => {
  s.x = FLIGHT.boundX + 40
  s.z = 0
  s.speed = 10
  s.pitch = 0
})
check('ellipse bound holds', Math.abs(walled.x) <= FLIGHT.boundX + 0.01, `x=${walled.x.toFixed(2)}`)

const ceiling = run(0.2, (s) => {
  s.y = FLIGHT.maxY + 30
  s.pitch = 0.4
  s.speed = 20
})
check('ceiling holds', ceiling.y <= FLIGHT.maxY + 0.01, `y=${ceiling.y.toFixed(2)}`)

const ground = run(0.05, (s) => {
  s.y = 0
  s.speed = 8
})
check('ground floor', ground.y >= FLIGHT.minY - 0.001, `y=${ground.y.toFixed(2)}`)

const stalled = run(1.15, (s) => {
  s.x = 18
  s.z = -24
  s.y = 20
  s.speed = 2
  s.pitch = 0.2
  s.vy = 0
  s.slip = 0
})
check('slow recovery preserves pilot pitch', stalled.pitch === 0.2, `pitch=${stalled.pitch.toFixed(3)}`)
check('release rebuilds speed', stalled.speed > 10, `speed=${stalled.speed.toFixed(2)}`)
const home = createFlightState()
check(
  'stall is not a teleport',
  stalled.reset === 0 && Math.hypot(stalled.x - home.x, stalled.z - home.z) > 12,
  `x=${stalled.x.toFixed(1)} z=${stalled.z.toFixed(1)} reset=${stalled.reset}`,
)
const powered = run(0.55, (s) => {
  s.x = 10
  s.z = 10
  s.y = 14
  s.speed = 2
  s.pitch = 0
}, { ...still, thrust: 1 })
check('thrust recovers in place', powered.speed > 22 && powered.reset === 0 && Math.abs(powered.x - -3.5) > 4, `speed=${powered.speed.toFixed(2)} x=${powered.x.toFixed(1)}`)

const released = createFlightState()
released.speed = 60
released.boost = 0
released.pitch = 0
released.y = 12
stepFlight(released, { ...still, thrust: 1, boost: false }, 0.016)
check('boost release does not snap', released.speed > FLIGHT.maxSpeed + 8, `speed=${released.speed.toFixed(2)}`)

const bowl = run(0.13, (s) => {
  s.x = FLIGHT.boundX * (50 / 52)
  s.z = 0
  s.yaw = Math.PI / 2
  s.pitch = 0
  s.speed = 32
  s.y = 12
})
check('bowl bleeds per second', bowl.speed > 20, `speed=${bowl.speed.toFixed(2)}`)

const keysAD = axesFromKeys(['KeyA', 'KeyD'])
check('A and D slide, they do not yaw', keysAD.strafe === 0 && keysAD.yaw === 0 && keysAD.thrust === 0)
check('A slides left', axesFromKeys(['KeyA']).strafe === -1 && axesFromKeys(['KeyA']).yaw === 0)
check('D slides right', axesFromKeys(['KeyD']).strafe === 1 && axesFromKeys(['KeyD']).yaw === 0)
check('W thrusts and S brakes', axesFromKeys(['KeyW']).thrust === 1 && axesFromKeys(['KeyS']).brake === 1 && axesFromKeys(['KeyW']).yaw === 0)
check('arrows yaw and pitch', axesFromKeys(['ArrowRight']).yaw === 1 && axesFromKeys(['ArrowRight']).strafe === 0 && axesFromKeys(['ArrowUp']).pitch === 1)

function lookError(yaw: number, pitch: number, roll: number): number {
  const rig = new Object3D()
  const angles = rigAngles({ yaw, pitch, roll })
  rig.rotation.order = 'YXZ'
  rig.rotation.x = angles.x
  rig.rotation.y = angles.y
  rig.rotation.z = angles.z
  const view = new Object3D()
  rig.add(view)
  rig.updateMatrixWorld(true)
  const origin = new Vector3()
  const ahead = new Vector3(0, 0, -1)
  view.getWorldPosition(origin)
  view.localToWorld(ahead)
  const look = ahead.sub(origin).normalize()
  const vel = flightForward({ yaw, pitch })
  const dot = Math.max(-1, Math.min(1, look.x * vel.x + look.y * vel.y + look.z * vel.z))
  return Math.acos(dot) * (180 / Math.PI)
}
const attitudes: [number, number][] = [
  [0, 0],
  [Math.PI / 2, 0],
  [-1.2, 0.4],
  [0.7, -0.8],
  [2.4, 0.3],
]
const worstLook = Math.max(...attitudes.map(([yaw, pitch]) => lookError(yaw, pitch, 0)))
check('rig look matches velocity', worstLook < 0.05, `worst=${worstLook.toFixed(4)}°`)

const bankRig = new Object3D()
const bankRoll = bankForYaw(2.2, 0)
const bankAngles = rigAngles({ yaw: 0, pitch: 0, roll: bankRoll })
bankRig.rotation.order = 'YXZ'
bankRig.rotation.x = bankAngles.x
bankRig.rotation.y = bankAngles.y
bankRig.rotation.z = bankAngles.z
bankRig.updateMatrixWorld(true)
const rightWing = new Vector3(1, 0, 0)
const wingOrigin = new Vector3()
bankRig.localToWorld(wingOrigin)
bankRig.localToWorld(rightWing)
check('right turn drops the right wing', bankRoll < 0 && rightWing.y < wingOrigin.y, `roll=${bankRoll.toFixed(3)} dy=${(rightWing.y - wingOrigin.y).toFixed(3)}`)

const pitched = createFlightState()
pitched.pitch = 0
pitched.y = 12
stepFlight(pitched, { ...still, lookPitch: 3 }, 0.016)
check('pitch limit', Math.abs(pitched.pitch - FLIGHT.pitchLimit) < 0.001, `pitch=${pitched.pitch.toFixed(3)}`)
const pitchedStick = run(0.8, (s) => {
  s.pitch = 0
  s.y = 8
  s.speed = FLIGHT.cruise
}, { ...still, pitch: 1 })
check('stick pitch reaches the stop', pitchedStick.pitch > 0.9 && pitchedStick.pitch <= FLIGHT.pitchLimit + 0.001, `pitch=${pitchedStick.pitch.toFixed(3)}`)

check('look up is positive pitch', lookPitchDelta(-12, false, 0.01) > 0)
check('invert Y flips look', lookPitchDelta(-12, true, 0.01) < 0)

function crossPitch(mode: 'cruise' | 'boost'): { seconds: number; endSpeed: number } {
  const half = ARENA.pitchRz * getWorldScale()
  const state = createFlightState()
  state.x = 0
  state.z = half
  state.y = 20
  state.yaw = 0
  state.pitch = 0
  state.roll = 0
  state.vy = 0
  state.slip = 0
  state.boost = 1
  state.speed = mode === 'boost' ? FLIGHT.boostMax : FLIGHT.cruise
  const cmd: FlightCmd = { ...still, boost: mode === 'boost' }
  const dt = 1 / 120
  let t = 0
  while (t < 40) {
    const prev = state.z
    if (mode === 'boost') state.boost = 1
    stepFlight(state, cmd, dt)
    if (state.z <= -half) {
      const span = prev - state.z
      const frac = span > 1e-8 ? (prev + half) / span : 1
      return { seconds: t + dt * Math.min(1, Math.max(0, frac)), endSpeed: state.speed }
    }
    t += dt
  }
  return { seconds: t, endSpeed: state.speed }
}

const scale = getWorldScale()
const cruiseCross = crossPitch('cruise')
const boostCross = crossPitch('boost')
const stand = standTop(profileFor('high').tiers) * scale
const northHoops = hoopMarks().filter((h) => h.facing < 0)
console.log(
  JSON.stringify({
    scale,
    pitchLength: ARENA.pitchRz * 2 * scale,
    pitchWidth: ARENA.pitchRx * 2 * scale,
    bowlRadiusX: FLIGHT.boundX,
    bowlRadiusZ: FLIGHT.boundZ,
    wallRadiusX: ARENA.wallRx * scale,
    wallRadiusZ: ARENA.wallRz * scale,
    wallHeight: ARENA.wallH * scale,
    standHeight: stand,
    stallAltitude: FLIGHT.maxY,
    hoopHeights: northHoops.map((h) => h.y),
    ringDiameters: northHoops.map((h) => h.r * 2),
    quaffleDiameter: QUAFFLE.radius * 2,
    cruiseSeconds: cruiseCross.seconds,
    boostSeconds: boostCross.seconds,
    cruiseEndSpeed: cruiseCross.endSpeed,
    boostEndSpeed: boostCross.endSpeed,
    fogNear: 78 * scale,
    fogFar: 680 * scale,
    cameraFar: 1600 * scale,
    assistRange: QUAFFLE.assistRange,
    lobAfter: QUAFFLE.lobAfter,
    spawnY: createFlightState().y,
  }),
)
const spawn = createFlightState()
const view = viewNow()
check('world scale defaults to 6.65', scale === 6.65 && scale === WORLD_SCALE_DEFAULT)
check('tune range is 3× to 7×', WORLD_SCALE_MIN === 3 && WORLD_SCALE_MAX === 7)
check('cruise is 33.75 m/s', FLIGHT.cruise === 33.75)
check('boost is 82.5 m/s', FLIGHT.boostMax === 82.5)
check('thrust cap stays 43 m/s', FLIGHT.maxSpeed === 43)
check('turn rate is unchanged', FLIGHT.yawRate === 2.35 && FLIGHT.pitchRate === 1.9 && FLIGHT.accel === 42 && FLIGHT.boostAccel === 80)
check(
  'spawn follows the default scale',
  Math.abs(spawn.x - -3.5 * scale) < 1e-9 && Math.abs(spawn.y - 8.2 * scale) < 1e-9 && Math.abs(spawn.z - 16 * scale) < 1e-9,
  `x=${spawn.x} y=${spawn.y} z=${spawn.z}`,
)
check(
  'bounds follow the default scale',
  Math.abs(FLIGHT.boundX - ARENA.boundX * scale) < 1e-9 && Math.abs(FLIGHT.boundZ - ARENA.boundZ * scale) < 1e-9,
  `x=${FLIGHT.boundX} z=${FLIGHT.boundZ}`,
)
check('fog follows the default scale', view.fogNear === 78 * scale && view.fogFar === 680 * scale, `near=${view.fogNear} far=${view.fogFar}`)
check('camera far plane follows the default scale', view.cameraFar === 1600 * scale, `far=${view.cameraFar}`)
check(
  'cruise crosses the pitch in about 19 s',
  cruiseCross.seconds > 18.7 && cruiseCross.seconds < 19.2,
  `t=${cruiseCross.seconds.toFixed(3)} speed=${cruiseCross.endSpeed.toFixed(2)}`,
)
check(
  'boost crosses the pitch in under 8 s',
  boostCross.seconds > 7.5 && boostCross.seconds < 8,
  `t=${boostCross.seconds.toFixed(3)} speed=${boostCross.endSpeed.toFixed(2)}`,
)
check('floor stays at broom height', FLIGHT.minY === ARENA.minY)
check('stall altitude scales with the stadium', Math.abs(FLIGHT.maxY - ARENA.maxY * scale) < 1e-6, `maxY=${FLIGHT.maxY}`)
check('broom camera stays human sized', BROOM_AXIS.camera.y === 0.36 && BROOM_AXIS.tip.z === -1.12)
check('quaffle stays human sized', QUAFFLE.radius === 0.22)
check(
  'scale clamps low',
  setWorldScale(1) === WORLD_SCALE_MIN && Math.abs(FLIGHT.boundX - ARENA.boundX * WORLD_SCALE_MIN) < 1e-6,
  `x=${FLIGHT.boundX}`,
)
check(
  'scale clamps high',
  setWorldScale(9) === WORLD_SCALE_MAX && Math.abs(FLIGHT.maxY - ARENA.maxY * WORLD_SCALE_MAX) < 1e-6,
  `y=${FLIGHT.maxY}`,
)
setWorldScale(WORLD_SCALE_DEFAULT)
check(
  'scale restore keeps the bowl',
  getWorldScale() === WORLD_SCALE_DEFAULT && Math.abs(FLIGHT.boundX - ARENA.boundX * WORLD_SCALE_DEFAULT) < 1e-6,
)

if (failed) {
  console.error(`${failed} flight checks failed`)
  process.exit(1)
}
console.log('flight checks passed')
