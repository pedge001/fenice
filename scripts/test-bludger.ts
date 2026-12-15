import { ARENA } from '../src/game/arena.ts'
import {
  aimRange,
  applyKnock,
  batConnects,
  BLUDGER,
  createBludgers,
  createRiderGuards,
  createSwing,
  dropFromHit,
  orbitHeight,
  orbitRadius,
  pickTarget,
  rotateToward,
  scaleStick,
  rescaleBludgers,
  stepBludgers,
  type BludgerInput,
  type BludgerState,
  type Vec,
} from '../src/game/bludger.ts'
import { createFlightState, flightForward, flightRight } from '../src/game/flight.ts'
import { createSeatFollow } from '../src/game/possession.ts'
import { createQuaffleState, QUAFFLE } from '../src/game/quaffle.ts'
import { getWorldScale, setWorldScale, WORLD_SCALE_DEFAULT, WORLD_SCALE_MIN } from '../src/game/scale.ts'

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

function pos(ball: BludgerState): Vec {
  return { x: ball.x, y: ball.y, z: ball.z }
}

function spin(ball: BludgerState): number {
  return ball.x * ball.vz - ball.z * ball.vx
}

function input(over: Partial<BludgerInput> = {}): BludgerInput {
  return {
    dt: 0.016,
    swing: false,
    aim: { x: 0, y: 0, z: -1 },
    nose: { x: 0, y: 0, z: -1 },
    striker: 0,
    riders: [
      { x: 0, y: 10, z: 0 },
      { x: 40, y: 10, z: 40 },
    ],
    ...over,
  }
}

check('two iron balls', createBludgers().length === 2)
check('ball radius stays 0.28 m', BLUDGER.radius === 0.28)
check('bat reach stays 1.5 m', BLUDGER.reach === 1.5)
check('orbit radius scales with the stadium', Math.abs(orbitRadius() - 18 * scale) < 1e-6, `r=${orbitRadius()}`)
check('orbit height scales with the stadium', Math.abs(orbitHeight() - 9 * scale) < 1e-6, `y=${orbitHeight()}`)
check('aim range scales with the stadium', Math.abs(aimRange() - 45 * scale) < 1e-6, `range=${aimRange()}`)

const parked = createBludgers()
check(
  'the balls start on opposite sides of the orbit',
  Math.abs(parked[0].x - orbitRadius()) < 1e-6 &&
    Math.abs(parked[1].x + orbitRadius()) < 1e-6 &&
    Math.abs(parked[0].z) < 1e-6 &&
    Math.abs(parked[1].z) < 1e-6,
  `pos=${parked[0].x},${parked[0].z} / ${parked[1].x},${parked[1].z}`,
)
check('orbit speed is 10 m/s', Math.abs(Math.hypot(parked[0].vx, parked[0].vz) - 10) < 1e-6)
check('the balls orbit opposite ways', spin(parked[0]) > 0 && spin(parked[1]) < 0, `spin=${spin(parked[0])},${spin(parked[1])}`)
check('orbit height is the scaled 9 m', Math.abs(parked[0].y - orbitHeight()) < 1e-6 && parked[1].y === parked[0].y)

const swing = createSwing()
const guards = createRiderGuards()
let bowl = true
for (let i = 0; i < 200; i++) stepBludgers(parked, swing, guards, input({ dt: 0.02 }))
for (const ball of parked) {
  const e = Math.hypot(ball.x / (ARENA.boundX * scale), ball.z / (ARENA.boundZ * scale))
  if (e > 1 || Math.abs(Math.hypot(ball.x, ball.z) - orbitRadius()) > 0.05) bowl = false
  if (Math.abs(Math.hypot(ball.vx, ball.vz) - BLUDGER.orbitSpeed) > 0.05) bowl = false
}
check('idle balls stay on the orbit inside the bowl', bowl && spin(parked[0]) > 0 && spin(parked[1]) < 0)

