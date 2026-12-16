import { TICK_DT } from '../net/types.ts'
import { ARENA } from './arena.ts'
import { FLIGHT, stepFlight, type FlightCmd, type FlightState } from './flight.ts'
import { hoopMarks, type HoopMark } from './hoop-marks.ts'
import { clamp } from './math.ts'
import { getWorldScale, onWorldScale } from './scale.ts'

/** Quaffle, pass, shot, catch, and hoop numbers from the mechanics note. */
export const QUAFFLE = {
  radius: 0.22,
  /** Local to the broom rig: in front of the chest, clear of the shaft. */
  carry: { x: 0.18, y: -0.05, z: -0.62 },
  carrySpeedDrop: 2,
  catchRadius: 1.15,
  receiveRadius: 1.8,
  gatherRadius: 1.65,
  catchMaxRelSpeed: 22,
  catchNoseRad: (70 * Math.PI) / 180,
  rebound: 0.45,
  passSpeed: 32,
  passCarryScale: 0.35,
  passLeadSeconds: 0.28,
  /** Meters of straight flight before a pass arcs. Grows with the stadium. */
  lobAfter: 40,
  lobSeconds: 0.9,
  lobPitch: 0.26,
  shotMinHold: 0.12,
  /** Sweet spot. Full speed, full loft, and no extra aim error. */
  shotFullHold: 0.45,
  /** Past this, more hold does not add error. Speed stays at the sweet spot. */
  shotOverHold: 0.7,
  shotBase: 24,
  shotAdd: 16,
  /** Radians of upward pitch at the sweet spot. Zero at the minimum hold. */
  shotLoft: 0.16,
  /** Downward acceleration on a shot, so the lofted release arcs. */
  shotDrop: 4.5,
  /** Radians of aim error at the overcharge cap. Zero at the sweet spot. */
  shotOverError: 0.1,
  assistRad: (6 * Math.PI) / 180,
  /** Meters. A hoop farther than this is not pulled. Grows with the stadium. */
  assistRange: 40,
  assistBlend: 0.4,
  goalPoints: 10,
  /** After a goal the ball sits at center and cannot be caught. */
  restartLock: 0.4,
  /** After a throw, the same rider does not instantly catch it. */
  releaseLock: 0.25,
  restart: { x: 0, y: 8, z: 0 },
}

const QUAFFLE_SPATIAL = { lobAfter: 40, assistRange: 40, restartY: 8 }

/** Lob distance, aim-assist range, and the restart height follow the world scale. */
export function applyWorldToQuaffle(): void {
  const s = getWorldScale()
  QUAFFLE.lobAfter = QUAFFLE_SPATIAL.lobAfter * s
  QUAFFLE.assistRange = QUAFFLE_SPATIAL.assistRange * s
  QUAFFLE.restart.x = 0
  QUAFFLE.restart.y = QUAFFLE_SPATIAL.restartY * s
  QUAFFLE.restart.z = 0
}

applyWorldToQuaffle()
onWorldScale(() => applyWorldToQuaffle())

export interface Vec {
  x: number
  y: number
  z: number
}

export interface QuaffleState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  carried: boolean
  /** Seconds the shoot control has been held. */
  charge: number
  travel: number
  /** Seconds into the pass lob. −1 when the ball is not lobbing. */
  lob: number
  passFlight: boolean
  /** Seconds until a catch is allowed. */
  lock: number
  score: number
  /** Seconds of the goal call still on screen. */
  goalFlash: number
  crossing: Vec | null
  releases: number
  releaseKind: 'pass' | 'shot'
  /** Hoop facing of the latest goal. 0 when this ball has not scored. */
  lastFacing: -1 | 0 | 1
  /** Seat that caught the ball, or −1. The match reads this. Solo play ignores it. */
  caughtBy: number
  releaseSpeed: number
  dirX: number
  dirY: number
  dirZ: number
  /** A shot in the air. Passes and drops do not arc. */
  shotFlight: boolean
}

export interface QuaffleInput {
  dt: number
  /** World position of the carry socket this frame. */
  anchor: Vec
  /** Camera forward. Shots and solo passes leave along this. */
  aim: Vec
  /** Flight nose. The catch test compares this to the incoming ball. */
  nose: Vec
  rider: Vec
  riderVel: Vec
  carrierSpeed: number
  pass: boolean
  shootHeld: boolean
  /**
   * Seconds the shoot control was held, measured by the client.
   * Set while the button is down, and on the release that fires.
   * Absent means the caller is accumulating `charge` itself (a bot, or solo).
   */
  shootHold?: number
  /** Unit sample in [0, 1). The server owns this. Tests pin it. */
  shotRand?: () => number
  /** Seat index stored on a successful catch. */
  catcherId?: number
  /** Other riders who may catch this step. They are not integrated. */
  catchers?: readonly QuaffleInput[]
  /** Scales one hoop facing for this step. Missing, or 1, leaves the ring alone. */
  mouth?: (facing: -1 | 1) => number
  /** Server shot block. Runs after the move and before the hoop test. */
  beforeScore?: (q: QuaffleState, prev: Vec) => void
}

