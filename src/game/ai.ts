import { ARENA } from './arena.ts'
import { BLUDGER, batConnects } from './bludger.ts'
import { flightForward, type FlightCmd, type FlightState } from './flight.ts'
import { clamp } from './math.ts'
import { getWorldScale } from './scale.ts'
import type { TeamId, SeatJob } from './match-plan.ts'

export interface BotRead {
  seat: number
  team: TeamId
  role: SeatJob
  elapsed: number
  self: FlightState
  riders: readonly FlightState[]
  carrier: number
  quaffle: { x: number; y: number; z: number }
  bludgers: readonly { x: number; y: number; z: number }[]
  snitch: { x: number; y: number; z: number; live: boolean } | null
  shootLeft: number
}

export interface BotAct {
  cmd: FlightCmd
  pass: boolean
  shoot: boolean
  bat: boolean
  /** Seconds of shoot still to hold after this decision. */
  shootLeft: number
}

function idle(): FlightCmd {
  return {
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
}

function steer(
  state: FlightState,
  target: { x: number; y: number; z: number },
  opts: { thrust?: boolean; brake?: boolean; boost?: boolean },
): FlightCmd {
  const dx = target.x - state.x
  const dy = target.y - state.y
  const dz = target.z - state.z
  const desiredYaw = Math.atan2(dx, -dz)
  const horiz = Math.hypot(dx, dz) || 1
  const desiredPitch = clamp(Math.atan2(dy, horiz), -0.7, 0.7)
  const yawErr = Math.atan2(Math.sin(desiredYaw - state.yaw), Math.cos(desiredYaw - state.yaw))
  const pitchErr = desiredPitch - state.pitch
  const cmd = idle()
  cmd.yaw = clamp(yawErr / 0.5, -1, 1)
  cmd.pitch = clamp(pitchErr / 0.4, -1, 1)
  cmd.thrust = opts.thrust ? 1 : 0
  cmd.brake = opts.brake ? 1 : 0
  cmd.boost = opts.boost === true
  return cmd
}

function dist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function teammateSeat(seat: number): number {
  return seat ^ 1
}

function attackHoop(team: TeamId): { x: number; y: number; z: number } {
  const s = getWorldScale()
  const z = team === 0 ? -(ARENA.hoopZ + 1.2) * s : (ARENA.hoopZ + 1.2) * s
  return { x: 0, y: 14.6 * s, z }
}

/** One held command. The match calls this at 10 Hz and keeps the result between calls. */
export function botCommand(read: BotRead): BotAct {
  const self = read.self
  const mate = read.riders[teammateSeat(read.seat)]
  const enemies = read.riders.filter((_, index) => (index < 2 ? 0 : 1) !== read.team)
  const nearestEnemy = enemies.reduce((best, rider) => (dist(self, rider) < dist(self, best) ? rider : best))
  const hoop = attackHoop(read.team)
  const toHoop = dist(self, hoop)
  const far = toHoop > 36

  if (read.role === 'special' && read.elapsed >= 60 && read.snitch?.live) {
    const mote = read.snitch
    const gap = dist(self, mote)
    const boost = gap > 14 && self.boost >= 0.4
    return { cmd: steer(self, mote, { thrust: gap > 20, boost }), pass: false, shoot: false, bat: false, shootLeft: 0 }
  }

  if (read.role === 'special') {
    let ball = read.bludgers[0]
    let best = dist(self, ball)
    for (const other of read.bludgers) {
      const d = dist(self, other)
      if (d < best) {
        best = d
        ball = other
      }
    }
    const nose = flightForward(self)
    const bat = best < BLUDGER.reach + BLUDGER.radius + 0.4 && batConnects(nose, self, ball)
    const target = best < 12 * getWorldScale() ? ball : nearestEnemy
    return {
      cmd: steer(self, target, { thrust: dist(self, target) > 16 }),
      pass: false,
      shoot: false,
      bat,
      shootLeft: 0,
    }
  }

  if (read.carrier === read.seat) {
    const enemyNear = nearestEnemy && dist(self, nearestEnemy) < 6
    const aimPoint = enemyNear
      ? { x: hoop.x + Math.cos(self.yaw) * 12, y: hoop.y, z: hoop.z }
      : hoop
    const shootRange = 28 * getWorldScale()
    if (read.shootLeft > 0) {
      const left = read.shootLeft - 0.1
      return {
        cmd: steer(self, aimPoint, { thrust: false }),
        pass: false,
        shoot: left > 0,
        bat: false,
        shootLeft: Math.max(0, left),
      }
    }
    const startShot = toHoop < shootRange && !enemyNear
    const pass = !startShot && mate && dist(self, mate) > 8 && nearestEnemy && dist(mate, nearestEnemy) > 4
    return {
      cmd: steer(self, aimPoint, { thrust: far }),
      pass: pass === true,
      shoot: startShot,
      bat: false,
      shootLeft: startShot ? 0.3 : 0,
    }
  }

  if (read.carrier < 0) {
    return {
      cmd: steer(self, read.quaffle, { thrust: dist(self, read.quaffle) > 18 }),
      pass: false,
      shoot: false,
      bat: false,
      shootLeft: 0,
    }
  }

  if (read.carrier === teammateSeat(read.seat) && mate) {
    const nose = flightForward(mate)
    const beside = {
      x: mate.x + nose.x * 10 - Math.cos(mate.yaw) * 6,
      y: mate.y,
      z: mate.z + nose.z * 10 - Math.sin(mate.yaw) * 6,
    }
    return {
      cmd: steer(self, beside, { thrust: dist(self, beside) > 14 }),
      pass: false,
      shoot: false,
      bat: false,
      shootLeft: 0,
    }
  }

  const carrier = read.riders[read.carrier]
  const nose = carrier ? flightForward(carrier) : { x: 0, y: 0, z: -1 }
  const tail = carrier
    ? { x: carrier.x - nose.x * 4, y: carrier.y, z: carrier.z - nose.z * 4 }
    : hoop
  return {
    cmd: steer(self, tail, { thrust: dist(self, tail) > 10 }),
    pass: false,
    shoot: false,
    bat: false,
    shootLeft: 0,
  }
}
