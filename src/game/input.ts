import { Steering } from './steering'
import { FLIGHT, axesFromKeys, lookPitchDelta, type FlightCmd } from './flight'
import { clamp } from './math'

export interface ActionCmd {
  pass: boolean
  shootHeld: boolean
  /** Seconds the shoot control has been held. The release sample keeps the duration. */
  shootHold: number
  /** Camera aim, filled in by the game before a room send. */
  aim?: { x: number; y: number; z: number }
  /** Edge. Starts a bat swing. */
  bat: boolean
  /** Edge. Takes or leaves the seeker seat. */
  seeker: boolean
  /** Edge. Opens a steal window. The server decides if it connects. */
  tackle?: boolean
  /** Held. Asks the server to shrink your rings. */
  defend?: boolean
}

const STICK_DEAD_ZONE = 0.09

export class Input {
  readonly steering = new Steering()
  private readonly keys = new Set<string>()
  private stickX = 0
  private stickY = 0
  private boostHeld = false
  private thrustHeld = false
  private brakeHeld = false
  private lookYaw = 0
  private lookPitch = 0
  private passEdge = false
  private passKey = false
  private passButton = false
  private passMouse = false
  private batEdge = false
  private seekerEdge = false
  private tackleEdge = false
  private defendKey = false
  private defendButton = false
  private shootKey = false
  private shootPointer = false
  private shootMouse = false
  private shootDownAt = 0
  private pendingHold = 0
  private stickId: number | null = null
  private lookId: number | null = null
  private lookX = 0
  private lookY = 0
  private stickRadius = 1
  private originX = 0
  private originY = 0
  touched = false

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly stick: HTMLElement,
    private readonly stickThumb: HTMLElement,
    private readonly thrustEl: HTMLElement,
    private readonly brakeEl: HTMLElement,
    private readonly boostEl: HTMLElement,
    private readonly passEl: HTMLElement,
    private readonly shootEl: HTMLElement,
    private readonly batEl: HTMLElement,
    private readonly seekerEl: HTMLElement,
    private readonly tackleEl: HTMLElement,
    private readonly defendEl: HTMLElement,
  ) {
    document.querySelector('#turn-around')?.addEventListener('click', () => this.steering.turn(this.stickX < 0))
    this.stick.addEventListener('pointerdown', this.onStickDown)
    this.stick.addEventListener('pointermove', this.onStickMove)
    this.stick.addEventListener('pointerup', this.onStickUp)
    this.stick.addEventListener('pointercancel', this.onStickUp)
    this.thrustEl.addEventListener('pointerdown', this.onThrustDown)
    this.thrustEl.addEventListener('pointerup', this.onThrustUp)
    this.thrustEl.addEventListener('pointercancel', this.onThrustUp)
    this.brakeEl.addEventListener('pointerdown', this.onBrakeDown)
    this.brakeEl.addEventListener('pointerup', this.onBrakeUp)
    this.brakeEl.addEventListener('pointercancel', this.onBrakeUp)
    this.boostEl.addEventListener('pointerdown', this.onBoostDown)
    this.boostEl.addEventListener('pointerup', this.onBoostUp)
    this.boostEl.addEventListener('pointercancel', this.onBoostUp)
    this.passEl.addEventListener('pointerdown', this.onPassDown)
    this.passEl.addEventListener('pointerup', this.onPassUp)
    this.passEl.addEventListener('pointercancel', this.onPassUp)
    this.batEl.addEventListener('pointerdown', this.onBatDown)
    this.seekerEl.addEventListener('pointerdown', this.onSeekerDown)
    this.tackleEl.addEventListener('pointerdown', this.onTackleDown)
    this.defendEl.addEventListener('pointerdown', this.onDefendDown)
    this.defendEl.addEventListener('pointerup', this.onDefendUp)
    this.defendEl.addEventListener('pointercancel', this.onDefendUp)
    this.shootEl.addEventListener('pointerdown', this.onShootDown)
    this.shootEl.addEventListener('pointerup', this.onShootUp)
    this.shootEl.addEventListener('pointercancel', this.onShootUp)
    this.canvas.addEventListener('pointerdown', this.onLookDown)
    this.canvas.addEventListener('pointermove', this.onLookMove)
    window.addEventListener('pointerup', this.onLookUp)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    document.addEventListener('mousemove', this.onMouseLook)
    window.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mouseup', this.onMouseUp)
    window.addEventListener('pointercancel', this.onLookUp)
    window.addEventListener('blur', this.resetInput)
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault())
    this.canvas.addEventListener('click', () => {
      if (document.body.classList.contains('room-open')) return
      if (matchMedia('(pointer: fine)').matches && document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock?.()?.catch(() => { /* Drag still works without pointer lock. */ })
      }
    })
  }

  /** Preview uses the pending pointer delta without consuming the next simulation tick. */
  frame(consume = true, speed = FLIGHT.cruise, dt = 1 / 30): FlightCmd {
    const axes = axesFromKeys(this.keys)
    const thrust = axes.thrust || this.thrustHeld ? 1 : 0
    const brake = axes.brake || this.brakeHeld ? 1 : 0
    const strafe = axes.strafe + this.stickX
    const lift = axes.lift + this.stickY
    const yaw = axes.yaw
    const pitch = axes.pitch
    const lookYaw = this.lookYaw
    const lookPitch = this.lookPitch
    if (consume) this.lookYaw = this.lookPitch = 0
    const boost = this.boostHeld || axes.boost
    return this.steering.sample({
      lookYaw,
      lookPitch,
      yaw,
      pitch,
      thrust,
      brake,
      strafe: clamp(strafe, -1, 1),
      lift: clamp(lift, -1, 1),
      boost,
    }, speed, dt, consume)
  }

  /** True while Pass, E, or the right mouse button is held. The pass itself stays an edge. */
  holdingPass(): boolean {
    return this.passKey || this.passButton || this.passMouse
  }

  /** Pass is an edge. Shoot stays down until the pointer, key, or locked mouse button lifts. */
  takeActions(): ActionCmd {
    const pass = this.passEdge
    const bat = this.batEdge
    const seeker = this.seekerEdge
    this.passEdge = false
    this.batEdge = false
    this.seekerEdge = false
    const shootHeld = this.shootKey || this.shootPointer || this.shootMouse
    let shootHold = 0
    if (shootHeld) {
      this.pendingHold = 0
      shootHold = this.shootDownAt > 0 ? Math.max(0, (performance.now() - this.shootDownAt) / 1000) : 0
    } else if (this.pendingHold > 0) {
      shootHold = this.pendingHold
      this.pendingHold = 0
    }
    return { pass, shootHeld, shootHold, bat, seeker }
  }

  private beginShot(): void {
    if (this.shootDownAt === 0) this.shootDownAt = performance.now()
  }

  private endShot(): void {
    if (this.shootKey || this.shootPointer || this.shootMouse) return
    if (this.shootDownAt <= 0) return
    this.pendingHold = Math.max(0, (performance.now() - this.shootDownAt) / 1000)
    this.shootDownAt = 0
  }

  /** Tackle is an edge. Defend stays down while R or the button is held. */
  defense(): { tackle: boolean; defend: boolean } {
    const tackle = this.tackleEdge
    this.tackleEdge = false
    return { tackle, defend: this.defendKey || this.defendButton }
  }

  private mark(e: Event): void {
    this.touched = true
    if (e.cancelable && e.type.startsWith('pointer')) e.preventDefault()
  }

  private blocked(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest('#controls, #tune, #quaffle, #match-end, #hud button, #room')
  }

  private onStickDown = (e: PointerEvent): void => {
    this.mark(e)
    if (this.stickId !== null) return
    this.stickId = e.pointerId
    this.stickRadius = Math.max(1, (this.stick.clientWidth - this.stickThumb.offsetWidth) / 2)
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
    if (mag > this.stickRadius) {
      dx = (dx / mag) * this.stickRadius
      dy = (dy / mag) * this.stickRadius
    }
    const travel = clamp((mag / this.stickRadius - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE), 0, 1)
    const gain = travel * (0.6 + 0.4 * travel) / (Math.min(mag, this.stickRadius) || 1)
    this.stickX = dx * gain
    this.stickY = -dy * gain
    this.stickThumb.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`
  }

  private onThrustDown = (e: PointerEvent): void => {
    this.mark(e)
    this.thrustHeld = true
    this.thrustEl.classList.add('is-hot')
    this.thrustEl.setPointerCapture(e.pointerId)
  }

  private onThrustUp = (e: PointerEvent): void => {
    this.thrustHeld = false
    this.thrustEl.classList.remove('is-hot')
    if (this.thrustEl.hasPointerCapture(e.pointerId)) this.thrustEl.releasePointerCapture(e.pointerId)
  }

  private onBrakeDown = (e: PointerEvent): void => {
    this.mark(e)
    this.brakeHeld = true
    this.brakeEl.classList.add('is-hot')
    this.brakeEl.setPointerCapture(e.pointerId)
  }

  private onBrakeUp = (e: PointerEvent): void => {
    this.brakeHeld = false
    this.brakeEl.classList.remove('is-hot')
    if (this.brakeEl.hasPointerCapture(e.pointerId)) this.brakeEl.releasePointerCapture(e.pointerId)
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

  private addLook(dx: number, dy: number, pointerType: string): void {
    const sens = FLIGHT.lookSens * (pointerType === 'touch' ? FLIGHT.touchScale : 1)
    this.lookYaw += dx * sens
    this.lookPitch += lookPitchDelta(dy, FLIGHT.invertY, sens)
    this.touched = true
  }

  private onLookDown = (e: PointerEvent): void => {
    if (e.button !== 0) return
    if (this.blocked(e.target)) return
    if (document.pointerLockElement === this.canvas) return
    if (this.lookId !== null) return
    this.lookId = e.pointerId
    this.lookX = e.clientX
    this.lookY = e.clientY
    this.canvas.setPointerCapture(e.pointerId)
    this.touched = true
  }

  private onLookMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.lookId || document.pointerLockElement === this.canvas) return
    this.addLook(e.clientX - this.lookX, e.clientY - this.lookY, e.pointerType)
    this.lookX = e.clientX
    this.lookY = e.clientY
  }

  private onLookUp = (e: PointerEvent): void => {
    if (e.pointerId === this.lookId) this.lookId = null
  }

  private onMouseLook = (e: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return
    this.addLook(e.movementX, e.movementY, 'mouse')
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (document.body.classList.contains('room-open') || document.querySelector('dialog[open]')) return
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyC'].includes(e.code)) e.preventDefault()
    if (e.code === 'KeyE') {
      this.passKey = true
      if (!e.repeat) this.passEdge = true
      this.paintPass()
    }
    if (e.code === 'KeyZ' && !e.repeat && !document.body.classList.contains('room-open')) {
      this.steering.turn(this.keys.has('KeyA'))
    }
    if (e.code === 'KeyQ' && !e.repeat) this.batEdge = true
    if (e.code === 'KeyV' && !e.repeat) this.seekerEdge = true
    if (e.code === 'KeyT' && !e.repeat) this.tackleEdge = true
    if (e.code === 'KeyR') this.defendKey = true
    if (e.code === 'KeyF') {
      this.shootKey = true
      this.beginShot()
    }
    this.keys.add(e.code)
    this.touched = true
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
    if (e.code === 'KeyF') {
      this.shootKey = false
      this.endShot()
    }
    if (e.code === 'KeyR') this.defendKey = false
    if (e.code === 'KeyE') {
      this.passKey = false
      this.paintPass()
    }
  }

  resetInput = (): void => {
    this.steering.cancel()
    this.keys.clear()
    this.lookId = this.stickId = null
    this.lookYaw = this.lookPitch = this.stickX = this.stickY = 0
    this.stickThumb.style.transform = 'translate(-50%, -50%)'
    this.boostHeld = this.brakeHeld = this.thrustHeld = false
    this.passEdge = this.batEdge = this.tackleEdge = this.seekerEdge = false
    for (const el of [this.boostEl, this.brakeEl, this.thrustEl, this.shootEl]) el.classList.remove('is-hot')
    this.shootKey = false
    this.shootPointer = false
    this.shootMouse = false
    this.shootDownAt = this.pendingHold = 0
    this.defendKey = false
    this.defendButton = false
    this.defendEl.classList.remove('is-hot')
    this.passKey = false
    this.passButton = false
    this.passMouse = false
    this.paintPass()
  }

  private paintPass(): void {
    this.passEl.classList.toggle('is-hot', this.holdingPass())
  }

  private onPassDown = (e: PointerEvent): void => {
    this.mark(e)
    this.passButton = true
    this.passEdge = true
    this.paintPass()
    this.passEl.setPointerCapture(e.pointerId)
  }

  private onPassUp = (e: PointerEvent): void => {
    this.passButton = false
    this.paintPass()
    if (this.passEl.hasPointerCapture(e.pointerId)) this.passEl.releasePointerCapture(e.pointerId)
  }

  private onBatDown = (e: PointerEvent): void => {
    this.mark(e)
    this.batEdge = true
    this.batEl.classList.add('is-hot')
    window.setTimeout(() => this.batEl.classList.remove('is-hot'), 180)
  }

  private onTackleDown = (e: PointerEvent): void => {
    this.mark(e)
    this.tackleEdge = true
    this.tackleEl.classList.add('is-hot')
    window.setTimeout(() => this.tackleEl.classList.remove('is-hot'), 180)
  }

  private onDefendDown = (e: PointerEvent): void => {
    this.mark(e)
    this.defendButton = true
    this.defendEl.classList.add('is-hot')
    this.defendEl.setPointerCapture(e.pointerId)
  }

  private onDefendUp = (e: PointerEvent): void => {
    this.defendButton = false
    this.defendEl.classList.remove('is-hot')
    if (this.defendEl.hasPointerCapture(e.pointerId)) this.defendEl.releasePointerCapture(e.pointerId)
  }

  private onSeekerDown = (e: PointerEvent): void => {
    this.mark(e)
    this.seekerEdge = true
  }

  private onShootDown = (e: PointerEvent): void => {
    this.mark(e)
    this.shootPointer = true
    this.beginShot()
    this.shootEl.classList.add('is-hot')
    this.shootEl.setPointerCapture(e.pointerId)
  }

  private onShootUp = (e: PointerEvent): void => {
    this.shootPointer = false
    this.endShot()
    this.shootEl.classList.remove('is-hot')
    if (this.shootEl.hasPointerCapture(e.pointerId)) this.shootEl.releasePointerCapture(e.pointerId)
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return
    if (e.button === 0) {
      this.shootMouse = true
      this.beginShot()
    }
    if (e.button === 2) {
      this.passMouse = true
      this.passEdge = true
      this.paintPass()
    }
  }

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.shootMouse = false
      this.endShot()
    }
    if (e.button === 2) {
      this.passMouse = false
      this.paintPass()
    }
  }
}