export function createQuaffleState(): QuaffleState {
  return {
    x: QUAFFLE.restart.x,
    y: QUAFFLE.restart.y,
    z: QUAFFLE.restart.z,
    vx: 0,
    vy: 0,
    vz: 0,
    carried: false,
    charge: 0,
    travel: 0,
    lob: -1,
    passFlight: false,
    lock: 0,
    score: 0,
    goalFlash: 0,
    crossing: null,
    releases: 0,
    releaseKind: 'shot',
    lastFacing: 0,
    caughtBy: -1,
    releaseSpeed: 0,
    dirX: 0,
    dirY: 0,
    dirZ: -1,
    shotFlight: false,
  }
}

export function length(v: Vec): number {
  return Math.hypot(v.x, v.y, v.z)
}

export function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

export function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

export function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

export function scale(v: Vec, k: number): Vec {
  return { x: v.x * k, y: v.y * k, z: v.z * k }
}

export function normalize(v: Vec): Vec {
  const len = length(v) || 1
  return scale(v, 1 / len)
}

export function cross(a: Vec, b: Vec): Vec {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

export function angleBetween(a: Vec, b: Vec): number {
  const d = clamp(dot(normalize(a), normalize(b)), -1, 1)
  return Math.acos(d)
}

/** Where a pass would lead a teammate. Solo play has no teammate, so the pass uses the camera aim. */
export function passLead(pos: Vec, vel: Vec, seconds = QUAFFLE.passLeadSeconds): Vec {
  return add(pos, scale(vel, seconds))
}

export function passExitSpeed(carrierSpeed: number): number {
  return QUAFFLE.passSpeed + QUAFFLE.passCarryScale * Math.max(0, carrierSpeed)
}

/** Power 0 at the minimum hold, 1 at the sweet spot and after. Null if the hold is too short to shoot. */
export function shotCharge(hold: number): number | null {
  if (hold < QUAFFLE.shotMinHold) return null
  return clamp((hold - QUAFFLE.shotMinHold) / (QUAFFLE.shotFullHold - QUAFFLE.shotMinHold), 0, 1)
}

export function shotExitSpeed(charge: number): number {
  return QUAFFLE.shotBase + QUAFFLE.shotAdd * clamp(charge, 0, 1)
}

/** Extra aim error in radians. Zero through the sweet spot, then it grows until the cap. */
export function shotAimError(hold: number): number {
  if (!(hold > QUAFFLE.shotFullHold)) return 0
  const span = QUAFFLE.shotOverHold - QUAFFLE.shotFullHold
  const over = clamp((Math.min(hold, QUAFFLE.shotOverHold) - QUAFFLE.shotFullHold) / span, 0, 1)
  return QUAFFLE.shotOverError * over
}

/** Fill for the charge bar. 0 at the press, 1 at the overcharge cap. The sweet spot is `shotFullHold / shotOverHold`. */
export function shotMeter(hold: number): number {
  if (!(hold > 0)) return 0
  return clamp(hold / QUAFFLE.shotOverHold, 0, 1)
}

/** Only assist the scoring side of a hoop. Keep the closest angular match. */
function aimedHoop(dir: Vec, origin: Vec, hoops: readonly HoopMark[]): HoopMark | null {
  let best: HoopMark | null = null
  let bestAng = QUAFFLE.assistRad
  for (const hoop of hoops) {
    const to = sub(hoop, origin)
    if (to.z * hoop.facing <= 0 || length(to) > QUAFFLE.assistRange || length(to) < 0.5) continue
    const angle = angleBetween(dir, to)
    if (angle > bestAng) continue
    best = hoop
    bestAng = angle
  }
  return best
}

export function shotDirection(aim: Vec, origin: Vec, hoops: readonly HoopMark[] = hoopMarks()): Vec {
  const dir = normalize(aim)
  const target = aimedHoop(dir, origin, hoops)
  if (!target) return dir
  const best = normalize(sub(target, origin))
  const blend = QUAFFLE.assistBlend
  return normalize({
    x: dir.x * (1 - blend) + best.x * blend,
    y: dir.y * (1 - blend) + best.y * blend,
    z: dir.z * (1 - blend) + best.z * blend,
  })
}

/** Active speed cap while carrying, or null when the rider is not on a capped thrust. */
export function carrySpeedCeiling(cmd: Pick<FlightCmd, 'thrust' | 'brake' | 'boost'>, boostMeter: number): number | null {
  if (cmd.brake > 0.05) return null
  if (cmd.boost && boostMeter > FLIGHT.boostFloor) return FLIGHT.boostMax - QUAFFLE.carrySpeedDrop
  if (cmd.thrust > 0.05) return FLIGHT.maxSpeed - QUAFFLE.carrySpeedDrop
  return null
}

export function applyCarrySpeed(
  state: { speed: number },
  cmd: Pick<FlightCmd, 'thrust' | 'brake' | 'boost'>,
  boostMeter: number,
  coastLimit = 0,
): void {
  const cap = carrySpeedCeiling(cmd, boostMeter)
  if (cap != null) state.speed = Math.min(state.speed, Math.max(cap, coastLimit))
}

/** Keep solo flight, match physics and network prediction on the same carry limits. */
export function stepRiderFlight(state: FlightState, cmd: FlightCmd, dt: number, carrying: boolean): void {
  const meter = state.boost
  // A carrier leaving boost can be nearly 40 m/s over the thrust limit.
  // Decelerate toward it even in a dive, where gravity keeps adding speed.
  const coastLimit = state.speed - FLIGHT.accel * dt
  stepFlight(state, cmd, dt)
  if (carrying) applyCarrySpeed(state, cmd, meter, coastLimit)
}

/** Ball center crossing the hoop plane inside `radius − quaffle radius`, in the scoring direction. */
export function crossesHoop(prev: Vec, next: Vec, hoop: HoopMark, ballRadius = QUAFFLE.radius): boolean {
  const dz = next.z - prev.z
  if (Math.abs(dz) < 1e-8) return false
  if (Math.sign(dz) !== hoop.facing) return false
  const t = (hoop.z - prev.z) / dz
  if (t < 0 || t > 1) return false
  const x = prev.x + (next.x - prev.x) * t
  const y = prev.y + (next.y - prev.y) * t
  return Math.hypot(x - hoop.x, y - hoop.y) <= hoop.r - ballRadius + 1e-6
}

function rotateAround(v: Vec, axis: Vec, ang: number): Vec {
  const c = Math.cos(ang)
  const s = Math.sin(ang)
  const d = dot(axis, v)
  const cr = cross(axis, v)
  return {
    x: v.x * c + cr.x * s + axis.x * d * (1 - c),
    y: v.y * c + cr.y * s + axis.y * d * (1 - c),
    z: v.z * c + cr.z * s + axis.z * d * (1 - c),
  }
}

function pitched(dir: Vec, pitch: number): Vec {
  const axis = cross(dir, { x: 0, y: 1, z: 0 })
  const alen = length(axis)
  if (alen < 1e-6) return dir
  return normalize(rotateAround(dir, scale(axis, 1 / alen), pitch))
}

/** Spin `dir` by `radians` around a random perpendicular. The sample picks the clocking, not the size. */
function deflect(dir: Vec, radians: number, rand: () => number): Vec {
  const hint = Math.abs(dir.y) > 0.92 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }
  let axis = normalize(cross(dir, hint))
  const spin = rand()
  const turns = (Number.isFinite(spin) ? spin : 0) * Math.PI * 2
  axis = rotateAround(axis, dir, turns)
  return normalize(rotateAround(dir, normalize(axis), radians))
}

