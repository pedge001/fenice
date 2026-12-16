import type { FlightCmd } from '../game/flight.ts'
import type { ActionCmd } from '../game/input.ts'
import type { AiLevel, ClientMessage, ServerMessage } from './types.ts'

export interface RoomHandlers {
  onWelcome: (msg: Extract<ServerMessage, { t: 'welcome' }>) => void
  onRoom: (msg: Extract<ServerMessage, { t: 'room' }>) => void
  onSeat: (msg: Extract<ServerMessage, { t: 'seat' }>) => void
  onState: (msg: Extract<ServerMessage, { t: 'state' }>) => void
  onLeft: () => void
  onError: (reason: string) => void
  onClose: () => void
}

/** Browser socket for the room on this same origin. Inputs are commands, not poses. */
export class RoomSession {
  private ws: WebSocket | null = null
  private queue: ClientMessage[] = []
  private inRoom = false

  constructor(private readonly handlers: RoomHandlers) {}

  create(): void {
    this.ensure()
    this.enqueue({ t: 'create' })
  }

  join(code: string): void {
    this.ensure()
    this.enqueue({ t: 'join', code })
  }

  pick(team: 0 | 1, role: 'field' | 'seeker'): void {
    this.ensure()
    this.enqueue({ t: 'pick', team, role })
  }

  /** Ask the server to fly empty seats at this level. The server may refuse once the match is live. */
  setLevel(level: AiLevel): void {
    this.ensure()
    this.enqueue({ t: 'level', level })
  }

  start(): void {
    this.ensure()
    this.enqueue({ t: 'start' })
  }

  rematch(): void {
    if (!this.inRoom) return
    this.enqueue({ t: 'rematch' })
  }

  leave(): void {
    if (!this.inRoom) return
    this.enqueue({ t: 'leave' })
  }

  sendInput(cmd: FlightCmd, seq: number, action?: ActionCmd): void {
    if (!this.inRoom || !this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const msg: ClientMessage = {
      t: 'input',
      seq,
      lookYaw: cmd.lookYaw,
      lookPitch: cmd.lookPitch,
      yaw: cmd.yaw,
      pitch: cmd.pitch,
      thrust: cmd.thrust,
      brake: cmd.brake,
      strafe: cmd.strafe,
      lift: cmd.lift,
      boost: cmd.boost,
      pass: action?.pass === true,
      shoot: action?.shootHeld === true,
      bat: action?.bat === true,
      hold: action?.shootHold ?? 0,
      aimX: action?.aim?.x ?? 0,
      aimY: action?.aim?.y ?? 0,
      aimZ: action?.aim?.z ?? 0,
      tackle: action?.tackle === true,
      defend: action?.defend === true,
    }
    this.ws.send(JSON.stringify(msg))
  }

  private ensure(): void {
    const ws = this.ws
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const next = new WebSocket(`${proto}//${location.host}/ws`)
    this.ws = next
    const timer = window.setTimeout(() => {
      if (next.readyState === WebSocket.CONNECTING) next.close()
    }, 10000)
    next.addEventListener('open', () => {
      clearTimeout(timer)
      if (this.ws !== next) return
      const pending = this.queue
      this.queue = []
      for (const msg of pending) next.send(JSON.stringify(msg))
    })
    next.addEventListener('message', (ev) => {
      if (this.ws === next) this.take(String(ev.data))
    })
    next.addEventListener('close', () => {
      clearTimeout(timer)
      if (this.ws !== next) return
      this.ws = null
      this.inRoom = false
      this.queue = []
      this.handlers.onClose()
    })
  }

  private enqueue(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg))
      return
    }
    this.queue.push(msg)
  }

  private take(raw: string): void {
    let msg: ServerMessage
    try {
      msg = JSON.parse(raw) as ServerMessage
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object' || !('t' in msg)) return
    if (msg.t === 'welcome') {
      this.inRoom = true
      this.handlers.onWelcome(msg)
      return
    }
    if (msg.t === 'room') {
      this.handlers.onRoom(msg)
      return
    }
    if (msg.t === 'seat') {
      this.handlers.onSeat(msg)
      return
    }
    if (msg.t === 'state') {
      this.handlers.onState(msg)
      return
    }
    if (msg.t === 'left') {
      this.inRoom = false
      this.handlers.onLeft()
      return
    }
    if (msg.t === 'error') this.handlers.onError(msg.reason)
  }
}