const nose = { x: 0, y: 0, z: -1 }
const flyer = { x: 0, y: 10, z: 0 }
check('a ball in front of the nose is in the arc', batConnects(nose, flyer, { x: 0, y: 10, z: -1.1 }))
check(
  'a ball outside the 70° arc is not',
  !batConnects(nose, flyer, { x: 1.2, y: 10, z: 0 }),
)
check('a ball past the reach is not', !batConnects(nose, flyer, { x: 0, y: 10, z: -2.2 }))
const wide = (BLUDGER.arcRad * 0.5 * 180) / Math.PI
check('the arc is 70°', Math.abs(wide - 35) < 1e-6, `half=${wide}`)

function fresh(): { balls: [BludgerState, BludgerState]; swing: ReturnType<typeof createSwing>; guards: ReturnType<typeof createRiderGuards> } {
  return { balls: createBludgers(), swing: createSwing(), guards: createRiderGuards() }
}

function lineUp(ball: BludgerState, at: Vec): void {
  ball.x = at.x
  ball.y = at.y
  ball.z = at.z
  ball.vx = 0
  ball.vy = 0
  ball.vz = 0
  ball.mode = 'idle'
  ball.target = -1
  ball.striker = -1
  ball.immune = 0
  ball.live = 0
}

const early = fresh()
lineUp(early.balls[0], { x: 0, y: 10, z: -1 })
const earlyHit = stepBludgers(early.balls, early.swing, early.guards, input({ dt: 0.04, swing: true }))
check('before 0.06 s the bat does not connect', earlyHit.struck.length === 0 && early.balls[0].mode === 'idle', `mode=${early.balls[0].mode}`)

const late = fresh()
late.swing.time = 0.17
lineUp(late.balls[0], { x: 0, y: 10, z: -1 })
const lateHit = stepBludgers(late.balls, late.swing, late.guards, input({ dt: 0.02, swing: false }))
check('after 0.16 s the bat does not connect', lateHit.struck.length === 0, `time=${late.swing.time}`)

const hit = fresh()
lineUp(hit.balls[0], { x: 0, y: 10, z: -1.05 })
const sent = stepBludgers(
  hit.balls,
  hit.swing,
  hit.guards,
  input({
    dt: 0.1,
    swing: true,
    riders: [
      { x: 0, y: 10, z: 0 },
      { x: 80, y: 10, z: 40 },
    ],
  }),
)
const sentSpeed = Math.hypot(hit.balls[0].vx, hit.balls[0].vy, hit.balls[0].vz)
check('a swing in the window knocks the ball', sent.struck.includes(0) && hit.balls[0].mode === 'live', `mode=${hit.balls[0].mode}`)
check('the knock leaves at 38 m/s along the aim', Math.abs(sentSpeed - 38) < 1e-6 && hit.balls[0].vz < -37, `v=${hit.balls[0].vx},${hit.balls[0].vy},${hit.balls[0].vz}`)
check('the striker is immune for 0.4 s', hit.balls[0].immune === BLUDGER.ownImmunity && hit.balls[0].striker === 0)

const again = stepBludgers(hit.balls, hit.swing, hit.guards, input({ dt: 0.04 }))
check('the same swing does not strike twice', again.struck.length === 0 && hit.swing.struck.includes(0))

const side = fresh()
lineUp(side.balls[0], { x: 1.2, y: 10, z: 0 })
const sideHit = stepBludgers(side.balls, side.swing, side.guards, input({ dt: 0.1, swing: true }))
check('a ball beside the nose is not struck', sideHit.struck.length === 0 && side.balls[0].mode !== 'live')

const far = fresh()
lineUp(far.balls[0], { x: 0, y: 10, z: -2.4 })
const farHit = stepBludgers(far.balls, far.swing, far.guards, input({ dt: 0.1, swing: true }))
check('a ball beyond 1.5 m is not struck', farHit.struck.length === 0)

const tagged = fresh()
lineUp(tagged.balls[0], { x: 0, y: 10, z: -1 })
const tagStep = stepBludgers(
  tagged.balls,
  tagged.swing,
  tagged.guards,
  input({
    dt: 0.1,
    swing: true,
    riders: [
      { x: 0, y: 10, z: 0 },
      { x: 0, y: 10, z: -30 },
    ],
  }),
)
check('aim within 12° tags the other flyer', tagged.balls[0].target === 1, `target=${tagged.balls[0].target} struck=${tagStep.struck.join(',')}`)
check('the tagged flyer gets a 0.4 s warning', tagged.guards[1].warn === BLUDGER.warnSeconds, `warn=${tagged.guards[1].warn}`)