// The guide shares the launch math but leaves random overcharge spread to the server.
export function shotVelocity(origin: Vec, aim: Vec, hold: number, rand?: () => number): Vec | null {
  const charge = shotCharge(hold)
  if (charge == null) return null
  const target = aimedHoop(normalize(aim), origin, hoopMarks())
  const line = target ? shotDirection(aim, origin, [target]) : normalize(aim)
  let loft = QUAFFLE.shotLoft * charge
  if (target) {
    // Solve the lower ballistic arc at this release position. Quick shots get
    // limited lift, while a well timed hold can reach the far hoop.
    const delta = sub(target, origin)
    const range = Math.hypot(delta.x, delta.z)
    const speed = shotExitSpeed(charge)
    const g = QUAFFLE.shotDrop
    const v2 = speed * speed
    const disc = v2 * v2 - g * (g * range * range + 2 * delta.y * v2)
    if (disc > 0 && range > 0.01) {
      const elevation = Math.atan2(v2 - Math.sqrt(disc), g * range)
      const correction = elevation - Math.atan2(delta.y, range) + g * TICK_DT / (2 * speed)
      loft = clamp(correction, 0, 0.045 + 0.32 * charge)
    }
  }
  let dir = pitched(line, loft)
  const error = shotAimError(hold)
  if (rand && error > 1e-8) dir = deflect(dir, error, rand)
  return scale(dir, shotExitSpeed(charge))
}

