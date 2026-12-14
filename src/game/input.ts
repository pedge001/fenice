import type { FlightCmd } from './flight'
import { clamp } from './math'

const LOOK_YAW = 0.00215
const LOOK_PITCH = 0.0016
const STICK_R = 58

export class Input {
  private readonly keys = new Set<string>()
  private stickX = 0
  private stickY = 0
  private lever: number | null = null
  private boostHeld = false
  private lookYaw = 0
  private lookPitch = 0
  private stickId: number | null = null
  private leverId: number | null = null
  private lookId: number | null = null
  private originX = 0
  private originY = 0
  touched = false

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly stick: HTMLElement,
    private readonly stickThumb: HTMLElement,
    private readonly leverEl: HTMLElement,
    private readonly leverThumb: HTMLElement,
    private readonly boostEl: HTMLElement,
  ) {
    this.stick.addEventListener('pointerdown', this.onStickDown)
    this.stick.addEventListener('pointermove', this.onStickMove)
    this.stick.addEventListener('pointerup', this.onStickUp)
    this.stick.addEventListener('pointercancel', this.onStickUp)
    this.leverEl.addEventListener('pointerdown', this.onLeverDown)
    this.leverEl.addEventListener('pointermove', this.onLeverMove)
    this.leverEl.addEventListener('pointerup', this.onLeverUp)
    this.leverEl.addEventListener('pointercancel', this.onLeverUp)
    this.boostEl.addEventListener('pointerdown', this.onBoostDown)
    this.boostEl.addEventListener('pointerup', this.onBoostUp)
    this.boostEl.addEventListener('pointercancel', this.onBoostUp)
    this.canvas.addEventListener('pointerdown', this.onLookDown)
    this.canvas.addEventListener('pointermove', this.onLookMove)
    window.addEventListener('pointerup', this.onLookUp)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    document.addEventListener('mousemove', this.onMouseLook)
    this.canvas.addEventListener('click', () => {
      if (matchMedia('(pointer: fine)').matches && document.pointerLockElement !== this.canvas) {
        void this.canvas.requestPointerLock()
      }
    })
  }

  frame(): FlightCmd {
    const yawKey =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? -1 : 0) +
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
    const pitchKey = (this.keys.has('ArrowUp') ? 1 : 0) + (this.keys.has('ArrowDown') ? -1 : 0)
    const nudge = (this.keys.has('KeyW') ? 1 : 0) + (this.keys.has('KeyS') ? -1 : 0)
    const lookYaw = this.lookYaw
    const lookPitch = this.lookPitch
    this.lookYaw = 0
    this.lookPitch = 0
    const boost =
      this.boostHeld ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('Space')
    return {
      stickX: clamp(this.stickX + yawKey, -1, 1),
      stickY: clamp(this.stickY + pitchKey, -1, 1),
      lookYaw,
      lookPitch,
      lever: this.lever,
      throttleNudge: nudge,
      boost,
    }
  }

  private mark(e: Event): void {
    this.touched = true
    if (e.cancelable && e.type.startsWith('pointer')) e.preventDefault()
  }

  private onStickDown = (e: PointerEvent): void => {
    this.mark(e)
    this.stickId = e.pointerId
    this.originX = e.clientX
    this.originY = e.clientY
    this.stick.setPointerCapture(e.pointerId)
    this.applyStick(e.clientX, e.clientY)
  }

  private onStickMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickId) return
    this.applyStick(e.clientX, e.clientY)
  }

  private onStickUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickId) return
    this.stickId = null
    this.stickX = 0
    this.stickY = 0
    this.stickThumb.style.transform = 'translate(-50%, -50%)'
  }

  private applyStick(x: number, y: number): void {
    let dx = x - this.originX
    let dy = y - this.originY
    const mag = Math.hypot(dx, dy)
    if (mag > STICK_R) {
      dx = (dx / mag) * STICK_R
      dy = (dy / mag) * STICK_R
    }
    this.stickX = dx / STICK_R
    this.stickY = -dy / STICK_R
    this.stickThumb.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`
  }

  private onLeverDown = (e: PointerEvent): void => {
    this.mark(e)
    this.leverId = e.pointerId
    this.leverEl.setPointerCapture(e.pointerId)
    this.applyLever(e.clientY)
  }

  private onLeverMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.leverId) return
    this.applyLever(e.clientY)
  }

  private onLeverUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.leverId) return
    this.leverId = null
  }

  private applyLever(clientY: number): void {
    const rect = this.leverEl.getBoundingClientRect()
    const t = clamp(1 - (clientY - rect.top) / rect.height, 0, 1)
    this.lever = t
    this.leverThumb.style.top = `${(1 - t) * 100}%`
  }

  private onBoostDown = (e: PointerEvent): void => {
    this.mark(e)
    this.boostHeld = true
    this.boostEl.classList.add('is-hot')
    this.boostEl.setPointerCapture(e.pointerId)
  }

  private onBoostUp = (e: PointerEvent): void => {
    this.boostHeld = false
    this.boostEl.classList.remove('is-hot')
    if (this.boostEl.hasPointerCapture(e.pointerId)) this.boostEl.releasePointerCapture(e.pointerId)
  }

  private onLookDown = (e: PointerEvent): void => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('#controls, #hud button')) return
    if (document.pointerLockElement === this.canvas) return
    this.lookId = e.pointerId
    this.touched = true
  }

  private onLookMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.lookId || document.pointerLockElement === this.canvas) return
    this.lookYaw += e.movementX * LOOK_YAW
    this.lookPitch += -e.movementY * LOOK_PITCH
  }

  private onLookUp = (e: PointerEvent): void => {
    if (e.pointerId === this.lookId) this.lookId = null
  }

  private onMouseLook = (e: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return
    this.lookYaw += e.movementX * LOOK_YAW
    this.lookPitch += -e.movementY * LOOK_PITCH
    this.touched = true
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    this.keys.add(e.code)
    this.touched = true
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }
}