const offAim = fresh()
lineUp(offAim.balls[0], { x: 0, y: 10, z: -1 })
const offAngle = (20 * Math.PI) / 180
stepBludgers(
  offAim.balls,
  offAim.swing,
  offAim.guards,
  input({
    dt: 0.1,
    swing: true,
    riders: [
      { x: 0, y: 10, z: 0 },
      { x: Math.sin(offAngle) * 30, y: 10, z: -Math.cos(offAngle) * 30 },
    ],
  }),
)
check('aim wider than 12° does not tag', offAim.balls[0].target === -1, `target=${offAim.balls[0].target}`)

const outOfRange = fresh()
lineUp(outOfRange.balls[0], { x: 0, y: 10, z: -1 })
stepBludgers(
  outOfRange.balls,
  outOfRange.swing,
  outOfRange.guards,
  input({
    dt: 0.1,
    swing: true,
    riders: [
      { x: 0, y: 10, z: 0 },
      { x: 0, y: 10, z: -(aimRange() + 8) },
    ],
  }),
)
check('a flyer past the scaled aim range is not tagged', outOfRange.balls[0].target === -1, `target=${outOfRange.balls[0].target} range=${aimRange()}`)
check(
  'pickTarget skips the striker',
  pickTarget(nose, flyer, 0, [flyer, { x: 0, y: 10, z: -20 }]) === 1,
)

const homing = fresh()
const chaser = homing.balls[0]
chaser.mode = 'live'
chaser.target = 1
chaser.live = 0
chaser.x = 0
chaser.y = 10
chaser.z = 0
chaser.vx = 38
chaser.vy = 0
chaser.vz = 0
const before = { x: chaser.vx, y: chaser.vy, z: chaser.vz }
stepBludgers(
  homing.balls,
  homing.swing,
  homing.guards,
  input({
    dt: 0.05,
    riders: [
      { x: 0, y: 10, z: -5 },
      { x: 0, y: 10, z: 400 },
    ],
  }),
)
const turned = Math.acos(
  Math.min(1, Math.max(-1, (before.x * chaser.vx + before.z * chaser.vz) / (38 * Math.hypot(chaser.vx, chaser.vy, chaser.vz)))),
)
check('homing turns at most 1.6 rad/s', turned <= BLUDGER.homeTurn * 0.05 + 1e-4 && turned > 0.04, `turned=${turned.toFixed(4)}`)
check('homing keeps 38 m/s', Math.abs(Math.hypot(chaser.vx, chaser.vy, chaser.vz) - 38) < 1e-6)

const straight = { x: 1, y: 0, z: 0 }
const aimed = rotateToward(straight, { x: 0, y: 0, z: 1 }, 0.08)
check(
  'a small turn does not snap onto the target',
  aimed.x > 0.99 && aimed.z > 0 && aimed.z < 0.1,
  `aim=${aimed.x.toFixed(3)},${aimed.z.toFixed(3)}`,
)

const returning = fresh()
const sentBall = returning.balls[0]
sentBall.mode = 'live'
sentBall.target = -1
sentBall.live = 0
sentBall.x = 0
sentBall.y = orbitHeight()
sentBall.z = 0
sentBall.vx = 38
sentBall.vy = 0
sentBall.vz = 0
for (let i = 0; i < 45; i++) stepBludgers(returning.balls, returning.swing, returning.guards, input({ dt: 0.05, riders: [] }))
check('after 2.2 s the ball leaves the homing run', sentBall.mode === 'return' || sentBall.mode === 'idle', `mode=${sentBall.mode} live=${sentBall.live.toFixed(2)}`)
const gapAtReturn = Math.abs(Math.hypot(sentBall.x, sentBall.z) - orbitRadius())
for (let i = 0; i < 160; i++) stepBludgers(returning.balls, returning.swing, returning.guards, input({ dt: 0.05, riders: [] }))
const gapLater = Math.abs(Math.hypot(sentBall.x, sentBall.z) - orbitRadius())
check(
  'the ball comes back to the idle orbit',
  sentBall.mode === 'idle' || gapLater + 1 < gapAtReturn,
  `mode=${sentBall.mode} gap=${gapLater.toFixed(2)} was=${gapAtReturn.toFixed(2)}`,
)

