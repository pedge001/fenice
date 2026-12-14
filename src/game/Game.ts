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
import { FLIGHT, createFlightState, flightForward, stepFlight, type FlightState } from './flight'
import { Input } from './input'
import { Wind } from './audio'
import { createPipeline, type Pipeline } from './render/pipeline'
import { detectTier, profileFor, shotMode, type Tier } from './quality'
import { cc0Ready } from './world/assets'
import { createBroom } from './world/broom'
import { createHoops } from './world/hoops'
import { createPitch } from './world/pitch'
import { createSky } from './world/sky'
import { createStadium } from './world/stadium'
import { createLake, createMountains, createTerrain } from './world/terrain'
import { createTrees } from './world/trees'
import { SUN_DIR, VIEW_LAYER, simCamera, simTime } from './world/uniforms'
import { Trails } from './fx/trails'
import { damp } from './math'

export interface FrameInfo {
  boost: number
  speed: number
  stall: number
  reset: number
  tier: Tier
  boosting: boolean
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
  private fov = 68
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
    lever: HTMLElement,
    leverThumb: HTMLElement,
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
    this.renderer.toneMappingExposure = 0.9
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatioCap))
    this.renderer.shadowMap.enabled = quality.shadows
    this.renderer.shadowMap.type = PCFShadowMap
    this.camera = new PerspectiveCamera(68, 1, 0.06, 1600)
    this.camera.position.set(0, 0.58, 0.22)
    this.camera.rotation.set(-0.16, 0, 0)
    this.scene.fog = new Fog(0xb9c4dc, 160, 980)
    const hemi = new HemisphereLight(0x9eb4ee, 0x3a2a22, 0.42)
    hemi.layers.enable(VIEW_LAYER)
    this.scene.add(hemi)
    this.sun = new DirectionalLight(0xffd7a4, 2.45)
    this.sun.layers.set(0)
    this.sun.castShadow = quality.shadows
    this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize)
    this.sun.shadow.camera.near = 12
    this.sun.shadow.camera.far = 260
    const span = 78
    this.sun.shadow.camera.left = -span
    this.sun.shadow.camera.right = span
    this.sun.shadow.camera.top = span
    this.sun.shadow.camera.bottom = -span
    this.sun.shadow.bias = -0.00025
    this.sun.shadow.normalBias = 0.04
    this.scene.add(this.sun)
    this.scene.add(this.sunTarget)
    this.sun.target = this.sunTarget
    const rim = new DirectionalLight(0x7380d4, 0.45)
    rim.position.copy(SUN_DIR).multiplyScalar(-90)
    rim.layers.set(0)
    this.scene.add(rim)
    const viewKey = new DirectionalLight(0xfff1dc, 1.25)
    viewKey.position.set(3, 7, 5)
    viewKey.layers.set(VIEW_LAYER)
    this.scene.add(viewKey)
    const viewFill = new DirectionalLight(0x8ea0d8, 0.45)
    viewFill.position.set(-4, 2, -3)
    viewFill.layers.set(VIEW_LAYER)
    this.scene.add(viewFill)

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
    this.input = new Input(canvas, stick, stickThumb, lever, leverThumb, boost)
    this.resize()
    window.addEventListener('resize', this.resize)
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    this.prepared = cc0Ready
      .catch((err: unknown) => {
        console.warn('textures', err)
      })
      .then(() => this.renderer.compileAsync(this.scene, this.camera))
      .then(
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
    const kick = boosting ? 1 : Math.max(0, (this.state.speed - 24) / 34)
    this.pipeline.setKick(this.reduced ? kick * 0.25 : kick)
    this.pipeline.render()
    this.renderViewModel()
    this.wind.apply(Math.abs(this.state.speed), boosting)
    this.onFrame({
      boost: this.state.boost,
      speed: Math.abs(this.state.speed),
      stall: Math.min(1, this.state.stall / FLIGHT.stallHold),
      reset: this.state.reset / FLIGHT.resetSeconds,
      tier: this.tier,
      boosting,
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
    this.rig.rotation.order = 'YXZ'
    this.rig.rotation.y = s.yaw
    this.rig.rotation.x = -s.pitch
    this.rig.rotation.z = -s.roll
    const bob = this.reduced ? 0 : Math.sin(this.elapsed * (1.4 + Math.abs(s.speed) * 0.03)) * 0.018
    this.shake = Math.max(this.shake * Math.exp(-3.5 * dt), s.scrape)
    const jx = this.reduced ? 0 : (Math.random() - 0.5) * this.shake * 0.05
    const kickShake = boosting && !this.reduced ? 0.012 : 0
    this.camera.position.set(jx, 0.5 + bob + (Math.random() - 0.5) * kickShake, 0.06)
    this.rig.updateMatrixWorld(true)
    const targetFov = 68 + (boosting ? 16 : Math.min(3, Math.abs(s.speed) / 18))
    this.fov = damp(this.fov, this.reduced ? 68 : targetFov, 4, dt)
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
    simCamera.value.copy(this.camera.position)
    this.camera.getWorldPosition(simCamera.value)
    const fwd = flightForward(s)
    this.forward.set(fwd.x, fwd.y, fwd.z)
    this.tip.set(0, -0.32, 1.05)
    this.rig.localToWorld(this.tip)
    this.trails.update(dt, this.tip, this.forward, Math.abs(s.speed), boosting)
  }

  private renderViewModel(): void {
    this.renderer.autoClear = false
    this.renderer.clearDepth()
    this.camera.layers.set(VIEW_LAYER)
    this.renderer.render(this.scene, this.camera)
    this.camera.layers.set(0)
    this.renderer.autoClear = true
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
