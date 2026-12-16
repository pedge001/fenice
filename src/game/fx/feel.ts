import type { Object3D, PerspectiveCamera } from 'three'
import { contactStrength, PossessionCues, type Cue } from '../feedback'
import { GoalReplay } from './replay'
import { Wind } from '../audio'
import { clamp, damp } from '../math'
import { FLIGHT, type FlightState } from '../flight'
import type { Vec } from '../quaffle'

const labels = {
  catch: 'Caught',
  pass: 'Pass',
  shot: 'Shot',
  intercept: 'Interception',
  lost: 'Intercepted',
  hit: 'Hit',
  contact: 'Contact',
  goal: '',
  scrape: '',
}

export class FlightFeel {
  readonly replay = new GoalReplay()
  readonly sound = new Wind()
  private readonly possession = new PossessionCues()
  private readonly cue = document.querySelector<HTMLElement>('#flight-cue')!
  private readonly contacts = new Map<Object3D, Vec>()
  private previousSpeed?: number
  private acceleration = 0
  private recoil = 0
  private rollKick = 0
  private cooldown = 0
  private scraped = false
  private lastGoal = false
  private cueTime = 0
  private handKick = 0
  skim = 0
  constructor(private readonly reduced: boolean) {
    const unlock = () => this.sound.unlock()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
  }
  reset() {
    this.possession.reset()
    this.replay.close()
    this.replay.track.reset()
    this.contacts.clear()
    this.lastGoal = false
    this.previousSpeed = undefined
    this.cue.textContent = ''
    this.acceleration = this.cooldown = this.rollKick = this.handKick = this.recoil = this.cueTime = 0
  }
  ball(
    t: number,
    ball: Vec,
    carrier: number,
    self: number,
    releases: number,
    kind: 'pass' | 'shot',
    goal: number,
    crossing: Vec | null | undefined,
    team: number,
    online: boolean,
  ) {
    if (goal > 0 && !this.lastGoal) {
      this.possession.reset()
      this.event('goal')
      if (!this.reduced) {
        if (crossing) this.replay.start(crossing, t, team)
        this.celebrate(team)
      }
    }
    this.lastGoal = goal > 0
    if (!this.reduced) this.replay.track.record(ball, t)
    const cue = this.possession.observe(t, carrier, self, releases, kind, online)
    if (cue) this.event(cue)
  }
  private celebrate(team: number) {
    if (document.body.classList.contains('room-open')) return
    for (let i = 0; i < 54; i++) {
      const spark = document.createElement('i')
      spark.className = 'goal-spark'
      spark.style.background = i % 3 === 0 ? '#ffe399' : team === 1 ? '#97acff' : '#ff884b'
      const side = i % 2 === 0 ? -1 : 1
      const x = side * (18 + Math.random() * 35),
        y = -(8 + Math.random() * 35)
      document.body.append(spark)
      const animation = spark.animate(
        [
          { transform: 'translate(0,0)', opacity: 0 },
          { transform: 'translate(' + x * 0.68 + 'vw,' + y + 'vh) rotate(240deg)', opacity: 1, offset: 0.4 },
          { transform: 'translate(' + x + 'vw,' + (y + 60) + 'vh) rotate(620deg)', opacity: 0 },
        ],
        { duration: 1250 + Math.random() * 650, delay: (i % 8) * 20, easing: 'ease-out' },
      )
      animation.onfinish = () => spark.remove()
    }
  }
  event(cue: Cue, side = 0, strength = 1) {
    this.sound.play(cue, side, strength)
    if (labels[cue] || cue === 'goal') {
      this.cue.textContent = labels[cue]
      this.cueTime = 0.84
    }
    if (cue === 'contact' || cue === 'hit' || cue === 'scrape') {
      this.rollKick = (side >= 0 ? 1 : -1) * strength * 0.082
      this.recoil = 0.094 * strength
    } else if (cue === 'shot' || cue === 'pass') {
      this.handKick = cue === 'pass' ? -0.7 : -1
      this.recoil = 0.043
    } else if (cue === 'catch' || cue === 'intercept') {
      this.handKick = 1
      this.recoil = 0.067
    }
  }
  contact(other: Object3D, state: FlightState, dt: number) {
    if (!other.visible) {
      this.contacts.delete(other)
      return
    }
    const b = { x: other.position.x - state.x, y: other.position.y - state.y, z: other.position.z - state.z }
    const a = this.contacts.get(other)
    this.contacts.set(other, b)
    if (!a || this.cooldown > 0 || this.lastGoal) return
    const strength = contactStrength(a, b, dt)
    if (!strength) return
    const side = a.x * Math.cos(state.yaw) + a.z * Math.sin(state.yaw) >= 0 ? 1 : -1
    this.cooldown = 0.46
    this.event('contact', side, strength)
    if (!this.reduced) other.userData.flinch = -side * strength * 0.38
  }
  /** Called after the rigs are posed, before drawing. No writes to flight state. */
  motion(dt: number, state: FlightState, camera: PerspectiveCamera, hand: Object3D, boost: boolean, charge: number) {
    this.cueTime = Math.max(0, this.cueTime - dt)
    this.cue.style.opacity = String(Math.min(1, this.cueTime * 4))
    this.cooldown = Math.max(0, this.cooldown - dt)
    const air = Math.hypot(state.speed, state.slip)
    const descent = clamp(-(Math.sin(state.pitch) * state.speed + state.vy) / 35, 0, 1)
    this.skim = Math.exp(-Math.max(0, state.y - FLIGHT.minY) / 7) * clamp(air / 42, 0, 1)
    const stands = clamp(Math.hypot(state.x / FLIGHT.boundX, state.z / FLIGHT.boundZ), 0, 1)
    this.sound.apply(air, boost, state.slip / 19 - state.roll * 0.56, this.skim, stands, charge)
    if (state.scrape > 0.18 && !this.scraped) this.event('scrape', state.roll, Math.min(1, state.scrape + 0.25))
    this.scraped = state.scrape > 0.18
    // Counter the rig's roll around the sightline, keeping the horizon level at hover.
    const bank = this.reduced ? 0 : clamp(air / FLIGHT.cruise, 0, 1) * 0.38
    camera.rotateZ(-state.roll * (1 - bank))
    if (this.reduced) return 0
    const accel = (air - (this.previousSpeed ?? air)) / Math.max(0.001, dt)
    this.previousSpeed = air
    this.acceleration = damp(this.acceleration, clamp(accel / 48, -1, 1), 7, dt)
    // Roll around the optical axis so the aiming ray stays centered.
    camera.rotateZ(this.rollKick)
    camera.position.z += this.recoil + 0.042 * this.acceleration
    camera.position.x += clamp(state.slip * 0.002, -0.05, 0.05)
    camera.position.y -= 0.029 * descent
    hand.position.z = -0.465 + 0.092 * this.handKick + 0.052 * charge
    this.handKick *= Math.exp(-dt * 11)
    this.recoil *= Math.exp(-dt * 12)
    this.rollKick *= Math.exp(-dt * 9)
    return descent * 3.6 + this.skim * 3.2 + this.acceleration * 2.4
  }
}