const pushed = fresh()
const iron = pushed.balls[0]
iron.mode = 'live'
iron.target = -1
iron.striker = -1
iron.immune = 0
iron.quiet = [0, 0]
iron.x = 0
iron.y = 10
iron.z = -1.2
iron.vx = 0
iron.vy = 0
iron.vz = 30
const rider = { x: 0, y: 10, z: 0 }
const bumped = stepBludgers(pushed.balls, pushed.swing, pushed.guards, input({ dt: 0.05, riders: [rider, { x: 30, y: 10, z: 30 }] }))
check('a ball that reaches a flyer registers a hit', bumped.hits.length === 1 && bumped.hits[0].rider === 0, `hits=${bumped.hits.length}`)
check(
  'the knock is 16 m/s along the ball velocity',
  bumped.hits.length === 1 && Math.abs(bumped.hits[0].knock.z - 16) < 1e-6 && Math.abs(bumped.hits[0].knock.x) < 1e-6,
  `knock=${bumped.hits[0] ? `${bumped.hits[0].knock.x},${bumped.hits[0].knock.z}` : 'none'}`,
)
check('the stick drops to 0.35 for 0.45 s', pushed.guards[0].stick === 0.35 && pushed.guards[0].stickTime === 0.45)

iron.x = 0
iron.y = 10
iron.z = 80
iron.vx = 0
iron.vz = 0
stepBludgers(pushed.balls, pushed.swing, pushed.guards, input({ dt: 0.4, riders: [rider, { x: 30, y: 10, z: 30 }] }))
check('stick stays reduced through the 0.45 s', pushed.guards[0].stick === 0.35 && pushed.guards[0].stickTime > 0, `t=${pushed.guards[0].stickTime}`)
stepBludgers(pushed.balls, pushed.swing, pushed.guards, input({ dt: 0.08, riders: [rider, { x: 30, y: 10, z: 30 }] }))
check('stick returns after 0.45 s', pushed.guards[0].stick === 1 && pushed.guards[0].stickTime === 0, `stick=${pushed.guards[0].stick}`)

const safe = fresh()
const own = safe.balls[0]
own.mode = 'live'
own.striker = 0
own.immune = BLUDGER.ownImmunity
own.target = -1
own.x = 0
own.y = 10
own.z = -1.2
own.vx = 0
own.vy = 0
own.vz = 30
const blocked = stepBludgers(safe.balls, safe.swing, safe.guards, input({ dt: 0.05, riders: [rider, { x: 20, y: 10, z: 20 }] }))
check('the striker is not hit during the 0.4 s', blocked.hits.length === 0 && own.immune > 0, `hits=${blocked.hits.length} immune=${own.immune}`)
own.x = 200
own.z = 200
own.vx = 0
own.vz = 0
stepBludgers(safe.balls, safe.swing, safe.guards, input({ dt: 0.4, riders: [{ x: 0, y: 10, z: -40 }, { x: 20, y: 10, z: 20 }] }))
own.mode = 'live'
own.target = -1
own.x = 0
own.y = 10
own.z = -1.2
own.vx = 0
own.vz = 30
own.quiet = [0, 0]
const later = stepBludgers(safe.balls, safe.swing, safe.guards, input({ dt: 0.05, riders: [rider, { x: 20, y: 10, z: 20 }] }))
check('after 0.4 s that ball can hit the striker', later.hits.length === 1, `hits=${later.hits.length} immune=${own.immune}`)

