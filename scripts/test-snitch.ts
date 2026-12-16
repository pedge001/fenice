import { ARENA } from '../src/game/arena.ts'
import { getWorldScale, setWorldScale, WORLD_SCALE_DEFAULT } from '../src/game/scale.ts'
import {
  controlledFlyer,
  createSnitchState,
  matchScore,
  SNITCH,
  snitchSpawn,
  snitchVolume,
  stepSnitch,
  type SnitchInput,
  type SnitchState,
} from '../src/game/snitch.ts'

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
const vol = snitchVolume()
check('catch is 30', SNITCH.points === 30)
check('overlap holds for a tenth of a second', SNITCH.hold === 0.1)
check('speed window is 8 m/s', SNITCH.speedWindow === 8)
check('a retarget turns at most 1.3 rad', SNITCH.turn === 1.3)
check('flee distance stays on the rider', SNITCH.flee === 6)
check('overlap stays on the rider', SNITCH.overlap === 0.65)
check('mote radius stays 0.12 m', SNITCH.radius === 0.12)
check(
  'height band follows the world scale',
  vol.minY === SNITCH.minY * scale && vol.maxY === SNITCH.maxY * scale,
  `y=${vol.minY}..${vol.maxY}`,
)
check(
  'pitch ellipse plus margin follows the world scale',
  vol.rx === (ARENA.pitchRx + SNITCH.margin) * scale && vol.rz === (ARENA.pitchRz + SNITCH.margin) * scale,
  `rx=${vol.rx} rz=${vol.rz}`,
)

check('world scale default is 6.65', scale === 6.65 && scale === WORLD_SCALE_DEFAULT)
const home = snitchSpawn()
check(
  'spawn sits in the default pitch',
  home.x === 2 * scale && home.y === 6.5 * scale && home.z === 8 * scale && home.y > vol.minY && home.y < vol.maxY,
  `spawn=${home.x},${home.y},${home.z}`,
)
setWorldScale(6)
const at6 = snitchVolume()
const spawn6 = snitchSpawn()
check('a 6× stadium moves the band', at6.minY === 36 && at6.maxY === 168 && at6.rx === 38 * 6 && at6.rz === 58 * 6)
check('spawn follows the live world scale', spawn6.x === 12 && spawn6.y === 39 && spawn6.z === 48, `spawn=${spawn6.x},${spawn6.y},${spawn6.z}`)
check('flee and overlap stay on the rider at 6×', SNITCH.flee === 6 && SNITCH.overlap === 0.65)
setWorldScale(WORLD_SCALE_DEFAULT)
check(
  'world scale restores to the default',
  getWorldScale() === WORLD_SCALE_DEFAULT && snitchVolume().minY === SNITCH.minY * WORLD_SCALE_DEFAULT,
)

function input(over: Partial<SnitchInput> = {}): SnitchInput {
  return {
    dt: 0.02,
    matchTime: 1,
    releaseAt: 0,
    riders: [],
    seeker: null,
    quaffleScore: 0,
    ...over,
  }
}

function loose(seed = 1): SnitchState {
  const state = createSnitchState(seed)
  state.live = true
  state.x = 0
  state.y = snitchVolume().minY + 8
  state.z = 0
  state.yaw = 0
  state.speed = 28
  state.wait = 10
  state.contact = 0
  return state
}

const held = createSnitchState(4)
const before = held.x
stepSnitch(held, input({ matchTime: 59, releaseAt: SNITCH.matchRelease, seeker: { x: held.x, y: held.y, z: held.z, speed: 28 } }))
check('the mote stays off the pitch before release', !held.live && !held.caught && held.x === before)
stepSnitch(held, input({ matchTime: SNITCH.matchRelease, releaseAt: SNITCH.matchRelease, riders: [] }))
check(
  'release lets the mote fly between 24 and 32',
  held.live && held.speed >= SNITCH.speedMin && held.speed <= SNITCH.speedMax,
  `speed=${held.speed}`,
)

const solo = createSnitchState(5)
stepSnitch(solo, input({ matchTime: 0, releaseAt: 0 }))
check('solo releases the mote on the first step', solo.live)

check('the seeker seat stays on its broom', controlledFlyer('seeker', 1, 0) === 0)
check('the field seat follows possession', controlledFlyer('field', 1, 0) === 1)

function alongside(state: SnitchState, frames: number, speed: number, gap = 0): void {
  for (let i = 0; i < frames; i++) {
    stepSnitch(
      state,
      input({
        seeker: { x: state.x, y: state.y, z: state.z + gap, speed },
        riders: [{ x: state.x, y: state.y, z: state.z + gap }],
      }),
    )
  }
}

