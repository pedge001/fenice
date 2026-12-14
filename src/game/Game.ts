import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Group,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { BROOM_AXIS } from './broom-axis'
import { FLIGHT, createFlightState, flightForward, rigAngles, stepFlight, type FlightCmd, type FlightState } from './flight'
import { applyCarrySpeed, createQuaffleState, QUAFFLE, type QuaffleState } from './quaffle'
import {
  createSeatFollow,
  createTeammateState,
  flyerVelocity,
  idleCommand,
  mixPose,
  otherFlyer,
  POSSESSION,
  stepPossession,
  type RiderBody,
  type ViewPose,
} from './possession'
import { Input } from './input'
import { Wind } from './audio'
import { createPipeline, type Pipeline } from './render/pipeline'
import { detectTier, profileFor, shotMode, type Tier } from './quality'
import { createBroom } from './world/broom'
import { createHoops } from './world/hoops'
import { createQuaffleMesh } from './world/quaffle-mesh'
import { createPitch, pitchScaleUniform } from './world/pitch'
import { getWorldScale, onWorldScale, viewNow } from './scale'
import { createSky } from './world/sky'
import { createStadium } from './world/stadium'
import { createLake, createMountains, createTerrain } from './world/terrain'
import { createTrees } from './world/trees'
import { SUN_DIR, simCamera, simTime } from './world/uniforms'
import { Trails } from './fx/trails'
import { damp } from './math'

export interface FrameInfo {
  boost: number
  speed: number
  stall: number
  reset: number
  tier: Tier
  boosting: boolean
  yaw: number
  pitch: number
  roll: number
  score: number
  charge: number
  carried: boolean
  goal: number
}

export class Game {
  readonly tier: Tier
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly world = new Group()
  private readonly camera: PerspectiveCamera
  private readonly input: Input
  private readonly flyers: [FlightState, FlightState] = [createFlightState(), createFlightState()]
  private readonly seats = createSeatFollow()
  private readonly wind = new Wind()
  private readonly pipeline: Pipeline
  private readonly rig = new Object3D()
  private readonly mateRig = new Object3D()
  private readonly sun: DirectionalLight
  private readonly sunTarget = new Object3D()
  private readonly trails: Trails
  private readonly tip = new Vector3()
  private readonly forward = new Vector3()
  private readonly reduced: boolean
  private readonly shot: boolean
  private raf = 0
  private last = 0
  private elapsed = 0
  private shake = 0
  private fov = FLIGHT.fov
  private readonly quaffle: QuaffleState = createQuaffleState()
  private quaffleMesh: Group | null = null
  private readonly carryLocal = new Vector3()
  private readonly carryWorld = new Vector3()
  private readonly aim = new Vector3()
  private readonly blendFrom: ViewPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  private blendArmed = false
  private shotHold = false
  private samples: number[] = []
  private presented = false
  private running = false
  private resolveReady: (() => void) | null = null
  readonly ready: Promise<void>
  readonly prepared: Promise<void>

