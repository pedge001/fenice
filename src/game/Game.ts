import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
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
import { FLIGHT, createFlightState, flightForward, rigAngles, stepFlight, type FlightState } from './flight'
import { Input } from './input'
import { Wind } from './audio'
import { createPipeline, type Pipeline } from './render/pipeline'
import { detectTier, profileFor, shotMode, type Tier } from './quality'
import { createBroom } from './world/broom'
import { createHoops } from './world/hoops'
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
    this.scene.add(createHoops())

    this.rig.add(createBroom(quality))
    this.rig.add(this.camera)
    this.scene.add(this.rig)
    this.trails = new Trails(this.scene, this.camera, quality)
    this.pipeline = createPipeline(this.renderer, this.scene, this.camera, quality)
    this.input = new Input(canvas, stick, stickThumb, thrust, brake, boost)
    this.resize()
    window.addEventListener('resize', this.resize)
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    this.prepared = this.renderer.compileAsync(this.scene, this.camera).then(
      () => undefined,
      (err: unknown) => {
        console.warn('compileAsync', err)
      },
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
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016)
    this.last = now
    this.elapsed += dt
    simTime.value = 14 + this.elapsed
    const cmd = this.input.frame()
    if (this.input.touched) this.wind.unlock()
    stepFlight(this.state, cmd, dt)
    const boosting = cmd.boost && this.state.boost > 0.03
    this.pose(dt, boosting)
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
    })
    this.adapt(dt)
    if (!this.presented) {
      this.presented = true
      window.__fenice = { ready: true, tier: this.tier }
      this.resolveReady?.()
      this.resolveReady = null
    }
    if (this.running) this.raf = requestAnimationFrame(this.frame)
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