const early = loose(6)
alongside(early, 4, 28)
check('four frames is not yet a catch', !early.caught && early.contact > 0 && early.contact < SNITCH.hold, `contact=${early.contact}`)
alongside(early, 1, 28)
check('the fifth frame catches', early.caught && early.over, `contact=${early.contact} over=${early.over}`)
check('the catch is 30 and freezes the quaffle score', matchScore(0, early) === 30 && matchScore(20, early) === 30)

const scored = loose(7)
scored.x = 1
alongside(scored, 5, 28)
check('goals already scored stay in the total', scored.banked === 0)
stepSnitch(scored, input({ quaffleScore: 20, seeker: { x: scored.x, y: scored.y, z: scored.z, speed: 28 } }))
check('nothing scores after the catch', matchScore(20, scored) === 30 && scored.over)

const withGoals = loose(8)
for (let i = 0; i < 5; i++) {
  stepSnitch(
    withGoals,
    input({
      quaffleScore: 10,
      seeker: { x: withGoals.x, y: withGoals.y, z: withGoals.z, speed: 28 },
      riders: [{ x: withGoals.x, y: withGoals.y, z: withGoals.z }],
    }),
  )
}
check('a catch banks the quaffle score', withGoals.over && matchScore(99, withGoals) === 40, `banked=${withGoals.banked}`)

const mismatched = loose(9)
alongside(mismatched, 12, 28 + SNITCH.speedWindow + 0.5)
check('a speed gap above 8 m/s does not catch', !mismatched.caught && mismatched.contact === 0)

const edged = loose(10)
alongside(edged, 6, 28 + SNITCH.speedWindow)
check('a speed gap of 8 m/s still catches', edged.caught)

const far = loose(11)
alongside(far, 12, 28, 2)
check('two meters away is not a catch', !far.caught)

const chaser = loose(12)
for (let i = 0; i < 12; i++) {
  stepSnitch(chaser, input({ riders: [{ x: chaser.x, y: chaser.y, z: chaser.z + 0.2 }], seeker: null }))
}
check('a field seat cannot catch the snitch', !chaser.caught && !chaser.over && chaser.contact === 0)

const broken = loose(13)
alongside(broken, 2, 28)
const kept = broken.contact
alongside(broken, 1, 28, 3)
check('leaving the overlap clears the hold', broken.contact === 0 && kept > 0 && !broken.caught)
alongside(broken, 2, 28)
check('a new overlap does not keep the old hold', !broken.caught && broken.contact < SNITCH.hold)

function openTurn(seed: number, ahead: number): number {
  const state = loose(seed)
  state.wait = 0
  state.yaw = 0
  const yaw = state.yaw
  stepSnitch(state, input({ dt: 0.016, riders: [{ x: 0, y: state.y, z: -ahead }] }))
  return state.yaw - yaw
}

let fleeOk = true
let wanderOk = false
for (let seed = 20; seed < 28; seed++) {
  const close = Math.abs(Math.abs(openTurn(seed, 3)) - SNITCH.turn)
  if (close > 1e-6) fleeOk = false
  if (Math.abs(openTurn(seed + 100, 8)) < 1.0) wanderOk = true
}
check('a rider inside 6 m turns the next heading away', fleeOk)
check('a rider outside 6 m does not force that turn', wanderOk)

let headingOk = true
let speedOk = true
const roam = loose(40)
roam.y = (snitchVolume().minY + snitchVolume().maxY) * 0.5
let yaw = roam.yaw
for (let i = 0; i < 400; i++) {
  const rider = { x: roam.x, y: roam.y, z: roam.z + 3 }
  stepSnitch(roam, input({ dt: 0.05, riders: [rider], seeker: null }))
  const dyaw = Math.atan2(Math.sin(roam.yaw - yaw), Math.cos(roam.yaw - yaw))
  if (Math.abs(dyaw) > SNITCH.turn + 1e-4) headingOk = false
  if (roam.speed < SNITCH.speedMin - 1e-6 || roam.speed > SNITCH.speedMax + 1e-6) speedOk = false
  const box = snitchVolume()
  const e = Math.hypot(roam.x / box.rx, roam.z / box.rz)
  if (roam.y < box.minY - 1e-6 || roam.y > box.maxY + 1e-6 || e > 1 + 1e-4) headingOk = false
  yaw = roam.yaw
}
check('heading changes stay inside 1.3 rad and the mote stays in the pitch', headingOk, `y=${roam.y.toFixed(2)} x=${roam.x.toFixed(1)} z=${roam.z.toFixed(1)}`)
check('speed stays between 24 and 32 while it flees', speedOk, `speed=${roam.speed}`)

const again = loose(41)
alongside(again, 5, 28)
const points = matchScore(0, again)
stepSnitch(again, input({ dt: 1, seeker: { x: again.x, y: again.y, z: again.z, speed: 28 } }))
check('a second overlap does not add another 30', again.over && matchScore(0, again) === points)

if (failed) {
  console.error(`${failed} snitch checks failed`)
  process.exit(1)
}
console.log('snitch checks passed')
