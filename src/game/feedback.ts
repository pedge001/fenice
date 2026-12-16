import { planBySeat } from './match-plan.ts'
import { clamp } from './math.ts'
import type { Vec } from './quaffle.ts'

export interface Sample extends Vec {
  t: number
}
export type Cue = 'catch' | 'pass' | 'shot' | 'intercept' | 'lost' | 'contact' | 'goal' | 'hit' | 'scrape'

// Minimum distance between two moving riders during the frame. Reject respawns.
export function contactStrength(a: Vec, b: Vec, dt: number) {
  const x = b.x - a.x,
    y = b.y - a.y,
    z = b.z - a.z
  const d = x * x + y * y + z * z
  if (dt <= 0 || dt > 0.2 || d < 0.00001 || d > (dt * 155 + 0.35) ** 2) return 0
  const t = clamp(-(a.x * x + a.y * y + a.z * z) / d, 0, 1)
  if (t <= 0 || Math.hypot(a.x + t * x, a.y + t * y, a.z + t * z) > 0.97) return 0
  return clamp(Math.sqrt(d) / dt / 60, 0.24, 1)
}

export class BallTrack {
  private samples: Sample[] = []
  clip: Sample[] = []
  reset() {
    this.samples = []
    this.clip = []
  }
  record(p: Vec, t: number) {
    const last = this.samples.at(-1)
    if (
      last &&
      (t < last.t || t - last.t > 0.3 || Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) > 12 + 110 * (t - last.t))
    )
      this.samples = []
    if (last && t === last.t) this.samples.pop()
    this.samples.push({ x: p.x, y: p.y, z: p.z, t })
    while (this.samples.length > 120 || this.samples[0].t < t - 1.65) this.samples.shift()
  }
  score(point: Vec, t: number) {
    this.record(point, t)
    this.clip = this.samples
    this.samples = []
  }
}

export class PossessionCues {
  private owner = -1
  private passer = -1
  private releases = -1
  private thrownAt = 0
  reset() {
    this.owner = this.passer = this.releases = -1
  }
  observe(
    t: number,
    owner: number,
    self: number,
    releases: number,
    kind: 'shot' | 'pass',
    online: boolean,
  ): Cue | null {
    let cue: Cue | null = null
    if (this.releases >= 0 && releases > this.releases) {
      this.passer = this.owner
      this.thrownAt = t
      if (this.owner === self) cue = kind
    }
    if (owner !== this.owner && owner >= 0) {
      const turnover = online && this.passer >= 0 && t - this.thrownAt < 4 && planBySeat(owner).team !== planBySeat(this.passer).team
      if (owner === self) cue = turnover ? 'intercept' : 'catch'
      else if (turnover && this.passer === self) cue = 'lost'
      this.passer = -1
    }
    this.owner = owner
    this.releases = releases
    return cue
  }
}