const flyerState = createFlightState()
flyerState.yaw = 0
flyerState.pitch = 0
flyerState.speed = 28
flyerState.slip = 0
flyerState.vy = 0
applyKnock(flyerState, { x: 0, y: 0, z: 16 })
check('a head-on knock takes 16 m/s off forward speed', Math.abs(flyerState.speed - 12) < 1e-6, `speed=${flyerState.speed}`)
const sideFlyer = createFlightState()
sideFlyer.yaw = 0
sideFlyer.pitch = 0
sideFlyer.speed = 20
sideFlyer.slip = 0
applyKnock(sideFlyer, { x: 16, y: 0, z: 0 })
const right = flightRight(sideFlyer)
check(
  'a sideways knock goes into slip',
  Math.abs(sideFlyer.slip - 16 * right.x) < 1e-6 && Math.abs(sideFlyer.speed - 20) < 1e-6,
  `slip=${sideFlyer.slip} speed=${sideFlyer.speed}`,
)
check('forward at yaw 0 is -Z', flightForward(sideFlyer).z === -1)

const q = createQuaffleState()
q.carried = true
q.score = 10
const follow = createSeatFollow()
follow.seat = 1
follow.carrier = 0
const dropped = dropFromHit(q, follow, 0, { x: 3, y: 1, z: -2 })
check('a hit drops the quaffle with the flyer velocity', dropped && !q.carried && q.vx === 3 && q.vz === -2, `carried=${q.carried}`)
check('the drop does not change seats or the score', follow.seat === 1 && follow.carrier === -1 && q.score === 10, `seat=${follow.seat} carrier=${follow.carrier} score=${q.score}`)
check('the batter does not receive the ball', follow.carrier !== 1)
check('the drop keeps the release lock', q.lock === QUAFFLE.releaseLock)
q.carried = true
follow.carrier = 0
check('a miss on another flyer keeps the quaffle', !dropFromHit(q, follow, 1, { x: 0, y: 0, z: 0 }) && q.carried && follow.carrier === 0)

const held = {
  lookYaw: 1,
  lookPitch: -0.5,
  yaw: 1,
  pitch: -1,
  thrust: 1,
  brake: 0,
  strafe: 0.5,
  lift: -0.25,
  boost: true,
}
const slowed = scaleStick(held, BLUDGER.stickScale)
check('stick scale shrinks look and stick only', slowed.lookYaw === 0.35 && slowed.yaw === 0.35 && slowed.strafe === 0.175 && slowed.thrust === 1 && slowed.boost)

const edge = fresh()
const rim = edge.balls[0]
rim.mode = 'live'
rim.target = -1
rim.x = ARENA.boundX * scale - 0.5
rim.y = 12
rim.z = 0
rim.vx = 80
rim.vy = 0
rim.vz = 0
for (let i = 0; i < 20; i++) stepBludgers(edge.balls, edge.swing, edge.guards, input({ dt: 0.05, riders: [] }))
const outside = Math.hypot(rim.x / (ARENA.boundX * scale), rim.z / (ARENA.boundZ * scale))
check('a driven ball stays inside the flight bowl', outside <= 1 + 1e-6, `e=${outside.toFixed(3)} x=${rim.x.toFixed(1)}`)

const scaled = createBludgers()
const atDefault = scaled[0].x
setWorldScale(WORLD_SCALE_MIN)
rescaleBludgers(scaled, WORLD_SCALE_DEFAULT, WORLD_SCALE_MIN)
check(
  'rescaling the stadium moves the balls with it',
  Math.abs(scaled[0].x - atDefault * (WORLD_SCALE_MIN / WORLD_SCALE_DEFAULT)) < 1e-6,
  `x=${scaled[0].x}`,
)
check(
  'orbit radius follows the new scale',
  Math.abs(orbitRadius() - BLUDGER.orbitRadius * WORLD_SCALE_MIN) < 1e-6,
  `r=${orbitRadius()}`,
)
setWorldScale(WORLD_SCALE_DEFAULT)
rescaleBludgers(scaled, WORLD_SCALE_MIN, WORLD_SCALE_DEFAULT)
check(
  'world scale restores to the default',
  getWorldScale() === WORLD_SCALE_DEFAULT && Math.abs(orbitRadius() - BLUDGER.orbitRadius * WORLD_SCALE_DEFAULT) < 1e-6,
)

if (failed) {
  console.error(`${failed} bludger checks failed`)
  process.exit(1)
}
console.log('bludger checks passed')
