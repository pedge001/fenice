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
import { FLIGHT, createFlightState, flightForward, flightRight, rigAngles, stepFlight, type FlightState } from './flight'
import { applyCarrySpeed, createQuaffleState, QUAFFLE, stepQuaffle, type QuaffleState } from './quaffle'
import { Input } from './input'
import { Wind } from './audio'
import { createPipeline, type Pipeline } from './render/pipeline'
import { detectTier, profileFor, shotMode, type Tier } from './quality'
import { createBroom } from './world/broom'
import { createHoops } from './world/hoops'
import { createQuaffleMesh } from './world/quaffle-mesh'
import { createPitch } from './world/pitch'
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
  private readonly camera: PerspectiveCamera
  private readonly input: Input
  private readonly state: FlightState = createFlightState()
  private readonly wind = new Wind()
  private readonly pipeline: Pipeline
  private readonly rig = new Object3D()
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
    this.camera = new PerspectiveCamera(FLIGHT.fov, 1, 0.06, 1600)
    this.camera.position.set(BROOM_AXIS.camera.x, BROOM_AXIS.camera.y, BROOM_AXIS.camera.z)
    this.camera.rotation.set(BROOM_AXIS.cameraPitch, 0, 0)
    this.scene.fog = new Fog(0xf2c6a4, 78, 680)
    this.scene.add(new HemisphereLight(0xc9d6ff, 0x7a5436, 0.78))
    this.sun = new DirectionalLight(0xffe2b6, 2.7)
    this.sun.castShadow = quality.shadows
    this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize)
    this.sun.shadow.camera.near = 12
    this.sun.shadow.camera.far = 260
    const span = 52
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
    this.scene.add(sky)
    this.scene.add(createTerrain(quality))
    this.scene.add(createLake())
    this.scene.add(createMountains())
    const trees = createTrees(quality)
    if (trees) this.scene.add(trees)
    this.scene.add(createPitch())
    this.scene.add(createStadium(quality))

    this.rig.add(createBroom(quality))
    this.rig.add(this.camera)
    this.scene.add(this.rig)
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
    if (this.shot) window.__fenicePlace = (pose) => this.placeForShot(pose)
  }

  /** Used by `?shot=1` captures. It does not change a normal visit. */
  private placeForShot(pose: {
    x: number
    y: number
    z: number
    yaw: number
    pitch?: number
    speed?: number
    carried?: boolean
    ball?: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number }
  }): void {
    this.state.x = pose.x
    this.state.y = pose.y
    this.state.z = pose.z
    this.state.yaw = pose.yaw
    this.state.pitch = pose.pitch ?? 0.06
    this.state.speed = pose.speed ?? 16
    this.state.vy = 0
    this.state.slip = 0
    this.state.roll = 0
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
      return
    }
    ball.carried = false
    if (!pose.ball) return
    ball.x = pose.ball.x
    ball.y = pose.ball.y
    ball.z = pose.ball.z
    ball.vx = pose.ball.vx ?? 0
    ball.vy = pose.ball.vy ?? 0
    ball.vz = pose.ball.vz ?? 0
    ball.lock = 0.35
  }

  private tick(now: number): void {
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016)
    this.last = now
    this.elapsed += dt
    simTime.value = 14 + this.elapsed
    const cmd = this.input.frame()
    const actions = this.input.takeActions()
    if (this.input.touched) this.wind.unlock()
    const boostBefore = this.state.boost
    if (this.quaffle.carried) applyCarrySpeed(this.state, cmd, boostBefore)
    stepFlight(this.state, cmd, dt)
    if (this.quaffle.carried) applyCarrySpeed(this.state, cmd, boostBefore)
    const boosting = cmd.boost && this.state.boost > 0.03
    this.pose(dt, boosting)
    this.stepBall(dt, actions)
    this.light()
    const air = Math.hypot(this.state.speed, this.state.slip)
    const kick = boosting ? 1 : Math.max(0, (air - 24) / 34)
    this.pipeline.setKick(this.reduced ? kick * 0.25 : kick)
    this.pipeline.render()
    this.wind.apply(air, boosting)
    this.onFrame({
      boost: this.state.boost,
      speed: air,
      stall: this.state.stall,
      reset: this.state.reset / FLIGHT.resetSeconds,
      tier: this.tier,
      boosting,
      yaw: this.state.yaw,
      pitch: this.state.pitch,
      roll: this.state.roll,
      score: this.quaffle.score,
      charge: this.quaffle.carried ? Math.min(1, this.quaffle.charge / QUAFFLE.shotFullHold) : 0,
      carried: this.quaffle.carried,
      goal: this.quaffle.goalFlash,
    })
    this.adapt(dt)
    window.__fenice = {
      ready: true,
      tier: this.tier,
      score: this.quaffle.score,
      carried: this.quaffle.carried,
      x: this.state.x,
      y: this.state.y,
      z: this.state.z,
      yaw: this.state.yaw,
      speed: this.state.speed,
    }
    if (!this.presented) {
      this.presented = true
      this.resolveReady?.()
      this.resolveReady = null
    }
  }

  private loadMatch(): Promise<void> {
    return Promise.all([createHoops(), createQuaffleMesh()]).then(([hoops, ball]) => {
      this.scene.add(hoops)
      this.quaffleMesh = ball
      ball.position.set(QUAFFLE.restart.x, QUAFFLE.restart.y, QUAFFLE.restart.z)
      this.scene.add(ball)
    })
  }

  private stepBall(dt: number, actions: { pass: boolean; shootHeld: boolean }): void {
    const s = this.state
    this.rig.updateMatrixWorld(true)
    this.carryWorld.copy(this.carryLocal)
    this.rig.localToWorld(this.carryWorld)
    this.camera.getWorldDirection(this.aim)
    const nose = flightForward(s)
    const right = flightRight(s)
    stepQuaffle(this.quaffle, {
      dt,
      anchor: { x: this.carryWorld.x, y: this.carryWorld.y, z: this.carryWorld.z },
      aim: { x: this.aim.x, y: this.aim.y, z: this.aim.z },
      nose,
      rider: { x: s.x, y: s.y, z: s.z },
      riderVel: {
        x: nose.x * s.speed + right.x * s.slip,
        y: nose.y * s.speed + s.vy,
        z: nose.z * s.speed + right.z * s.slip,
      },
      carrierSpeed: s.speed,
      pass: actions.pass,
      shootHeld: actions.shootHeld,
    })
    const mesh = this.quaffleMesh
    if (!mesh) return
    if (this.quaffle.carried) {
      this.rig.attach(mesh)
      mesh.position.set(QUAFFLE.carry.x, QUAFFLE.carry.y, QUAFFLE.carry.z)
      mesh.rotation.set(0, 0, 0)
    } else {
      this.scene.attach(mesh)
      mesh.position.set(this.quaffle.x, this.quaffle.y, this.quaffle.z)
      mesh.rotation.set(this.quaffle.travel * 1.4, this.quaffle.travel * 0.6, 0)
    }
  }

  private pose(dt: number, boosting: boolean): void {
    const s = this.state
    this.rig.position.set(s.x, s.y, s.z)
    const rig = rigAngles(s)
    this.rig.rotation.order = 'YXZ'
    this.rig.rotation.x = rig.x
    this.rig.rotation.y = rig.y
    this.rig.rotation.z = rig.z
    const amp = FLIGHT.sway * (0.65 + Math.min(1, Math.abs(s.speed) / 40))
    const bob = this.reduced ? 0 : Math.sin(this.elapsed * 1.7) * amp
    const side = this.reduced ? 0 : Math.sin(this.elapsed * 0.85) * amp * 0.45
    this.shake = Math.max(this.shake * Math.exp(-3.5 * dt), s.scrape)
    const jx = this.reduced ? 0 : (Math.random() - 0.5) * this.shake * 0.05
    const cam = BROOM_AXIS.camera
    this.camera.position.set(cam.x + jx + side, cam.y + bob, cam.z)
    this.camera.rotation.x = BROOM_AXIS.cameraPitch
    this.rig.updateMatrixWorld(true)
    const targetFov = FLIGHT.fov + (boosting ? FLIGHT.fovBoost : Math.min(4, Math.abs(s.speed) / 16))
    this.fov = damp(this.fov, this.reduced ? FLIGHT.fov : targetFov, 4, dt)
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
    simCamera.value.copy(this.camera.position)
    this.camera.getWorldPosition(simCamera.value)
    const fwd = flightForward(s)
    this.forward.set(fwd.x, fwd.y, fwd.z)
    this.tip.set(BROOM_AXIS.bristle.x, BROOM_AXIS.bristle.y, BROOM_AXIS.bristle.z)
    this.rig.localToWorld(this.tip)
    this.trails.update(dt, this.tip, this.forward, Math.abs(s.speed), boosting)
  }

  private light(): void {
    this.sunTarget.position.set(this.state.x, 0, this.state.z)
    this.sun.position.copy(this.sunTarget.position).addScaledVector(SUN_DIR, 110)
    this.sun.target.updateMatrixWorld()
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