function launch(q: QuaffleState, input: QuaffleInput, kind: 'pass' | 'shot', hold: number): void {
  let dir = normalize(input.aim)
  let speed: number
  if (kind === 'shot') {
    const velocity = shotVelocity(q, dir, hold, input.shotRand ?? Math.random)
    if (!velocity) return
    speed = length(velocity)
    dir = normalize(velocity)
  } else {
    speed = passExitSpeed(input.carrierSpeed)
  }
  q.carried = false
  q.charge = 0
  q.travel = 0
  q.lob = -1
  q.releases++
  q.releaseKind = kind
  q.passFlight = kind === 'pass'
  q.shotFlight = kind === 'shot'
  q.releaseSpeed = speed
  q.dirX = dir.x
  q.dirY = dir.y
  q.dirZ = dir.z
  q.vx = dir.x * speed
  q.vy = dir.y * speed
  q.vz = dir.z * speed
  q.lock = QUAFFLE.releaseLock
  q.caughtBy = -1
}

function contain(q: QuaffleState): void {
  const s = getWorldScale()
  const maxY = ARENA.maxY * s
  const boundX = ARENA.boundX * s
  const boundZ = ARENA.boundZ * s
  if (q.y < QUAFFLE.radius) {
    q.y = QUAFFLE.radius
    if (q.vy < 0) q.vy *= -0.25
  }
  if (q.y > maxY) {
    q.y = maxY
    if (q.vy > 0) q.vy = 0
  }
  const e = Math.hypot(q.x / boundX, q.z / boundZ)
  if (e > 1) {
    q.x /= e
    q.z /= e
    const nx = q.x / (boundX * boundX)
    const nz = q.z / (boundZ * boundZ)
    const nlen = Math.hypot(nx, nz) || 1
    const inx = nx / nlen
    const inz = nz / nlen
    const outward = q.vx * inx + q.vz * inz
    if (outward > 0) {
      q.vx -= outward * inx
      q.vz -= outward * inz
    }
  }
}

function integrate(q: QuaffleState, dt: number): void {
  if (q.shotFlight) q.vy -= QUAFFLE.shotDrop * dt
  const speed = Math.hypot(q.vx, q.vy, q.vz)
  if (q.passFlight && q.lob < 0 && q.travel >= QUAFFLE.lobAfter && speed > 0.1) q.lob = 0
  if (q.lob >= 0) {
    q.lob += dt
    const u = clamp(q.lob / QUAFFLE.lobSeconds, 0, 1)
    const dir = pitched({ x: q.dirX, y: q.dirY, z: q.dirZ }, Math.sin(Math.PI * u) * QUAFFLE.lobPitch)
    q.vx = dir.x * q.releaseSpeed
    q.vy = dir.y * q.releaseSpeed
    q.vz = dir.z * q.releaseSpeed
    if (q.lob >= QUAFFLE.lobSeconds) {
      q.lob = -1
      q.passFlight = false
    }
  }
  q.x += q.vx * dt
  q.y += q.vy * dt
  q.z += q.vz * dt
  q.travel += Math.hypot(q.vx, q.vy, q.vz) * dt
  contain(q)
}

function award(q: QuaffleState, facing: -1 | 1): void {
  q.score += QUAFFLE.goalPoints
  q.lastFacing = facing
  q.goalFlash = 1.35
  q.carried = false
  q.caughtBy = -1
  q.charge = 0
  q.passFlight = false
  q.shotFlight = false
  q.lob = -1
  q.travel = 0
  q.vx = 0
  q.vy = 0
  q.vz = 0
  q.x = QUAFFLE.restart.x
  q.y = QUAFFLE.restart.y
  q.z = QUAFFLE.restart.z
  q.lock = QUAFFLE.restartLock
}

function closestOnSegment(a: Vec, b: Vec, p: Vec): { point: Vec; dist: number } {
  const ab = sub(b, a)
  const len2 = dot(ab, ab)
  let t = 0
  if (len2 > 1e-12) t = clamp(dot(sub(p, a), ab) / len2, 0, 1)
  const point = add(a, scale(ab, t))
  return { point, dist: length(sub(p, point)) }
}

