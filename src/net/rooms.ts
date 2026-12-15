import { boostPadSnapshots, createBoostPads, stepBoostPads, type BoostPad } from '../game/boost-pads.ts'
import { AI_DEFAULT, isAiLevel } from '../game/ai.ts'
import { MatchSim } from '../game/match.ts'
import { planBySeat, planFor, type SeatJob, type TeamId } from '../game/match-plan.ts'
import { clamp } from '../game/math.ts'
import { createFlightState, stepFlight, type FlightCmd, type FlightState } from '../game/flight.ts'
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  SEAT_COUNT,
  TICK_DT,
  type BoostPadSnapshot,
  type AiLevel,
  type InputMessage,
  type MatchSnapshot,
  type RiderSnapshot,
  type SeatInfo,
} from './types.ts'

/** Beside the solo spawn, in meters. The stadium scale is unchanged. */
const SEAT_SHIFT: ReadonlyArray<{ x: number; z: number }> = [
  { x: 0, z: 0 },
  { x: 5, z: 0 },
  { x: 0, z: 5 },
  { x: 5, z: 5 },
]

export interface RoomJoin {
  playerId: string
  code: string
  seat: number
  seats: SeatInfo[]
  level: AiLevel
}

export type JoinResult = { ok: true; room: RoomJoin } | { ok: false; reason: 'unknown' | 'full' | 'busy' }

export type MatchResult =
  | { ok: true; code: string; seats: SeatInfo[] }
  | { ok: false; reason: 'unknown' | 'taken' | 'closed' }

interface Queued {
  seq: number
  cmd: FlightCmd
  pass: boolean
  shoot: boolean
  bat: boolean
  hold: number | null
  aim: { x: number; y: number; z: number } | null
  tackle: boolean
  defend: boolean
}

interface Rider {
  id: string
  seat: number
  state: FlightState
  seq: number
  queue: Queued[]
  bot: boolean
  last: FlightCmd
  /** Defend is a hold. A quiet tick keeps the last one instead of releasing it. */
  lastDefend: boolean
}

interface Room {
  code: string
  riders: Rider[]
  tick: number
  match: MatchSim | null
  pads: BoostPad[]
  level: AiLevel
}