  constructor(
    canvas: HTMLCanvasElement,
    stick: HTMLElement,
    stickThumb: HTMLElement,
    thrust: HTMLElement,
    brake: HTMLElement,
    boost: HTMLElement,
    pass: HTMLElement,
    shoot: HTMLElement,
    private readonly onFrame: (info: FrameInfo) => void,
  ) {
    this.flyers[1] = createTeammateState(this.flyers[0])
    this.tier = detectTier()
    const quality = profileFor(this.tier)
    this.shot = shotMode()
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: quality.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    })
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.08
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatioCap))
    this.renderer.shadowMap.enabled = quality.shadows
    this.renderer.shadowMap.type = PCFShadowMap
    const view = viewNow()
    this.camera = new PerspectiveCamera(FLIGHT.fov, 1, 0.06, view.cameraFar)
    this.camera.position.set(BROOM_AXIS.camera.x, BROOM_AXIS.camera.y, BROOM_AXIS.camera.z)
    this.camera.rotation.set(BROOM_AXIS.cameraPitch, 0, 0)
    this.scene.fog = new Fog(0xf2c6a4, view.fogNear, view.fogFar)
    this.scene.add(new HemisphereLight(0xc9d6ff, 0x7a5436, 0.78))
    this.sun = new DirectionalLight(0xffe2b6, 2.7)
    this.sun.castShadow = quality.shadows
    this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize)
    this.sun.shadow.camera.near = 12
    this.sun.shadow.camera.far = view.shadowFar
    const span = view.shadowSpan
    this.sun.shadow.camera.left = -span
    this.sun.shadow.camera.right = span
    this.sun.shadow.camera.top = span
    this.sun.shadow.camera.bottom = -span
    this.sun.shadow.bias = -0.00025
    this.sun.shadow.normalBias = 0.04
    this.scene.add(this.sun)
    this.scene.add(this.sunTarget)
    this.sun.target = this.sunTarget
    const rim = new DirectionalLight(0x7380d4, 0.62)
    rim.position.copy(SUN_DIR).multiplyScalar(-90)
    this.scene.add(rim)

    const sky = createSky(quality)
    try {
      const pmrem = new PMREMGenerator(this.renderer)
      const probe = new Scene()
      probe.add(sky)
      const env = pmrem.fromScene(probe, 0.03, 0.1, 2000)
      probe.remove(sky)
      this.scene.environment = env.texture
      pmrem.dispose()
    } catch (err) {
      console.warn('Environment probe skipped', err)
    }
    this.world.name = 'world'
    this.world.scale.setScalar(getWorldScale())
    this.world.add(sky)
    this.world.add(createTerrain(quality))
    this.world.add(createLake())
    this.world.add(createMountains())
    const trees = createTrees(quality)
    if (trees) this.world.add(trees)
    this.world.add(createPitch())
    this.world.add(createStadium(quality))
    this.scene.add(this.world)
    onWorldScale((next, prev) => this.retuneWorld(next, prev))

    this.rig.add(createBroom(quality))
    this.rig.add(this.camera)
    this.scene.add(this.rig)
    const mateBroom = createBroom(quality)
    mateBroom.name = 'teammate'
    this.mateRig.name = 'teammate-rig'
    this.mateRig.add(mateBroom)
    this.scene.add(this.mateRig)
    this.trails = new Trails(this.scene, this.camera, quality)
    this.pipeline = createPipeline(this.renderer, this.scene, this.camera, quality)
    this.input = new Input(canvas, stick, stickThumb, thrust, brake, boost, pass, shoot)
    this.carryLocal.set(QUAFFLE.carry.x, QUAFFLE.carry.y, QUAFFLE.carry.z)
    this.resize()
    window.addEventListener('resize', this.resize)
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    this.prepared = this.loadMatch().then(() =>
      this.renderer.compileAsync(this.scene, this.camera).then(
        () => undefined,
        (err: unknown) => {
          console.warn('compileAsync', err)
        },
      ),
    )
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  stop(): void {
    cancelAnimationFrame(this.raf)
  }

  toggleSound(): boolean {
    this.wind.unlock()
    return this.wind.toggle()
  }

  private resize = (): void => {
    const w = this.renderer.domElement.clientWidth || window.innerWidth
    const h = this.renderer.domElement.clientHeight || window.innerHeight
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
    this.pipeline.setSize(w, h)
  }

  private frame = (now: number): void => {
    try {
      this.tick(now)
    } catch (err) {
      console.error('frame', err)
    }
    if (this.running) this.raf = requestAnimationFrame(this.frame)
    if (this.shot) {
      window.__fenicePlace = (pose) => this.placeForShot(pose)
      window.__fenicePlayPass = () => this.playPassForShot()
    }
  }

  /** Used by `?shot=1` captures. It does not change a normal visit. */
  private placeForShot(pose: {
    x?: number
    y?: number
    z?: number
    yaw?: number
    pitch?: number
    speed?: number
    carried?: boolean
    reset?: boolean
    hold?: boolean
    seat?: number
    ball?: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number }
  }): void {
    const lead = this.flyers[0]
    if (pose.reset) Object.assign(lead, createFlightState())
    if (pose.x !== undefined) lead.x = pose.x
    if (pose.y !== undefined) lead.y = pose.y
    if (pose.z !== undefined) lead.z = pose.z
    if (pose.yaw !== undefined) lead.yaw = pose.yaw
    if (pose.pitch !== undefined) lead.pitch = pose.pitch
    if (pose.speed !== undefined) lead.speed = pose.speed
    lead.vy = 0
    lead.slip = 0
    lead.roll = 0
    Object.assign(this.flyers[1], createTeammateState(lead))
    this.seats.seat = pose.seat ?? 0
    this.seats.blend = 0
    this.seats.passTo = -1
    this.seats.passTime = 0
    this.blendArmed = false
    const ball = this.quaffle
    ball.charge = 0
    ball.passFlight = false
    ball.lob = -1
    if (pose.carried) {
      ball.carried = true
      ball.lock = 0
      ball.vx = 0
      ball.vy = 0
      ball.vz = 0
      this.seats.carrier = this.seats.seat
    } else {
      ball.carried = false
      this.seats.carrier = -1
      if (pose.ball) {
        ball.x = pose.ball.x
        ball.y = pose.ball.y
        ball.z = pose.ball.z
        ball.vx = pose.ball.vx ?? 0
        ball.vy = pose.ball.vy ?? 0
        ball.vz = pose.ball.vz ?? 0
        ball.lock = 0.35
      }
    }
    if (pose.hold !== false) this.shotHold = true
  }

  /** Steps a pass until the seat swaps, then lets the camera blend finish. Shot captures only. */
  private playPassForShot(): { seat: number; carrier: number; carried: boolean } {
    const idle = idleCommand()
    this.shotHold = false
    for (let i = 0; i < 240; i++) {
      const swapped = this.stepWorld(0.016, idle, { pass: i === 0, shootHeld: false })
      if (swapped && this.quaffle.carried) break
    }
    for (let i = 0; i < 24; i++) this.stepWorld(0.016, idle, { pass: false, shootHeld: false })
    this.shotHold = true
    return { seat: this.seats.seat, carrier: this.seats.carrier, carried: this.quaffle.carried }
  }

  private tick(now: number): void {
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016)
    this.last = now
    this.elapsed += dt
    simTime.value = 14 + this.elapsed
    if (this.shotHold) {
      this.decayShake(dt)
      this.poseRigs()
      this.placeCamera(this.seats.seat)
      this.applyBlend()
      this.syncQuaffle()
      this.present(dt, false)
      return
    }
    const cmd = this.input.frame()
    const actions = this.input.takeActions()
    if (this.input.touched) this.wind.unlock()
    this.stepWorld(dt, cmd, actions)
    const seat = this.seatState()
    this.present(dt, cmd.boost && seat.boost > 0.03)
  }

  private stepWorld(dt: number, cmd: FlightCmd, actions: { pass: boolean; shootHeld: boolean }): boolean {
    const seatBefore = this.seats.seat
    for (let i = 0; i < 2; i++) {
      const flyerCmd = i === seatBefore ? cmd : idleCommand()
      const carrying = this.quaffle.carried && this.seats.carrier === i
      const boostBefore = this.flyers[i].boost
      if (carrying) applyCarrySpeed(this.flyers[i], flyerCmd, boostBefore)
      stepFlight(this.flyers[i], flyerCmd, dt)
      if (carrying) applyCarrySpeed(this.flyers[i], flyerCmd, boostBefore)
    }
    this.poseRigs()
    this.decayShake(dt)
    this.placeCamera(seatBefore)
    this.camera.getWorldDirection(this.aim)
    const aim = { x: this.aim.x, y: this.aim.y, z: this.aim.z }
    const swapped = stepPossession(this.seats, this.quaffle, {
      dt,
      pass: actions.pass,
      shootHeld: actions.shootHeld,
      flyers: [this.riderBody(0, aim), this.riderBody(1, aim)],
    })
    if (swapped) {
      this.camera.getWorldPosition(this.forward)
      const old = this.flyers[seatBefore]
      this.blendFrom.x = this.forward.x
      this.blendFrom.y = this.forward.y
      this.blendFrom.z = this.forward.z
      this.blendFrom.yaw = old.yaw
      this.blendFrom.pitch = old.pitch
      this.blendArmed = true
    }
    this.placeCamera(this.seats.seat)
    this.applyBlend()
    this.syncQuaffle()
    return swapped
  }

  private decayShake(dt: number): void {
    const state = this.seatState()
    this.shake = Math.max(this.shake * Math.exp(-3.5 * dt), state.scrape)
  }

  private loadMatch(): Promise<void> {
    return Promise.all([createHoops(), createQuaffleMesh()]).then(([hoops, ball]) => {
      this.world.add(hoops)
      this.quaffleMesh = ball
      ball.position.set(QUAFFLE.restart.x, QUAFFLE.restart.y, QUAFFLE.restart.z)
      this.scene.add(ball)
    })
  }

  private seatState(): FlightState {
    return this.flyers[this.seats.seat]
  }

  private rigFor(index: number): Object3D {
    return index === 0 ? this.rig : this.mateRig
  }

  private poseRigs(): void {
    for (let i = 0; i < 2; i++) {
      const rig = this.rigFor(i)
      const state = this.flyers[i]
      rig.position.set(state.x, state.y, state.z)
      const angles = rigAngles(state)
      rig.rotation.order = 'YXZ'
      rig.rotation.x = angles.x
      rig.rotation.y = angles.y
      rig.rotation.z = angles.z
      rig.updateMatrixWorld(true)
    }
  }

  private riderBody(index: number, aim: { x: number; y: number; z: number }): RiderBody {
    const state = this.flyers[index]
    const rig = this.rigFor(index)
    this.carryWorld.copy(this.carryLocal)
    rig.localToWorld(this.carryWorld)
    return {
      pos: { x: state.x, y: state.y, z: state.z },
      vel: flyerVelocity(state),
      nose: flightForward(state),
      anchor: { x: this.carryWorld.x, y: this.carryWorld.y, z: this.carryWorld.z },
      aim: { x: aim.x, y: aim.y, z: aim.z },
      speed: state.speed,
    }
  }

  private placeCamera(index: number): void {
    const state = this.flyers[index]
    const rig = this.rigFor(index)
    rig.attach(this.camera)
    const amp = FLIGHT.sway * (0.65 + Math.min(1, Math.abs(state.speed) / 40))
    const bob = this.reduced ? 0 : Math.sin(this.elapsed * 1.7) * amp
    const side = this.reduced ? 0 : Math.sin(this.elapsed * 0.85) * amp * 0.45
    const jx = this.reduced ? 0 : (Math.random() - 0.5) * this.shake * 0.05
    const cam = BROOM_AXIS.camera
    this.camera.position.set(cam.x + jx + side, cam.y + bob, cam.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.x = BROOM_AXIS.cameraPitch
    this.camera.rotation.y = 0
    this.camera.rotation.z = 0
    rig.updateMatrixWorld(true)
  }

  private applyBlend(): void {
    if (!this.blendArmed || this.seats.blend <= 0) {
      if (this.seats.blend <= 0) this.blendArmed = false
      return
    }
    const state = this.seatState()
    this.camera.updateMatrixWorld(true)
    this.camera.getWorldPosition(this.aim)
    const t = 1 - this.seats.blend / POSSESSION.blendSeconds
    const mixed = mixPose(
      this.blendFrom,
      { x: this.aim.x, y: this.aim.y, z: this.aim.z, yaw: state.yaw, pitch: state.pitch },
      t,
    )
    this.scene.attach(this.camera)
    this.camera.position.set(mixed.x, mixed.y, mixed.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.x = mixed.pitch + BROOM_AXIS.cameraPitch
    this.camera.rotation.y = -mixed.yaw
    this.camera.rotation.z = 0
    this.camera.updateMatrixWorld(true)
  }

  private finishCamera(dt: number, boosting: boolean): void {
    const state = this.seatState()
    const targetFov = FLIGHT.fov + (boosting ? FLIGHT.fovBoost : Math.min(4, Math.abs(state.speed) / 16))
    this.fov = damp(this.fov, this.reduced ? FLIGHT.fov : targetFov, 4, dt)
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
    simCamera.value.copy(this.camera.position)
    this.camera.getWorldPosition(simCamera.value)
    const fwd = flightForward(state)
    this.forward.set(fwd.x, fwd.y, fwd.z)
    this.tip.set(BROOM_AXIS.bristle.x, BROOM_AXIS.bristle.y, BROOM_AXIS.bristle.z)
    this.rigFor(this.seats.seat).localToWorld(this.tip)
    this.trails.update(dt, this.tip, this.forward, Math.abs(state.speed), boosting)
  }

  private syncQuaffle(): void {
    const mesh = this.quaffleMesh
    if (!mesh) return
    if (this.quaffle.carried && this.seats.carrier >= 0) {
      this.rigFor(this.seats.carrier).attach(mesh)
      mesh.position.set(QUAFFLE.carry.x, QUAFFLE.carry.y, QUAFFLE.carry.z)
      mesh.rotation.set(0, 0, 0)
      return
    }
    this.scene.attach(mesh)
    mesh.position.set(this.quaffle.x, this.quaffle.y, this.quaffle.z)
    mesh.rotation.set(this.quaffle.travel * 1.4, this.quaffle.travel * 0.6, 0)
  }

  private present(dt: number, boosting: boolean): void {
    this.finishCamera(dt, boosting)
    this.light()
    const state = this.seatState()
    const air = Math.hypot(state.speed, state.slip)
    const kick = boosting ? 1 : Math.max(0, (air - 24) / 34)
    this.pipeline.setKick(this.reduced ? kick * 0.25 : kick)
    this.pipeline.render()
    this.wind.apply(air, boosting)
    this.onFrame({
      boost: state.boost,
      speed: air,
      stall: state.stall,
      reset: state.reset / FLIGHT.resetSeconds,
      tier: this.tier,
      boosting,
      yaw: state.yaw,
      pitch: state.pitch,
      roll: state.roll,
      score: this.quaffle.score,
      charge: this.quaffle.carried ? Math.min(1, this.quaffle.charge / QUAFFLE.shotFullHold) : 0,
      carried: this.quaffle.carried,
      goal: this.quaffle.goalFlash,
    })
    this.adapt(dt)
    const mate = this.flyers[otherFlyer(this.seats.seat)]
    window.__fenice = {
      ready: true,
      tier: this.tier,
      score: this.quaffle.score,
      carried: this.quaffle.carried,
      x: state.x,
      y: state.y,
      z: state.z,
      yaw: state.yaw,
      speed: state.speed,
      seat: this.seats.seat,
      carrier: this.seats.carrier,
      blend: this.seats.blend,
      mateX: mate.x,
      mateY: mate.y,
      mateZ: mate.z,
    }
    if (!this.presented) {
      this.presented = true
      this.resolveReady?.()
      this.resolveReady = null
    }
  }

  private light(): void {
    const state = this.seatState()
    this.sunTarget.position.set(state.x, 0, state.z)
    this.sun.position.copy(this.sunTarget.position).addScaledVector(SUN_DIR, viewNow().sunDistance)
    this.sun.target.updateMatrixWorld()
  }

  /** The stadium group, fog, and camera follow the tuner. The broom rig does not. */
  private retuneWorld(next: number, prev: number): void {
    const k = next / prev
    this.world.scale.setScalar(next)
    pitchScaleUniform.value = next
    for (const flyer of this.flyers) {
      flyer.x *= k
      flyer.y *= k
      flyer.z *= k
    }
    this.blendFrom.x *= k
    this.blendFrom.y *= k
    this.blendFrom.z *= k
    if (!this.quaffle.carried) {
      this.quaffle.x *= k
      this.quaffle.y *= k
      this.quaffle.z *= k
    }
    const view = viewNow()
    const fog = this.scene.fog
    if (fog instanceof Fog) {
      fog.near = view.fogNear
      fog.far = view.fogFar
    }
    this.camera.far = view.cameraFar
    this.camera.updateProjectionMatrix()
    const shadow = this.sun.shadow.camera
    shadow.far = view.shadowFar
    shadow.left = -view.shadowSpan
    shadow.right = view.shadowSpan
    shadow.top = view.shadowSpan
    shadow.bottom = -view.shadowSpan
    shadow.updateProjectionMatrix()
  }

  private adapt(dt: number): void {
    if (this.shot || this.elapsed < 3.5) return
    this.samples.push(dt)
    if (this.samples.length < 40) return
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length
    this.samples = []
    if (avg > 0.022) this.pipeline.disableHeavy()
  }
}