function tryCatch(q: QuaffleState, prev: Vec, input: QuaffleInput): void {
  if (q.lock > 0) return
  const next = { x: q.x, y: q.y, z: q.z }
  const approach = closestOnSegment(prev, next, input.rider)
  if (approach.dist > QUAFFLE.gatherRadius) return
  const vel = { x: q.vx, y: q.vy, z: q.vz }
  const relSpeed = length(sub(vel, input.riderVel))
  let incoming = sub(input.riderVel, vel)
  if (length(incoming) < 0.05) incoming = input.nose
  incoming = normalize(incoming)
  const noseAngle = angleBetween(input.nose, incoming)
  // Give a facing rider a small reach on a slow loose ball. Never pull a
  // shot out of the air or let the extra reach cause a rebound.
  const toward = dot(sub(prev, input.rider), input.nose)
  const gather = !q.shotFlight && !q.passFlight && length(vel) < 10 && toward >= -0.1 &&
    noseAngle < Math.PI / 4 && relSpeed < FLIGHT.cruise + 4
  const contact = approach.dist <= QUAFFLE.catchRadius
  if (!contact && !gather) return
  if (gather || (relSpeed < QUAFFLE.catchMaxRelSpeed && noseAngle <= QUAFFLE.catchNoseRad + 1e-6)) {
    q.carried = true
    q.caughtBy = input.catcherId ?? -1
    q.passFlight = false
    q.shotFlight = false
    q.lob = -1
    q.charge = 0
    q.vx = 0
    q.vy = 0
    q.vz = 0
    return
  }
  let n = sub(approach.point, input.rider)
  if (length(n) < 1e-4) n = { x: incoming.x, y: incoming.y, z: incoming.z }
  n = normalize(n)
  const vn = dot(vel, n)
  if (vn < 0) {
    const bounce = (1 + QUAFFLE.rebound) * vn
    q.vx -= n.x * bounce
    q.vy -= n.y * bounce
    q.vz -= n.z * bounce
  }
  const away = sub(next, input.rider)
  const dist = length(away)
  if (dist < QUAFFLE.catchRadius && dist > 1e-4) {
    const k = QUAFFLE.catchRadius / dist
    q.x = input.rider.x + away.x * k
    q.y = input.rider.y + away.y * k
    q.z = input.rider.z + away.z * k
  }
}

/** One quaffle step. Mutates `q`. Scoring and catching do not use WebGL. */
export function stepQuaffle(q: QuaffleState, input: QuaffleInput): void {
  const prev = { x: q.x, y: q.y, z: q.z }
  q.lock = Math.max(0, q.lock - input.dt)
  q.goalFlash = Math.max(0, q.goalFlash - input.dt)

  if (q.carried) {
    q.x = input.anchor.x
    q.y = input.anchor.y
    q.z = input.anchor.z
    q.vx = input.riderVel.x
    q.vy = input.riderVel.y
    q.vz = input.riderVel.z
    if (input.pass) launch(q, input, 'pass', 0)
    else if (input.shootHeld) {
      if (input.shootHold != null) q.charge = Math.min(QUAFFLE.shotOverHold, Math.max(0, input.shootHold))
      else q.charge += input.dt
    } else if (input.shootHold != null && input.shootHold > 0) {
      const hold = input.shootHold
      q.charge = 0
      launch(q, input, 'shot', hold)
    } else if (q.charge > 0) {
      const hold = q.charge
      q.charge = 0
      launch(q, input, 'shot', hold)
    }
  }

  if (!q.carried) integrate(q, input.dt)
  if (!q.carried && input.beforeScore) input.beforeScore(q, prev)

  for (const hoop of hoopMarks()) {
    const scale = input.mouth?.(hoop.facing) ?? 1
    const mark = scale === 1 ? hoop : { ...hoop, r: hoop.r * scale }
    if (crossesHoop(prev, q, mark)) {
      const t = (hoop.z - prev.z) / (q.z - prev.z)
      q.crossing = { x: prev.x + t * (q.x - prev.x), y: prev.y + t * (q.y - prev.y), z: hoop.z }
      award(q, hoop.facing)
      return
    }
  }
  if (!q.carried) tryCatch(q, prev, input)
  if (!q.carried && input.catchers) {
    for (const other of input.catchers) {
      if (q.carried) break
      tryCatch(q, prev, other)
    }
  }
}
