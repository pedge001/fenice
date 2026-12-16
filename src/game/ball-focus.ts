import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import type { FlightState } from './flight'
import type { Vec } from './quaffle'

/** View only. Flight and tackles always use the rider's nose. */
export class BallFocus {
  private readonly button = document.querySelector<HTMLButtonElement>('#focus-ball')!
  private readonly label = document.querySelector<HTMLElement>('#ball-range')!
  private readonly eye = new Vector3()
  private readonly target = new Vector3()
  private readonly up = new Vector3(0, 1, 0)
  private readonly matrix = new Matrix4()
  private readonly orientation = new Quaternion()
  private readonly desired = new Quaternion()
  private readonly parent = new Quaternion()
  private following = false
  private enabled = false

  constructor() {
    this.button.onclick = () => this.toggle()
    window.addEventListener('keydown', (event) => {
      if (event.code === 'KeyG' && !event.repeat && !(event.target instanceof HTMLInputElement)) this.toggle()
    })
  }

  private toggle() {
    if (document.body.matches('.racing, .room-open') || document.querySelector('dialog[open]')) return
    this.enabled = !this.enabled
    this.button.setAttribute('aria-pressed', String(this.enabled))
  }

  update(camera: PerspectiveCamera, rider: FlightState, ball: Vec, hide: boolean, dt: number, reduced: boolean) {
    if (hide) {
      this.following = false
      this.label.hidden = true
      return
    }
    this.target.set(ball.x, ball.y, ball.z)
    camera.getWorldPosition(this.eye)
    const distance = this.target.distanceTo(this.eye)
    if (this.enabled && distance > 1 && camera.parent) {
      if (!this.following) camera.getWorldQuaternion(this.orientation)
      this.desired.setFromRotationMatrix(this.matrix.lookAt(this.eye, this.target, this.up))
      if (reduced) this.orientation.copy(this.desired)
      else this.orientation.rotateTowards(this.desired, dt * 6)
      camera.parent.getWorldQuaternion(this.parent)
      camera.quaternion.copy(this.parent.invert()).multiply(this.orientation)
      camera.updateMatrixWorld()
      this.following = true
    } else this.following = false

    const dy = Math.round(ball.y - rider.y)
    const heading = Math.atan2(ball.x - rider.x, rider.z - ball.z) - rider.yaw
    const turn = Math.round(Math.atan2(Math.sin(heading), Math.cos(heading)) * 180 / Math.PI)
    const cue = Math.abs(turn) < 5 ? 'Ahead' : (turn < 0 ? '← ' : '→ ') + Math.abs(turn) + '°'
    const elevation = dy === 0 ? 'Level' : (dy > 0 ? '↑ ' : '↓ ') + Math.abs(dy) + ' m'
    this.label.hidden = false
    this.label.textContent = (this.enabled ? 'Ball cam' : 'Ball') + ' · ' + Math.round(distance) + ' m · ' + elevation + ' · ' + cue
  }
}
