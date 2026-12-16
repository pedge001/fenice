import { FLIGHT, type FlightCmd } from './flight.ts'
import { clamp } from './math.ts'

const TURN_SECONDS = 0.5

function easedTurn(seconds: number): number {
  const t = clamp(seconds / TURN_SECONDS, 0, 1)
  return Math.PI * t * t * (3 - 2 * t)
}

/** Shape human input before recording or sending it. The server, ghosts and
 * prediction all receive ordinary bounded flight commands. */
export class Steering {
  private elapsed = TURN_SECONDS
  private side = 1

  turn(left: boolean): void {
    if (this.elapsed < TURN_SECONDS) return
    this.side = left ? -1 : 1
    this.elapsed = 0
  }

  cancel(): void {
    this.elapsed = TURN_SECONDS
  }

  sample(cmd: FlightCmd, speed: number, dt: number, consume: boolean): FlightCmd {
    const low = clamp(1 - Math.abs(speed) / FLIGHT.cruise, 0, 1)
    const fast = clamp((Math.abs(speed) - FLIGHT.maxSpeed) / Math.max(1, FLIGHT.boostMax - FLIGHT.maxSpeed), 0, 1)
    const gain = 1 + 0.32 * low - 0.13 * fast
    // Keep small pointer corrections close to 1:1 even at a standstill.
    const pointer = 1 + (gain - 1) * Math.min(1, Math.abs(cmd.lookYaw) / Math.max(0.1, 4 * dt))
    const yaw = cmd.yaw * Math.min(1, gain)
    let lookYaw = cmd.lookYaw * pointer + cmd.yaw * Math.max(0, gain - 1) * FLIGHT.yawRate * dt
    if (this.elapsed < TURN_SECONDS) {
      if (cmd.yaw || Math.abs(cmd.lookYaw) > 0.025) {
        if (consume) this.cancel()
      } else {
        const next = this.elapsed + dt >= TURN_SECONDS - 1e-9 ? TURN_SECONDS : this.elapsed + dt
        lookYaw = this.side * (easedTurn(next) - easedTurn(this.elapsed))
        if (consume) this.elapsed = next
      }
    }
    return { ...cmd, yaw, lookYaw: clamp(lookYaw, -0.5, 0.5) }
  }
}