function restCmd(): FlightCmd {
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

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** The client reports a hold. It does not report a velocity. */
function readHold(raw: Partial<InputMessage>): number | null {
  if (typeof raw.hold !== 'number' || !Number.isFinite(raw.hold)) return null
  return clamp(raw.hold, 0, 2)
}

function readAim(raw: Partial<InputMessage>): { x: number; y: number; z: number } | null {
  const aim = { x: finite(raw.aimX), y: finite(raw.aimY), z: finite(raw.aimZ) }
  if (Math.hypot(aim.x, aim.y, aim.z) < 1e-4) return null
  return aim
}

/** Commands only. Position fields on the object are ignored. */
export function clampCommand(raw: Partial<InputMessage> | FlightCmd): FlightCmd {
  return {
    lookYaw: clamp(finite(raw.lookYaw), -0.5, 0.5),
    lookPitch: clamp(finite(raw.lookPitch), -0.5, 0.5),
    yaw: clamp(finite(raw.yaw), -1, 1),
    pitch: clamp(finite(raw.pitch), -1, 1),
    thrust: clamp(finite(raw.thrust), 0, 1),
    brake: clamp(finite(raw.brake), 0, 1),
    strafe: clamp(finite(raw.strafe), -1, 1),
    lift: clamp(finite(raw.lift), -1, 1),
    boost: raw.boost === true,
  }
}

export function spawnForSeat(seat: number): FlightState {
  const state = createFlightState()
  const shift = SEAT_SHIFT[seat] ?? SEAT_SHIFT[0]
  state.x += shift.x
  state.z += shift.z
  return state
}

export function normalizeCode(raw: string): string | null {
  const code = raw.trim().toUpperCase()
  if (code.length !== CODE_LENGTH) return null
  for (const ch of code) {
    if (!CODE_ALPHABET.includes(ch)) return null
  }
  return code
}

function snapshot(rider: Rider): RiderSnapshot {
  const s = rider.state
  return {
    id: rider.id,
    seat: rider.seat,
    seq: rider.seq,
    x: s.x,
    y: s.y,
    z: s.z,
    yaw: s.yaw,
    pitch: s.pitch,
    roll: s.roll,
    speed: s.speed,
    slip: s.slip,
    boost: s.boost,
    vy: s.vy,
    stall: s.stall,
    scrape: s.scrape,
  }
}

export interface RoomState {
  code: string
  tick: number
  riders: RiderSnapshot[]
  match: MatchSnapshot | null
  pads: BoostPadSnapshot[]
}

/**
 * In-memory rooms on one process. The hub is the only writer of membership and poses.
 * `tick` applies at most one queued command per rider, with the fixed 30 Hz step.
 */
export class RoomHub {
  private readonly rooms = new Map<string, Room>()
  private readonly byPlayer = new Map<string, string>()
  private nextId = 0

  create(playerId?: string): JoinResult {
    if (playerId && this.byPlayer.has(playerId)) return { ok: false, reason: 'busy' }
    const id = playerId ?? this.mint()
    const code = this.mintCode()
    const rider = this.makeRider(id, 0)
    this.rooms.set(code, { code, riders: [rider], tick: 0, match: null, pads: createBoostPads(), level: AI_DEFAULT })
    this.byPlayer.set(id, code)
    return { ok: true, room: this.view(id, code) }
  }

  join(codeRaw: string, playerId?: string): JoinResult {
    if (playerId && this.byPlayer.has(playerId)) return { ok: false, reason: 'busy' }
    const code = normalizeCode(codeRaw)
    if (!code) return { ok: false, reason: 'unknown' }
    const room = this.rooms.get(code)
    if (!room) return { ok: false, reason: 'unknown' }
    if (room.riders.length >= SEAT_COUNT) return { ok: false, reason: 'full' }
    const seat = this.freeSeat(room)
    if (seat < 0) return { ok: false, reason: 'full' }
    const id = playerId ?? this.mint()
    room.riders.push(this.makeRider(id, seat))
    this.byPlayer.set(id, code)
    return { ok: true, room: this.view(id, code) }
  }

  /**
   * Take a side and a seat before the match starts.
   * Ember defends south. Indigo defends north. Seeker chases the snitch the whole match.
   */
  pick(playerId: string, team: TeamId, role: SeatJob): MatchResult {
    if (team !== 0 && team !== 1) return { ok: false, reason: 'unknown' }
    if (role !== 'field' && role !== 'seeker') return { ok: false, reason: 'unknown' }
    const located = this.roomOf(playerId)
    if (!located) return { ok: false, reason: 'unknown' }
    const { code, room } = located
    if (room.match) return { ok: false, reason: 'closed' }
    const plan = planFor(team, role)
    if (!plan) return { ok: false, reason: 'unknown' }
    const taken = room.riders.find((rider) => rider.seat === plan.seat && rider.id !== playerId)
    if (taken) return { ok: false, reason: 'taken' }
    const rider = room.riders.find((item) => item.id === playerId)
    if (!rider) return { ok: false, reason: 'unknown' }
    rider.seat = plan.seat
    Object.assign(rider.state, spawnForSeat(plan.seat))
    return { ok: true, code, seats: this.seatList(room) }
  }

  /**
   * Set the level for every empty seat. Locked while a match is in progress.
   * The server flies the seats. A client cannot apply the level itself.
   */
  setLevel(playerId: string, level: AiLevel): MatchResult {
    if (!isAiLevel(level)) return { ok: false, reason: 'unknown' }
    const located = this.roomOf(playerId)
    if (!located) return { ok: false, reason: 'unknown' }
    const { code, room } = located
    if (room.match && room.match.phase !== 'over') return { ok: false, reason: 'closed' }
    room.level = level
    return { ok: true, code, seats: this.seatList(room) }
  }

  /** The level empty seats will use, or null when the code is not a live room. */
  aiLevel(code: string): AiLevel | null {
    const normalized = normalizeCode(code) ?? (this.rooms.has(code) ? code : null)
    if (!normalized) return null
    return this.rooms.get(normalized)?.level ?? null
  }

  /** The level the running match was given, or null before the countdown. */
  matchLevel(playerId: string): AiLevel | null {
    return this.roomOf(playerId)?.room.match?.level ?? null
  }

  /** Fill every empty seat with one AI and start the countdown. The server owns the match. */
  start(playerId: string): MatchResult {
    const located = this.roomOf(playerId)
    if (!located) return { ok: false, reason: 'unknown' }
    const { code, room } = located
    if (room.match) return { ok: false, reason: 'closed' }
    for (let seat = 0; seat < SEAT_COUNT; seat++) {
      if (!room.riders.some((rider) => rider.seat === seat)) room.riders.push(this.makeBot(seat))
    }
    room.pads = createBoostPads()
    const built = this.bindMatch(room)
    if (!built) return { ok: false, reason: 'closed' }
    room.match = built
    return { ok: true, code, seats: this.seatList(room) }
  }

  /** Same room, same seats, a new countdown. */
  rematch(playerId: string): MatchResult {
    const located = this.roomOf(playerId)
    if (!located) return { ok: false, reason: 'unknown' }
    const { code, room } = located
    if (!room.match) return { ok: false, reason: 'closed' }
    room.pads = createBoostPads()
    const built = this.bindMatch(room)
    if (!built) return { ok: false, reason: 'closed' }
    room.match = built
    return { ok: true, code, seats: this.seatList(room) }
  }

  matchOf(playerId: string): MatchSnapshot | null {
    return this.roomOf(playerId)?.room.match?.view() ?? null
  }

  /** Drops the flyer. The room stays until its last human seat is empty. An empty match seat becomes one AI. */
  leave(playerId: string): { code: string; seats: SeatInfo[] } | null {
    const code = this.byPlayer.get(playerId)
    if (!code) return null
    const room = this.rooms.get(code)
    this.byPlayer.delete(playerId)
    if (!room) return null
    if (room.match) {
      const rider = room.riders.find((item) => item.id === playerId)
      if (rider) {
        rider.bot = true
        rider.id = `ai${rider.seat}`
        rider.queue = []
        room.match.setBot(rider.seat, true)
      }
      if (!room.riders.some((item) => !item.bot)) {
        this.rooms.delete(code)
        return { code, seats: [] }
      }
      return { code, seats: this.seatList(room) }
    }
    room.riders = room.riders.filter((rider) => rider.id !== playerId)
    if (room.riders.length === 0) {
      this.rooms.delete(code)
      return { code, seats: [] }
    }
    return { code, seats: this.seatList(room) }
  }

  pushInput(playerId: string, raw: Partial<InputMessage>): void {
    const rider = this.rider(playerId)
    if (!rider) return
    if (typeof raw.seq !== 'number' || !Number.isInteger(raw.seq)) return
    const maxQueued = rider.queue.reduce((max, item) => Math.max(max, item.seq), rider.seq)
    if (raw.seq <= maxQueued) return
    if (rider.queue.length >= 8) rider.queue.shift()
    rider.queue.push({
      seq: raw.seq,
      cmd: clampCommand(raw),
      pass: raw.pass === true,
      shoot: raw.shoot === true,
      bat: raw.bat === true,
      hold: readHold(raw),
      aim: readAim(raw),
      tackle: raw.tackle === true,
      defend: raw.defend === true,
    })
  }

  pose(playerId: string): RiderSnapshot | null {
    const rider = this.rider(playerId)
    return rider ? snapshot(rider) : null
  }

  seats(code: string): SeatInfo[] | null {
    const normalized = normalizeCode(code) ?? (this.rooms.has(code) ? code : null)
    if (!normalized) return null
    const room = this.rooms.get(normalized)
    return room ? this.seatList(room) : null
  }

  codeOf(playerId: string): string | null {
    return this.byPlayer.get(playerId) ?? null
  }

  /** One 30 Hz step for every occupied room. Broadcast the result; do not trust a client pose. */
  tick(): RoomState[] {
    const out: RoomState[] = []
    for (const room of this.rooms.values()) {
      room.tick += 1
      if (room.match) {
        for (const rider of room.riders) {
          if (rider.bot) continue
          const next = rider.queue.shift()
          if (next) {
            rider.last = next.cmd
            rider.seq = next.seq
            rider.lastDefend = next.defend
            room.match.hold(rider.seat, next.cmd, {
              pass: next.pass,
              shoot: next.shoot,
              bat: next.bat,
              hold: next.hold,
              aim: next.aim,
              tackle: next.tackle,
              defend: next.defend,
            })
          } else {
            room.match.hold(rider.seat, rider.last, { repeat: true, defend: rider.lastDefend })
          }
        }
        room.match.pads = room.pads
        room.match.tick(TICK_DT)
      } else {
        for (const rider of room.riders) {
          const next = rider.queue.shift()
          if (!next) continue
          stepFlight(rider.state, next.cmd, TICK_DT)
          rider.seq = next.seq
          rider.last = next.cmd
        }
      }
      stepBoostPads(
        room.pads,
        room.riders.map((rider) => rider.state),
        TICK_DT,
      )
      out.push({
        code: room.code,
        tick: room.tick,
        riders: room.riders.map(snapshot),
        match: room.match ? room.match.view() : null,
        pads: boostPadSnapshots(room.pads),
      })
    }
    return out
  }

  private view(playerId: string, code: string): RoomJoin {
    const room = this.rooms.get(code)
    const rider = room?.riders.find((item) => item.id === playerId)
    return {
      playerId,
      code,
      seat: rider?.seat ?? 0,
      seats: room ? this.seatList(room) : [],
      level: room?.level ?? AI_DEFAULT,
    }
  }

  private seatList(room: Room): SeatInfo[] {
    return room.riders
      .map((rider) => {
        const plan = planBySeat(rider.seat)
        return { seat: rider.seat, id: rider.id, team: plan.team, role: plan.role, bot: rider.bot }
      })
      .sort((a, b) => a.seat - b.seat)
  }

  private freeSeat(room: Room): number {
    const taken = new Set(room.riders.map((rider) => rider.seat))
    for (let seat = 0; seat < SEAT_COUNT; seat++) {
      if (!taken.has(seat)) return seat
    }
    return -1
  }

  private makeRider(id: string, seat: number): Rider {
    return { id, seat, state: spawnForSeat(seat), seq: 0, queue: [], bot: false, last: restCmd(), lastDefend: false }
  }

  private makeBot(seat: number): Rider {
    const rider = this.makeRider(`ai${seat}`, seat)
    rider.bot = true
    return rider
  }

  private roomOf(playerId: string): { code: string; room: Room } | null {
    const code = this.byPlayer.get(playerId)
    if (!code) return null
    const room = this.rooms.get(code)
    return room ? { code, room } : null
  }

  private bindMatch(room: Room): MatchSim | null {
    const states: FlightState[] = []
    const bots: boolean[] = []
    for (let seat = 0; seat < SEAT_COUNT; seat++) {
      const rider = room.riders.find((item) => item.seat === seat)
      if (!rider) return null
      states.push(rider.state)
      bots.push(rider.bot)
    }
    return new MatchSim(states, bots, room.level)
  }

  private rider(playerId: string): Rider | null {
    const code = this.byPlayer.get(playerId)
    if (!code) return null
    return this.rooms.get(code)?.riders.find((item) => item.id === playerId) ?? null
  }

  private mint(): string {
    this.nextId += 1
    return `f${this.nextId.toString(36)}`
  }

  private mintCode(): string {
    for (let attempt = 0; attempt < 64; attempt++) {
      let code = ''
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
      }
      if (!this.rooms.has(code)) return code
    }
    throw new Error('room codes exhausted')
  }
}
