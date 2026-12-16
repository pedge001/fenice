import { BallFocus } from './ball-focus'
import { AdaptiveQuality } from './render/adaptive'
import { meadow } from './world/downwash'
import { Trials } from './trials'
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Group,
  Mesh,
  MeshStandardMaterial,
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
import { Training, type Drill } from './training'
import { shotVelocity, passExitSpeed } from './quaffle'
import { riderPoint, passLead, receivePoint } from './possession'
import {
  FLIGHT,
  boostEngaged,
  createFlightState,
  flightForward,
  rigAngles,
  type FlightCmd,
  type FlightState,
} from './flight'
import { createPredictor, predictStep, previewFlight, reconcile, sampleRemote, stateFromSnapshot, type Predictor, type RemoteSample } from '../net/predict'
import { spawnForSeat } from '../net/rooms'
import { type AiLevel, TICK_DT, type MatchSnapshot, type RiderSnapshot } from '../net/types'
import { stepRiderFlight, createQuaffleState, QUAFFLE, shotMeter, type QuaffleState } from './quaffle'
import {
  applyKnock,
  createBludgers,
  createRiderGuards,
  createSwing,
  dropFromHit,
  rescaleBludgers,
  scaleStick,
  stepBludgers,
  type BludgerState,
} from './bludger'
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
import { Input, type ActionCmd } from './input'
import { FlightPath } from './fx/flight-path'
import { FlightFeel } from './fx/feel'
import { createPipeline, type Pipeline } from './render/pipeline'
import { detectTier, profileFor, shotMode, type Tier } from './quality'
import { createBat, batPose } from './world/bat'
import { createBludgerMesh } from './world/bludger-mesh'
import { Rider } from './world/rider'
import { createBroom, FIRST_PERSON_OFFSET } from './world/broom'
import { ARENA } from './arena'
import { createHoops } from './world/hoops'
import { createQuaffleMesh } from './world/quaffle-mesh'
import { createPitch, pitchScaleUniform, riderGround } from './world/pitch'
import { getWorldScale, onWorldScale, viewNow } from './scale'
import { createSky } from './world/sky'
import { createSparks } from './world/sparks'
import { createStadium } from './world/stadium'
import { createLake, createMountains, createTerrain } from './world/terrain'
import { createTrees } from './world/trees'
import { createTown } from './world/town'
import { SUN_DIR, crowdCheer, simCamera, simTime, stadiumTime } from './world/uniforms'
import { Trails } from './fx/trails'
import { clamp, damp } from './math'
import { SEAT_PLAN, matchSpawn, planBySeat, passingTarget, teammateSeat } from './match-plan'
import { MatchSim } from './match'
import {
  BALL_BOX,
  BALL_GAP,
  CUE_BOX,
  MATE_MARK_LIFT,
  goalBearing,
  offscreenBallCues,
  passTarget,
  placeScreenCue,
  type BallCue,
  type BallSpot,
  type CueBox,
  type ScreenCue,
} from './markers'
import {
  controlledFlyer,
  createSnitchState,
  matchScore,
  resetSnitch,
  stepSnitch,
  type SeatRole,
} from './snitch'
import { createSnitchView, type SnitchView } from './world/snitch-mesh'

export interface FrameInfo {
  owner: string
  threat: string
  guide: { x: number; y: number }[]
  lead: boolean
  stats: MatchSnapshot['stats']
  respawn: number
  boost: number
  speed: number
  hovering: boolean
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
  /** Seconds of the incoming flash still showing. */
  warn: number
  /** Seconds of the hit flash still showing. */
  flash: number
  role: SeatRole
  snitchSpeed: number
  snitchLive: boolean
  matchOver: boolean
  /** Seconds of the catch call still showing. */
  catch: number
  /** Seconds left on the local steal window. The server owns this in a room. */
  tackle: number
  tackleCool: number
  /** Seconds left on the local hoop shrink. */
  defend: number
  mark: { x: number; y: number; inView: boolean; dist: number } | null
  /** Teammate cue. `pass` is the hold highlight. Team and carrier come from the caller. */
  mate: { x: number; y: number; inView: boolean; angle: number; team: 0 | 1; pass: boolean } | null
  /** Off-screen balls only. Positions are the ones already copied from the server, or the solo sim. */
  balls: BallCue[]
  match: {
    phase: MatchSnapshot['phase']
    clock: number
    countdown: number
    scores: [number, number]
    roleLabel: string
    team: 0 | 1
    goalTeam: -1 | 0 | 1
    catchPoints: number
    catchTeam: -1 | 0 | 1
    winner: -1 | 0 | 1
    reason: string
    banner: string
    snitchSpeed: number
    snitchLive: boolean
  } | null
}

export class Game {
  readonly tier: Tier
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly world = new Group()
  private readonly camera: PerspectiveCamera
  private readonly grass: ReturnType<typeof meadow> | null
  private readonly focus = new BallFocus()
  readonly trials: Trials
  private readonly input: Input
  private readonly flyers: [FlightState, FlightState] = [createFlightState(), createFlightState()]
  private readonly seats = createSeatFollow()
  private readonly wake = new FlightPath()
  private readonly feel: FlightFeel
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
  private readonly snitch = createSnitchState()
  private readonly snitchView: SnitchView = createSnitchView()
  private role: SeatRole = 'field'
  private seekerFlyer = 0
  private readonly mote = new Vector3()
  private readonly bludgers: [BludgerState, BludgerState] = createBludgers()
  private readonly bludgerMeshes: [Group, Group]
  private readonly bat: Group
  private readonly swing = createSwing()
  private readonly guards = createRiderGuards()
  private hitKick = 0
  private flash = 0
  /** Set while a room owns this flyer. Solo flight reads the real seat instead. */
  private onlinePose: FlightState | null = null
  private predictor: Predictor | null = null
  private onlineAcc = 0
  private onlineBoost = false
  private selfId = ''
  private readonly mounts: Object3D[]
  private readonly sleeves: Object3D[]
  private readonly gloves: Object3D[]
  private readonly riders = [new Rider(), new Rider()]
  private readonly remoteRiders: Rider[] = []
  private readonly tags = SEAT_PLAN.slice(1).map(() => {
    const tag = document.createElement('span')
    tag.className = 'rider-tag'
    tag.hidden = true
    document.querySelector('#hud')!.append(tag)
    return tag
  })
  private readonly remotes = new Map<string, (RemoteSample & { seat: number })[]>()
  private readonly remoteRigs: Object3D[] = []
  private onNetInput: ((cmd: FlightCmd, seq: number, action: ActionCmd) => void) | null = null
  private netMatch: MatchSnapshot | null = null
  private onlineSeat = 0
  private readonly carryLocal = new Vector3()
  private readonly carryWorld = new Vector3()
  private readonly aim = new Vector3()
  private readonly blendFrom: ViewPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  private blendArmed = false
  private shotHold = false
  /** Seconds the local shoot control has been down. The bar reads this while it is held. */
  private fingerHold = 0
  /** Steal-window seconds for a still. A live match uses the server snapshot. */
  private tacklePaint = 0
  private readonly adaptive = new AdaptiveQuality()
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
    bat: HTMLElement,
    seeker: HTMLElement,
    tackle: HTMLElement,
    defend: HTMLElement,
    private readonly onFrame: (info: FrameInfo) => void,
  ) {
    this.flyers[1] = createTeammateState(this.flyers[0])
    this.tier = detectTier()
    const quality = profileFor(this.tier)
    this.shot = shotMode()
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.feel = new FlightFeel(this.reduced)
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
    this.scene.fog = new Fog(0xd79070, view.fogNear, view.fogFar)
    this.scene.add(new HemisphereLight(0xc5ceff, 0xd19064, 0.88))
    this.sun = new DirectionalLight(0xffb262, 5.4)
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
    const rim = new DirectionalLight(0x9faeff, 0.72)
    rim.position.copy(SUN_DIR).multiplyScalar(-90)
    this.scene.add(rim)

    const lighting = createSky(quality).then((sky) => {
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
      this.world.add(sky)
    })
    this.world.name = 'world'
    this.world.scale.setScalar(getWorldScale())
    this.world.add(createTerrain(quality))
    this.world.add(createLake())
    this.world.add(createMountains())
    this.world.add(createTown(quality))
    const trees = createTrees(quality)
    if (trees) this.world.add(trees)
    this.world.add(createPitch())
    this.grass = this.reduced ? null : meadow(quality.tier === 'low' ? 3600 : 12000)
    if (this.grass) this.scene.add(this.grass.mesh)
    this.world.add(createStadium(quality))
    if (!this.reduced) this.world.add(createSparks(quality.embers * 24))
    this.scene.add(this.world, this.wake.line)
    onWorldScale((next, prev) => this.retuneWorld(next, prev))

    const broom = createBroom(quality)
    this.rig.add(broom, this.riders[0])
    this.rig.add(this.camera)
    this.scene.add(this.rig)
    const mateBroom = broom.clone()
    mateBroom.name = 'teammate'
    this.mounts = [broom, mateBroom]
    this.sleeves = this.mounts.map((model) => model.getObjectByName('first-person')!)
    this.gloves = this.mounts.map((model) => model.getObjectByName('free-hand')!)
    this.mateRig.name = 'teammate-rig'
    this.mateRig.add(mateBroom, this.riders[1])
    this.scene.add(this.mateRig)
    for (let i = 0; i < SEAT_PLAN.length - 1; i++) {
      const remote = new Object3D()
      remote.name = 'room-rider'
      remote.visible = false
      const rider = new Rider()
      const mount = broom.clone()
      mount.remove(mount.getObjectByName('first-person')!)
      remote.add(mount, rider)
      this.remoteRiders.push(rider)
      this.scene.add(remote)
      this.remoteRigs.push(remote)
    }
    this.bat = createBat()
    this.rig.add(this.bat)
    this.bludgerMeshes = [createBludgerMesh(0), createBludgerMesh(1)]
    this.scene.add(this.bludgerMeshes[0])
    this.scene.add(this.bludgerMeshes[1])
    this.scene.add(this.snitchView.root)
    this.trails = new Trails(this.scene, this.camera, quality)
    this.pipeline = createPipeline(this.renderer, this.scene, this.camera, quality)
    this.input = new Input(canvas, stick, stickThumb, thrust, brake, boost, pass, shoot, bat, seeker, tackle, defend)
    this.trials = new Trials(this.scene, broom, (active) => {
      this.rematch()
      if (active) this.feel.sound.unlock()
      this.mateRig.visible = !active
      if (this.quaffleMesh) this.quaffleMesh.visible = !active
      for (const mesh of this.bludgerMeshes) mesh.visible = !active
      this.snitchView.root.visible = !active
      this.bat.visible = false
    }, (finish) => this.feel.sound.play(finish ? 'goal' : 'catch', 0, 1))
    this.carryLocal.set(QUAFFLE.carry.x, QUAFFLE.carry.y, QUAFFLE.carry.z)
    this.resize()
    window.addEventListener('resize', this.resize)
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    this.prepared = Promise.all([lighting, this.loadMatch()]).then(() => {
      if (this.quaffleMesh) this.feel.replay.prepare(this.world, this.quaffleMesh, this.scene)
      return this.renderer.compileAsync(this.scene, this.camera).then(
        () => undefined,
        (err: unknown) => console.warn('compileAsync', err),
      )
    })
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
    this.feel.sound.unlock()
    return this.feel.sound.toggle()
  }

  /** The room session sends each predicted command. Solo flight does not call this. */
  bindNet(send: (cmd: FlightCmd, seq: number, action: ActionCmd) => void): void {
    this.onNetInput = send
  }

  private paused = false
  pauseSolo(value: boolean) {
    if (!this.solo) return
    this.paused = value
    this.input.resetInput()
  }

  solo: MatchSim | null = null
  startSolo(level: AiLevel, seat = 0) {
    this.enterOnline(String(seat), seat)
    this.shotHold = false
    this.fingerHold = 0
    this.solo = new MatchSim(SEAT_PLAN.map(p => matchSpawn(p.seat)), SEAT_PLAN.map(p => p.seat !== seat), level)
    this.syncLocal()
  }

  practice: Training | null = null
  train(drill: Drill) {
    const practice = new Training(drill)
    this.enterOnline(String(practice.seat), practice.seat)
    this.fingerHold = 0
    this.practice = practice
    this.shotHold = false
    this.syncLocal()
  }
  private syncLocal() {
    const sim = this.solo ?? this.practice?.sim
    if (!sim || !this.predictor) return
    const riders = sim.states.map((s, seat) => ({ ...s, seat, id: String(seat), seq: 0 }))
    this.predictor.state = { ...sim.states[this.onlineSeat] }
    this.applyNetState({ riders, match: sim.view() })
  }

  /** Both solo and network matches use the same match HUD. */
  inMatch(): boolean {
    return this.netMatch !== null
  }

  /** Switch the camera onto the server seat. The solo ball and teammate wait. */
  enterOnline(playerId: string, seat: number): void {
    this.input.steering.cancel()
    this.feel.reset()
    this.wake.clear()
    this.paused = false
    this.solo = null
    this.practice = null
    this.selfId = playerId
    this.onlineSeat = seat
    this.netMatch = null
    this.predictor = createPredictor(spawnForSeat(seat))
    this.onlinePose = this.predictor.state
    this.onlineAcc = 0
    this.remotes.clear()
    this.blendArmed = false
    this.seats.blend = 0
    this.mateRig.visible = false
    for (const rig of this.remoteRigs) rig.visible = false
  }

  /** A lobby seat change. The match itself ignores this and keeps the server pose. */
  retargetSeat(seat: number): void {
    this.onlineSeat = seat
    if (!this.predictor || this.netMatch) return
    this.predictor = createPredictor(spawnForSeat(seat))
    this.onlinePose = this.predictor.state
    this.onlineAcc = 0
  }

  leaveOnline(): void {
    this.input.steering.cancel()
    this.feel.reset()
    this.wake.clear()
    this.paused = false
    this.solo = null
    this.practice = null
    this.predictor = null
    this.onlinePose = null
    this.selfId = ''
    this.netMatch = null
    this.onlineSeat = 0
    this.onlineAcc = 0
    this.remotes.clear()
    this.mateRig.visible = true
    this.onlineBoost = false
    for (const rig of this.remoteRigs) rig.visible = false
  }

  /** Record server poses. The local flyer reconciles; the match objects are copied. */
  applyNetState(
    msg: { riders: RiderSnapshot[]; match?: MatchSnapshot | null },
    now = performance.now() / 1000,
  ): void {
    const predictor = this.predictor
    if (!predictor) return
    const riders = msg.riders
    const previous = this.netMatch
    this.netMatch = msg.match ?? null
    const net = this.netMatch
    if (net && (!previous || (net.phase === 'countdown' && previous.phase !== 'countdown'))) this.feel.reset()
    if (net) {
      this.feel.ball(
        now,
        net.quaffle,
        net.carrier,
        this.onlineSeat,
        net.releases ?? 0,
        net.releaseKind ?? 'shot',
        net.goal,
        net.crossing,
        net.goalTeam,
        true,
      )
      if (previous && (net.impacts?.[this.onlineSeat] ?? 0) > (previous.impacts?.[this.onlineSeat] ?? 0)) {
        this.flash = 0.35
        this.feel.event('hit')
      }
    }
    const phase = this.netMatch?.phase
    const seen = new Set<string>()
    for (const rider of riders) {
      seen.add(rider.id)
      if (rider.id === this.selfId) {
        if (phase === 'countdown' || phase === 'over') {
          predictor.state = stateFromSnapshot(rider)
          predictor.history = []
          if (rider.seq > predictor.seq) predictor.seq = rider.seq
        } else {
          reconcile(predictor, rider)
        }
        this.onlinePose = predictor.state
        continue
      }
      const sample = {
        seat: rider.seat,
        t: now,
        x: rider.x,
        y: rider.y,
        z: rider.z,
        yaw: rider.yaw,
        pitch: rider.pitch,
        roll: rider.roll,
        speed: rider.speed,
        slip: rider.slip,
        vy: rider.vy,
      }
      const buffer = this.remotes.get(rider.id) ?? []
      buffer.push(sample)
      while (buffer.length > 40) buffer.shift()
      this.remotes.set(rider.id, buffer)
    }
    for (const id of this.remotes.keys()) {
      if (!seen.has(id)) this.remotes.delete(id)
    }
    this.copyMatchVisuals()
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
      window.__fenicePlayBat = () => this.playBatForShot()
      window.__fenicePlayKnock = () => this.playKnockForShot()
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
    /** Seconds of shoot hold for a still. Shot captures only. */
    charge?: number
    seat?: number
    ball?: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number }
    role?: SeatRole
    snitch?: { x: number; y: number; z: number; yaw?: number; speed?: number; caught?: boolean }
    mate?: { x: number; y: number; z: number }
    /** Shot stills only. Shows the steal window for this many seconds. */
    tackle?: number
    /** Shot stills only. Puts the quaffle on the other flyer. */
    mateCarried?: boolean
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
    if (pose.mate) {
      this.flyers[1].x = pose.mate.x
      this.flyers[1].y = pose.mate.y
      this.flyers[1].z = pose.mate.z
    }
    this.seats.seat = pose.seat ?? 0
    this.seats.blend = 0
    this.seats.passTo = -1
    this.seats.passTime = 0
    this.blendArmed = false
    const ball = this.quaffle
    ball.charge = typeof pose.charge === 'number' && Number.isFinite(pose.charge) ? Math.max(0, pose.charge) : 0
    ball.passFlight = false
    ball.lob = -1
    if (pose.carried) {
      ball.carried = true
      ball.lock = 0
      ball.vx = 0
      ball.vy = 0
      ball.vz = 0
      this.seats.carrier = this.seats.seat
    } else if (pose.mateCarried) {
      ball.carried = true
      ball.lock = 0
      ball.vx = 0
      ball.vy = 0
      ball.vz = 0
      this.seats.carrier = 1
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
    if (pose.role === 'field' || pose.role === 'seeker') {
      this.role = pose.role
      if (pose.role === 'seeker') this.seekerFlyer = this.seats.seat
    }
    if (pose.snitch) {
      const mote = this.snitch
      mote.live = true
      mote.x = pose.snitch.x
      mote.y = pose.snitch.y
      mote.z = pose.snitch.z
      mote.yaw = pose.snitch.yaw ?? 0
      mote.speed = pose.snitch.speed ?? 28
      mote.wait = 10
      mote.contact = 0
      mote.vx = Math.sin(mote.yaw) * mote.speed
      mote.vy = 0
      mote.vz = -Math.cos(mote.yaw) * mote.speed
      mote.caught = !!pose.snitch.caught
      mote.over = mote.caught
      mote.flash = mote.caught ? 1.6 : 0
      mote.banked = mote.caught ? this.quaffle.score : 0
      this.snitchView.seedTrail(mote.x, mote.y, mote.z, mote.yaw)
    }
    if (pose.hold !== false) this.shotHold = true
    if (typeof pose.tackle === 'number' && Number.isFinite(pose.tackle)) this.tacklePaint = Math.max(0, pose.tackle)
  }

  /** Starts another flight after a catch. The bat and the flight model are unchanged. */
  rematch(): void {
    this.input.steering.cancel()
    this.feel.reset()
    this.wake.clear()
    Object.assign(this.flyers[0], createFlightState())
    Object.assign(this.flyers[1], createTeammateState(this.flyers[0]))
    Object.assign(this.seats, createSeatFollow())
    Object.assign(this.quaffle, createQuaffleState())
    const fresh = createBludgers()
    Object.assign(this.bludgers[0], fresh[0])
    Object.assign(this.bludgers[1], fresh[1])
    this.swing.time = -1
    this.swing.struck = []
    for (const guard of this.guards) {
      guard.stick = 1
      guard.stickTime = 0
      guard.warn = 0
    }
    resetSnitch(this.snitch)
    this.snitchView.clear()
    this.role = 'field'
    this.seekerFlyer = 0
    this.blendArmed = false
    this.shotHold = false
    this.flash = 0
    this.hitKick = 0
  }

  /** Steps a pass until the seat swaps, then lets the camera blend finish. Shot captures only. */
  private playPassForShot(): { seat: number; carrier: number; carried: boolean } {
    const idle = idleCommand()
    this.shotHold = false
    for (let i = 0; i < 240; i++) {
      const swapped = this.stepWorld(0.016, idle, { pass: i === 0, shootHeld: false, bat: false })
      if (swapped && this.quaffle.carried) break
    }
    for (let i = 0; i < 24; i++) this.stepWorld(0.016, idle, { pass: false, shootHeld: false, bat: false })
    this.shotHold = true
    return { seat: this.seats.seat, carrier: this.seats.carrier, carried: this.quaffle.carried }
  }

  private tick(now: number): void {
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016)
    this.last = now
    if (this.paused) return
    this.elapsed += dt
    simTime.value = 14 + this.elapsed
    stadiumTime.value = this.reduced ? 14 : simTime.value
    if (this.trials.active) {
      this.input.takeActions()
      this.input.defense()
      const state = this.trials.tick(now, (speed, countdown) => {
        if (countdown) this.input.steering.cancel()
        return this.input.frame(true, speed, TICK_DT)
      })
      if (!state) return
      Object.assign(this.flyers[0], state)
      this.poseRigs()
      this.placeCamera(0)
      this.present(dt, this.trials.boosting)
      return
    }
    // Hold a stable view from the stands while visitors choose a mode.
    if (!this.predictor && !this.shot && document.body.classList.contains('room-open')) {
      const scale = getWorldScale()
      Object.assign(this.flyers[0], { x: 0, y: 20 * scale, z: 9 * scale, yaw: -.09, pitch: -.1, speed: 0 })
      this.poseRigs()
      this.placeCamera(0)
      this.present(dt, false)
      return
    }
    if (this.shotHold) {
      this.poseRigs()
      this.placeCamera(this.seats.seat)
      this.applyBlend()
      this.syncQuaffle()
      this.syncBludgers()
      this.poseBat()
      this.syncSnitch()
      this.present(dt, false)
      return
    }
    if (this.predictor) {
      this.tickOnline(dt)
      return
    }
    const cmd = this.input.frame(true, this.seatState().speed, dt)
    const actions = this.input.takeActions()
    this.noteShot(actions)
    this.input.defense()
    if (actions.seeker) this.toggleRole()
    if (this.input.touched) this.feel.sound.unlock()
    this.stepWorld(dt, cmd, actions)
    const seat = this.seatState()
    this.present(dt, boostEngaged(cmd, seat.boost))
  }

  /** Same `stepFlight` as solo, on the 30 Hz clock the server uses. The match itself stays on the server. */
  private tickOnline(dt: number): void {
    const predictor = this.predictor
    if (!predictor) return
    if (this.input.touched) this.feel.sound.unlock()
    const phase = this.netMatch?.phase
    const simulate =
      (!!this.practice || !phase || phase === 'live' || phase === 'extra') &&
      !this.practice?.result
    if (this.solo && phase === 'countdown') {
      this.onlineAcc += dt
      while (this.onlineAcc >= TICK_DT) {
        this.onlineAcc -= TICK_DT
        this.solo.tick(TICK_DT)
        this.syncLocal()
      }
    }
    if (!simulate || phase === 'countdown') this.input.steering.cancel()
    if (!simulate) {
      this.input.frame()
      this.noteShot(this.input.takeActions())
      this.input.defense()
    } else {
      this.onlineAcc += dt
      if (this.onlineAcc > TICK_DT * 4) this.onlineAcc = TICK_DT * 4
      while (this.onlineAcc >= TICK_DT) {
        this.onlineAcc -= TICK_DT
        const cmd = this.input.frame(true, predictor.state.speed, TICK_DT)
        const action = this.input.takeActions()
        this.noteShot(action)
        // Pass assistance needs the heading after this tick's look input.
        // Shots use the server's flight nose, now aligned with the crosshair.
        if (action.pass) action.aim = flightForward(previewFlight(predictor.state, cmd, TICK_DT, false))
        const defense = this.input.defense()
        action.tackle = defense.tackle
        action.defend = defense.defend
        if (this.solo) {
          this.solo.hold(this.onlineSeat, cmd, { ...action, shoot: action.shootHeld, hold: action.shootHold })
          this.solo.tick(TICK_DT)
          this.onlineBoost = boostEngaged(cmd, this.solo.states[this.onlineSeat].boost)
          this.syncLocal()
          if (this.solo.phase === 'over') break
          continue
        }
        if (this.practice) {
          this.practice.step(cmd, { ...action, shoot: action.shootHeld, hold: action.shootHold })
          this.onlineBoost = boostEngaged(cmd, this.practice.sim.states[this.practice.seat].boost)
          this.syncLocal()
          if (this.practice.result) {
            if (document.pointerLockElement) document.exitPointerLock()
            break
          }
          continue
        }
        const carrying = this.netMatch?.carrier === this.onlineSeat
        const seq = predictStep(predictor, cmd, carrying)
        this.onlineBoost = boostEngaged(cmd, predictor.state.boost)
        this.onNetInput?.(cmd, seq, action)
      }
    }
    const preview = simulate && !this.practice?.result && phase !== 'countdown'
    this.onlinePose = preview
      ? previewFlight(predictor.state, this.input.frame(false, predictor.state.speed, this.onlineAcc), this.onlineAcc, this.netMatch?.carrier === this.onlineSeat)
      : predictor.state
    this.copyMatchVisuals()
    this.decayShake(dt)
    this.poseObject(this.rig, this.onlinePose)
    this.poseRemotes(dt)
    this.placeCamera(0)
    if (this.netMatch) {
      this.syncQuaffle()
      this.syncBludgers()
      this.poseBat()
      this.syncSnitch()
    }
    this.present(dt, this.onlineBoost)
  }

  /** Ball, iron balls, and the snitch are drawn from the server snapshot. */
  private copyMatchVisuals(): void {
    const net = this.netMatch
    if (!net) return
    const ball = this.quaffle
    ball.x = net.quaffle.x
    ball.y = net.quaffle.y
    ball.z = net.quaffle.z
    ball.carried = false
    ball.goalFlash = net.goal
    const mote = this.snitch
    mote.x = net.snitch.x
    mote.y = net.snitch.y
    mote.z = net.snitch.z
    mote.speed = net.snitch.speed
    mote.live = net.snitch.live || net.snitch.caught
    mote.caught = net.snitch.caught
    mote.over = net.snitch.caught
    mote.flash = net.catch
    for (let i = 0; i < 2; i++) {
      const iron = net.bludgers[i]
      if (!iron) continue
      this.bludgers[i].x = iron.x
      this.bludgers[i].y = iron.y
      this.bludgers[i].z = iron.z
    }
    const swing = net.swing[this.onlineSeat]
    if (swing !== undefined) this.swing.time = swing
  }

  private poseObject(rig: Object3D, state: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }): void {
    rig.position.set(state.x, state.y, state.z)
    const angles = rigAngles(state)
    rig.rotation.order = 'YXZ'
    rig.rotation.x = angles.x
    rig.rotation.y = angles.y
    rig.rotation.z = angles.z
    rig.updateMatrixWorld(true)
  }

  private poseRemotes(dt: number): void {
    const now = performance.now() / 1000
    let slot = 0
    const used = new Set<Object3D>()
    for (const [id, samples] of this.remotes) {
      if (id === this.selfId) continue
      const pose = this.solo ? samples.at(-1) : sampleRemote(samples, now)
      const rig = this.remoteRigs[slot]
      slot += 1
      if (!rig || !pose) continue
      if (!this.reduced) this.remoteRiders[slot - 1].animate(this.elapsed + slot, dt, pose.speed, pose.roll, pose.pitch, pose.slip)
      const seat = samples[samples.length - 1].seat
      this.remoteRiders[slot - 1].setSide(planBySeat(seat).team === 1)
      rig.userData.seat = seat
      // Preserve contact distances up close, keep distant silhouettes readable.
      const me = this.seatState()
      const range = Math.hypot(me.x - pose.x, me.y - pose.y, me.z - pose.z)
      rig.scale.setScalar(this.netMatch && !this.practice ? clamp(range / 20, 1, 4.5) : 1)
      rig.visible = true
      this.poseObject(rig, pose)
      this.feel.contact(rig, this.seatState(), dt)
      if (rig.userData.flinch) {
        rig.rotation.z += rig.userData.flinch
        rig.userData.flinch *= Math.exp(-dt * 9)
      }
      used.add(rig)
    }
    for (const rig of this.remoteRigs) {
      if (!used.has(rig)) rig.visible = false
    }
  }

  private noteShot(action: ActionCmd): void {
    this.fingerHold = action.shootHeld ? action.shootHold : 0
  }

  /** Bar fill for the carrier. A held button uses the local clock so the mark tracks the finger. */
  private chargeMeter(net: MatchSnapshot | null): number {
    if (!this.isCarrier()) return 0
    if (this.fingerHold > 0) return shotMeter(this.fingerHold)
    return net ? net.charge : shotMeter(this.quaffle.charge)
  }

  private stepWorld(dt: number, cmd: FlightCmd, actions: { pass: boolean; shootHeld: boolean; bat: boolean; shootHold?: number }): boolean {
    if (this.snitch.over) {
      this.snitch.flash = Math.max(0, this.snitch.flash - dt)
      this.poseRigs()
      this.decayShake(dt)
      const frozen = controlledFlyer(this.role, this.seats.seat, this.seekerFlyer)
      this.placeCamera(frozen)
      this.syncQuaffle()
      this.syncBludgers()
      this.poseBat()
      this.syncSnitch()
      return false
    }
    if (this.role === 'seeker') this.seats.seat = this.seekerFlyer
    const seatBefore = this.seats.seat
    for (let i = 0; i < 2; i++) {
      const flyerCmd = i === seatBefore ? scaleStick(cmd, this.guards[i].stick) : idleCommand()
      const carrying = this.quaffle.carried && this.seats.carrier === i
      stepRiderFlight(this.flyers[i], flyerCmd, dt, carrying)
    }
    this.poseRigs()
    this.decayShake(dt)
    this.placeCamera(seatBefore)
    this.camera.getWorldDirection(this.aim)
    const aim = { x: this.aim.x, y: this.aim.y, z: this.aim.z }
    const reported = actions.shootHeld || (actions.shootHold ?? 0) > 0 ? actions.shootHold : undefined
    const swapped = stepPossession(this.seats, this.quaffle, {
      dt,
      pass: actions.pass,
      shootHeld: actions.shootHeld,
      shootHold: reported,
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
    const result = stepBludgers(this.bludgers, this.swing, this.guards, {
      dt,
      swing: actions.bat,
      aim,
      nose: flightForward(this.flyers[seatBefore]),
      striker: seatBefore,
      riders: [this.flyers[0], this.flyers[1]].map((flyer) => ({ x: flyer.x, y: flyer.y, z: flyer.z })),
    })
    for (const hit of result.hits) {
      const flyer = this.flyers[hit.rider]
      const vel = flyerVelocity(flyer)
      applyKnock(flyer, hit.knock)
      dropFromHit(this.quaffle, this.seats, hit.rider, vel)
      if (hit.rider === this.seats.seat) {
        this.feel.event('hit', hit.knock.x)
        const nose = flightForward(flyer)
        const along = hit.knock.x * nose.x + hit.knock.y * nose.y + hit.knock.z * nose.z
        this.hitKick = Math.max(this.hitKick, Math.min(0.42, Math.abs(along) * 0.02))
        this.flash = Math.max(this.flash, 0.35)
      }
    }
    if (this.role === 'seeker') {
      this.dropQuaffle(this.seekerFlyer)
      this.seats.seat = this.seekerFlyer
      this.seats.blend = 0
      this.blendArmed = false
    }
    const seeker = this.role === 'seeker' ? this.flyers[this.seekerFlyer] : null
    const wasOver = this.snitch.over
    stepSnitch(this.snitch, {
      dt,
      matchTime: this.elapsed,
      releaseAt: 0,
      riders: this.flyers.map((flyer) => ({ x: flyer.x, y: flyer.y, z: flyer.z })),
      seeker: seeker
        ? {
            x: seeker.x,
            y: seeker.y,
            z: seeker.z,
            speed: Math.hypot(seeker.speed, seeker.slip),
          }
        : null,
      quaffleScore: this.quaffle.score,
    })
    if (!wasOver && this.snitch.over && document.pointerLockElement) document.exitPointerLock()
    const ball = this.quaffle
    this.feel.ball(
      this.elapsed,
      ball,
      ball.carried ? this.seats.carrier : -1,
      this.seats.seat,
      ball.releases,
      ball.releaseKind,
      ball.goalFlash,
      ball.crossing,
      ball.lastFacing === 1 ? 1 : 0,
      false,
    )
    const other = this.rigFor(otherFlyer(this.seats.seat))
    if (!swapped) this.feel.contact(other, this.seatState(), dt)
    if (other.userData.flinch) {
      other.rotation.z += other.userData.flinch
      other.userData.flinch *= Math.exp(-dt * 9)
    }
    this.placeCamera(this.seats.seat)
    this.applyBlend()
    this.syncQuaffle()
    this.syncBludgers()
    this.poseBat()
    this.syncSnitch()
    return swapped
  }

  private toggleRole(): void {
    if (this.snitch.over || this.shotHold) return
    if (this.role === 'seeker') {
      this.role = 'field'
      return
    }
    this.role = 'seeker'
    this.seekerFlyer = this.seats.seat
    this.dropQuaffle(this.seekerFlyer)
  }

  private dropQuaffle(flyer: number): void {
    if (!this.quaffle.carried || this.seats.carrier !== flyer) return
    const vel = flyerVelocity(this.flyers[flyer])
    this.quaffle.carried = false
    this.quaffle.charge = 0
    this.quaffle.passFlight = false
    this.quaffle.shotFlight = false
    this.quaffle.lob = -1
    this.quaffle.lock = QUAFFLE.releaseLock
    this.quaffle.vx = vel.x
    this.quaffle.vy = vel.y
    this.quaffle.vz = vel.z
    this.seats.carrier = -1
    this.seats.passTo = -1
    this.seats.passTime = 0
  }

  private decayShake(dt: number): void {
    const state = this.seatState()
    this.shake = Math.max(this.shake * Math.exp(-3.5 * dt), state.scrape)
    this.flash = Math.max(0, this.flash - dt)
    this.hitKick *= Math.exp(-6 * dt)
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
    return this.onlinePose ?? this.flyers[this.seats.seat]
  }

  private viewRig(): Object3D {
    return this.onlinePose ? this.rig : this.rigFor(this.seats.seat)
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
    const state = this.onlinePose ?? this.flyers[index]
    const rig = this.onlinePose ? this.rig : this.rigFor(index)
    this.riders[0].visible = rig !== this.rig
    this.riders[1].visible = rig !== this.mateRig
    rig.attach(this.camera)
    const amp = FLIGHT.sway * (0.65 + Math.min(1, Math.abs(state.speed) / 40))
    const bob = this.reduced ? 0 : Math.sin(this.elapsed * 1.7) * amp
    const side = this.reduced ? 0 : Math.sin(this.elapsed * 0.85) * amp * 0.45
    const jx = this.reduced ? 0 : (Math.random() - 0.5) * this.shake * 0.05
    const cam = BROOM_AXIS.camera
    const kick = this.reduced ? this.hitKick * 0.25 : this.hitKick
    this.camera.position.set(cam.x + jx + side, cam.y + bob, cam.z + kick)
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
    const net = this.netMatch
    const seconds = this.fingerHold > 0
      ? this.fingerHold
      : net
        ? net.carrier === this.onlineSeat
          ? net.charge * QUAFFLE.shotOverHold
          : 0
        : this.quaffle.charge
    const charge = Math.min(1, Math.max(0, seconds) / QUAFFLE.shotFullHold)
    const offset = this.feel.motion(
      dt,
      state,
      this.camera,
      this.gloves[this.onlinePose ? 0 : this.seats.seat],
      boosting,
      charge,
    )
    // Follow actual airspeed so tapping boost cannot pump the field of view.
    const excess = clamp((state.speed - FLIGHT.maxSpeed) / Math.max(1, FLIGHT.boostMax - FLIGHT.maxSpeed), 0, 1)
    const targetFov = FLIGHT.fov + offset * 0.5 + Math.min(3, Math.abs(state.speed) / 16) + excess * FLIGHT.fovBoost * 0.65
    this.fov = damp(this.fov, this.reduced ? FLIGHT.fov : targetFov, 4, dt)
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
    this.focus.update(this.camera, state, this.quaffle,
      this.trials.active || this.isCarrier() || (!!this.onlinePose && !net) || this.snitch.over ||
      document.body.classList.contains('room-open'), dt, this.reduced)
    simCamera.value.copy(this.camera.position)
    this.camera.getWorldPosition(simCamera.value)
    const fwd = flightForward(state)
    this.forward.set(fwd.x, fwd.y, fwd.z)
    this.tip.set(BROOM_AXIS.bristle.x, BROOM_AXIS.bristle.y, BROOM_AXIS.bristle.z)
    this.viewRig().localToWorld(this.tip)
    this.trails.update(
      dt,
      this.tip,
      this.forward,
      Math.abs(state.speed),
      boosting,
      this.reduced ? 0 : this.feel.skim,
      this.reduced,
    )
  }

  private isCarrier(): boolean {
    return this.netMatch
      ? this.netMatch.carrier === this.onlineSeat
      : this.quaffle.carried && this.seats.carrier === this.seats.seat
  }

  private syncQuaffle(): void {
    const mesh = this.quaffleMesh
    if (!mesh) return
    const mine = this.isCarrier()
    if (mine) {
      // Keep the view model anchored to the predicted rider, even between snapshots.
      if (mesh.parent !== this.viewRig()) this.viewRig().add(mesh)
      mesh.position.set(0.39, -0.21, -0.66)
      mesh.rotation.set(0, 0, 0)
      return
    }
    if (this.netMatch) {
      this.scene.attach(mesh)
      mesh.position.set(this.quaffle.x, this.quaffle.y, this.quaffle.z)
      mesh.rotation.set(this.elapsed * 1.4, this.elapsed * 0.6, 0)
      return
    }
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

  private syncBludgers(): void {
    for (let i = 0; i < 2; i++) {
      const ball = this.bludgers[i]
      const mesh = this.bludgerMeshes[i]
      mesh.position.set(ball.x, ball.y, ball.z)
      mesh.rotation.y = this.elapsed * (i === 0 ? 1.2 : -0.9)
      mesh.rotation.z = this.elapsed * 0.35
      const shell = mesh.getObjectByName('shell')
      if (shell instanceof Mesh && shell.material instanceof MeshStandardMaterial) {
        shell.material.emissiveIntensity = ball.mode === 'live' ? 0.42 : 0.18
      }
    }
  }

  private poseBat(): void {
    this.bat.visible = this.swing.time >= 0
    const pose = batPose(this.swing.time)
    const rig = this.onlinePose ? this.rig : this.rigFor(this.seats.seat)
    rig.add(this.bat)
    this.bat.position.set(pose.x, pose.y, pose.z)
    this.bat.rotation.set(pose.rx, pose.ry, pose.rz)
  }

  private syncSnitch(): void {
    this.snitchView.sync(
      this.snitch.x,
      this.snitch.y,
      this.snitch.z,
      this.snitch.live,
      this.snitch.caught,
      this.elapsed,
      this.reduced,
    )
  }

  /**
   * Teammate ring or edge arrow.
   * In a room, the pose and the carrier are the server snapshot. Solo flight has no server,
   * so it reads the local flyer the match already simulates.
   */
  private markRiders() {
    const net = this.netMatch
    const me = this.seatState()
    const occupied: { x: number; y: number }[] = []
    this.remoteRigs.forEach((rig, i) => {
      const tag = this.tags[i]
      tag.hidden = true
      if (!net || this.practice || !rig.visible) return
      const seat = rig.userData.seat
      const p = rig.position
      const { ahead, ndcX, ndcY } = this.projectNdc(p.x, p.y + 1.35 * rig.scale.x, p.z)
      if (!ahead || Math.abs(ndcX) > .96 || Math.abs(ndcY) > .85) return
      const x = (ndcX + 1) * innerWidth / 2, y = (1 - ndcY) * innerHeight / 2
      const plan = planBySeat(seat)
      const carrier = seat === net.carrier
      const distance = Math.hypot(me.x-p.x, me.y-p.y, me.z-p.z)
      const label = carrier || (distance < 130 && !occupied.some(a => Math.abs(x-a.x) < 85 && Math.abs(y-a.y) < 26))
      if (label) occupied.push({ x, y })
      tag.hidden = false
      tag.classList.toggle('indigo', plan.team === 1)
      tag.classList.toggle('carrier', carrier)
      tag.style.left = x + 'px'
      tag.style.top = y + 'px'
      const text = label ? net.roles[seat] + (carrier ? ' • Ball' : '') : ''
      if (tag.textContent !== text) tag.textContent = text
    })
  }

  private mateCue(): FrameInfo['mate'] {
    const box = document.body.classList.contains('touch-ui') ? CUE_BOX.phone : CUE_BOX.desktop
    let wx: number
    let wy: number
    let wz: number
    let seat: number
    let carrier: number
    let team: 0 | 1
    if (this.netMatch) {
      const pose = this.serverMate()
      if (!pose) return null
      wx = pose.x
      wy = pose.y
      wz = pose.z
      seat = this.onlineSeat
      carrier = this.netMatch.carrier
      team = seat < 2 ? 0 : 1
    } else if (this.onlinePose) {
      return null
    } else {
      seat = this.seats.seat
      const mate = this.flyers[teammateSeat(seat)]
      if (!mate) return null
      wx = mate.x
      wy = mate.y
      wz = mate.z
      carrier = this.quaffle.carried ? this.seats.carrier : -1
      team = 0
    }
    const placed = this.projectCue(wx, wy + MATE_MARK_LIFT, wz, box)
    return {
      x: placed.x,
      y: placed.y,
      inView: placed.inView,
      angle: placed.angle,
      team,
      pass: this.input.holdingPass() && passTarget(seat, carrier) >= 0,
    }
  }

  /**
   * One chip per ball that is off the view. The quaffle, the snitch, and each iron ball.
   * In a room those coordinates were copied from the server snapshot. This does not move them.
   * A snitch the seeker mark already has on screen is skipped, so it is not drawn twice.
   */
  private ballCues(mate: FrameInfo['mate'], snitchOnScreen: boolean): BallCue[] {
    const phone = document.body.classList.contains('touch-ui')
    const box = phone ? BALL_BOX.phone : BALL_BOX.desktop
    const gap = phone ? BALL_GAP.phone : BALL_GAP.desktop
    const spots: BallSpot[] = []
    const mine = this.isCarrier()
    if (!mine)
      spots.push({ id: 'quaffle', kind: 'quaffle', ...this.projectNdc(this.quaffle.x, this.quaffle.y, this.quaffle.z) })
    const snitchLive = this.netMatch
      ? this.netMatch.snitch.live && !this.netMatch.snitch.caught
      : this.snitch.live && !this.snitch.over && !this.snitch.caught
    if (snitchLive && !snitchOnScreen && (!this.practice || this.practice.drill === 'Seek')) {
      spots.push({ id: 'snitch', kind: 'snitch', ...this.projectNdc(this.snitch.x, this.snitch.y, this.snitch.z) })
    }
    for (let i = 0; i < this.bludgers.length; i++) {
      if (this.practice && !this.netMatch?.warn[this.onlineSeat]) continue
      const ball = this.bludgers[i]
      spots.push({ id: `iron-${i}`, kind: 'iron', ...this.projectNdc(ball.x, ball.y, ball.z) })
    }
    const reserved = mate ? { x: mate.x, y: mate.y } : null
    return offscreenBallCues(spots, box, gap, reserved)
  }

  private serverMate() {
    const riders: FlightState[] = []
    riders[this.onlineSeat] = this.seatState()
    for (const samples of this.remotes.values()) {
      const last = samples[samples.length - 1]
      if (last) riders[last.seat] = { ...createFlightState(), ...last }
    }
    const want = passingTarget(this.onlineSeat, riders, flightForward(this.seatState()))
    const rider = riders[want]
    return rider ? { ...rider, bot: this.netMatch?.bots?.[want] === true } : null
  }

  private guide(charge: number) {
    const points: { x: number; y: number }[] = []
    const state = this.seatState()
    const start = riderPoint(state, QUAFFLE.carry)
    this.camera.getWorldDirection(this.aim)
    const project = (x: number, y: number, z: number) => {
      const p = this.projectNdc(x, y, z)
      if (p.ahead && Math.abs(p.ndcX) < 0.97 && Math.abs(p.ndcY) < 0.94)
        points.push({ x: (1 + p.ndcX) * 0.5, y: (1 - p.ndcY) * 0.5 })
    }
    if (charge === 0) {
      const mate = this.netMatch ? this.serverMate() : this.flyers[otherFlyer(this.seats.seat)]
      if (mate) {
        const speed = passExitSpeed(state.speed)
        const p = 'bot' in mate && mate.bot
          ? receivePoint(start, speed, mate, TICK_DT)
          : passLead(start, speed, mate, flyerVelocity(mate), this.aim)
        project(p.x, p.y, p.z)
      }
    } else {
      const v = shotVelocity(start, this.aim, charge * QUAFFLE.shotOverHold)
      if (v)
        for (let i = 1; i <= 16; i++) {
          const t = i * (0.09 + i * 0.015)
          const y = start.y + v.y * t - 0.5 * QUAFFLE.shotDrop * t * (t + TICK_DT)
          if (y < 0) break
          project(start.x + v.x * t, y, start.z + v.z * t)
        }
    }
    return points
  }
  private projectNdc(x: number, y: number, z: number): { ndcX: number; ndcY: number; ahead: boolean } {
    this.camera.updateMatrixWorld()
    this.camera.getWorldPosition(this.mote)
    const dx = x - this.mote.x
    const dy = y - this.mote.y
    const dz = z - this.mote.z
    this.camera.getWorldDirection(this.forward)
    const ahead = dx * this.forward.x + dy * this.forward.y + dz * this.forward.z > 0.5
    this.mote.set(x, y, z).project(this.camera)
    return { ndcX: this.mote.x, ndcY: this.mote.y, ahead }
  }

  private projectCue(x: number, y: number, z: number, box: CueBox): ScreenCue {
    const projected = this.projectNdc(x, y, z)
    return placeScreenCue(projected.ndcX, projected.ndcY, projected.ahead, box)
  }

  private moteMark(): { x: number; y: number; inView: boolean; dist: number } | null {
    if (!this.snitch.live || this.snitch.over) return null
    this.camera.updateMatrixWorld()
    this.camera.getWorldPosition(this.mote)
    const dx = this.snitch.x - this.mote.x
    const dy = this.snitch.y - this.mote.y
    const dz = this.snitch.z - this.mote.z
    const dist = Math.hypot(dx, dy, dz)
    this.camera.getWorldDirection(this.forward)
    const ahead = dx * this.forward.x + dy * this.forward.y + dz * this.forward.z > 0
    this.mote.set(this.snitch.x, this.snitch.y, this.snitch.z).project(this.camera)
    let x = (this.mote.x + 1) / 2
    let y = (1 - this.mote.y) / 2
    if (!ahead) {
      x = 1 - x
      y = 1 - y
    }
    const inView = ahead && x > 0.04 && x < 0.96 && y > 0.06 && y < 0.9
    return {
      x: clamp(x, 0, 1),
      y: clamp(y, 0, 1),
      inView,
      dist,
    }
  }

  /** Keeps the other broom out of a posed swing or hit. */
  private parkMate(seat: FlightState): void {
    const mate = this.flyers[otherFlyer(this.seats.seat)]
    mate.x = seat.x + 24
    mate.y = seat.y
    mate.z = seat.z + 36
    mate.pitch = 0
    mate.roll = 0
    mate.speed = 0
  }

  /** Shot captures only. One swing, frozen while the bat is in the arc and the ball is leaving. */
  private playBatForShot(): { swing: number; speed: number; struck: boolean } {
    const seat = this.seatState()
    seat.pitch = 0
    seat.roll = 0
    seat.vy = 0
    seat.slip = 0
    seat.speed = 16
    const nose = flightForward(seat)
    const ball = this.bludgers[0]
    const dist = 1.05
    ball.x = seat.x + nose.x * dist
    ball.y = seat.y + nose.y * dist
    ball.z = seat.z + nose.z * dist
    ball.vx = 0
    ball.vy = 0
    ball.vz = 0
    ball.mode = 'idle'
    ball.target = -1
    ball.striker = -1
    ball.immune = 0
    ball.live = 0
    ball.quiet = [0, 0]
    this.swing.time = -1
    this.swing.struck = []
    this.parkMate(seat)
    this.stepWorld(0.09, idleCommand(), { pass: false, shootHeld: false, bat: true })
    this.shotHold = true
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz)
    return { swing: this.swing.time, speed, struck: this.swing.struck.includes(0) && speed > 30 }
  }

  /** Shot captures only. A ball meets the flyer and the broom takes the knock. */
  private playKnockForShot(): { speed: number; hit: boolean; flash: number } {
    const seat = this.seatState()
    seat.pitch = 0
    seat.roll = 0
    seat.vy = 0
    seat.slip = 0
    seat.speed = 28
    const nose = flightForward(seat)
    const ball = this.bludgers[0]
    const dist = 1.35
    ball.mode = 'live'
    ball.target = -1
    ball.striker = -1
    ball.immune = 0
    ball.live = 0.2
    ball.quiet = [0, 0]
    ball.x = seat.x + nose.x * dist + 0.28
    ball.y = seat.y + 0.05
    ball.z = seat.z + nose.z * dist
    ball.vx = -nose.x * 38
    ball.vy = -nose.y * 38
    ball.vz = -nose.z * 38
    this.swing.time = -1
    this.parkMate(seat)
    this.flash = 0
    this.hitKick = 0
    const idle = idleCommand()
    this.stepWorld(0.016, idle, { pass: false, shootHeld: false, bat: false })
    this.shotHold = true
    return { speed: seat.speed, hit: this.flash > 0, flash: this.flash }
  }

  private present(dt: number, boosting: boolean): void {
    // Animate only the models. The camera and ball socket remain on the flight rig.
    for (let i = 0; i < this.riders.length; i++) {
      const rider = this.riders[i]
      const pilot = this.onlinePose ?? this.flyers[i]
      if (rider.visible && !this.reduced && !this.onlinePose)
        rider.animate(this.elapsed + i, dt, pilot.speed, pilot.roll, pilot.pitch, pilot.slip)
      // Offset the entire first-person model together, keeping the center sightline clear.
      const offset = rider.visible ? 0 : FIRST_PERSON_OFFSET
      const mount = this.mounts[i]
      mount.position.x = offset
      const height = rider.visible ? 0 : .085
      const angle = rider.visible ? 0 : .054
      // The grip and shaft move as one rigid assembly. Never deform the shaft or move the aim ray.
      if (!this.reduced) {
        mount.rotation.x = damp(mount.rotation.x, angle - pilot.pitch * .036 - (boosting && !rider.visible ? .026 : 0), 8, dt)
        mount.rotation.z = damp(mount.rotation.z, pilot.roll * .045, 9, dt)
        mount.position.y = height - .012 * Math.min(1, Math.abs(pilot.slip) / 16)
      } else {
        mount.position.y = height
        mount.rotation.x = angle
      }
      this.sleeves[i].visible = !rider.visible
      if (rider.visible) continue
      const hand = this.gloves[i]
      const carrying = this.netMatch
        ? this.netMatch.carrier === this.onlineSeat
        : this.quaffle.carried && this.seats.carrier === i
      const lift = carrying && !this.trials.active ? 1 : 0
      const sway = this.reduced ? 0 : Math.sin(this.elapsed * 2.5 + i) * 0.009
      const lean = this.reduced ? 0 : pilot.roll
      hand.position.x = damp(hand.position.x, 0.17 - offset + 0.056 * lift - 0.048 * lean, 12, dt)
      hand.position.y = damp(hand.position.y, -0.116 - 0.085 * lift + sway - (boosting ? 0.038 : 0), 13, dt)
      hand.rotation.z = damp(hand.rotation.z, -0.7 + 0.56 * lift + 0.35 * lean + 3 * sway, 10, dt)
      hand.rotation.x = damp(hand.rotation.x, 0.18 - 0.34 * lift + 4 * sway, 10, dt)
    }
    this.finishCamera(dt, boosting)
    this.light()
    const state = this.seatState()
    const air = Math.hypot(state.speed, state.slip)
    riderGround.value.set(state.x, state.y, state.z)
    this.grass?.update(state, dt)
    const kick = boosting ? 1 : Math.max(0, (air - 24) / 34)
    const lateral = state.slip / 22 - state.roll * .66
    const vertical = state.vy / 20 + .4 * Math.sin(state.pitch)
    this.trails.streaks.position.set(lateral * .09, vertical * .08, 0)
    this.pipeline.setKick(this.reduced ? 0 : Math.min(1, kick + this.feel.skim * .42), lateral, vertical)
    const carried = this.netMatch ? this.netMatch.carrier >= 0 : this.quaffle.carried
    if (this.trials.active || this.reduced || carried || this.quaffle.goalFlash > 0 || this.quaffleMesh === null) this.wake.clear()
    else
      this.wake.step(dt, this.quaffle, this.netMatch ? this.netMatch.releaseKind === 'pass' : this.quaffle.passFlight)
    crowdCheer.value = this.reduced || this.trials.active ? 0 : clamp(
      Math.max(this.netMatch?.goal ?? this.quaffle.goalFlash, this.netMatch?.catch ?? this.snitch.flash), 0, 1,
    )
    this.pipeline.render()
    this.feel.replay.draw(this.renderer, dt)
    const net = this.netMatch
    const team: 0 | 1 = this.onlineSeat < 2 ? 0 : 1
    const roleLabel = net?.roles[this.onlineSeat] ?? ''
    const mark = this.moteMark()
    this.markRiders()
    const mateCue = this.mateCue()
    const balls = this.ballCues(mateCue, mark?.inView === true)
    const owner = net ? net.carrier : this.quaffle.carried ? this.seats.carrier : -1
    const me = net ? this.onlineSeat : this.seats.seat
    const charge = this.trials.active ? 0 : this.chargeMeter(net)
    this.onFrame({
      owner:
        owner < 0
          ? 'Free ball'
          : owner === me
            ? (net && !this.practice
                ? 'Your ball · ' + goalBearing(state, team === 0 ? -1 : 1, ARENA.hoopZ * getWorldScale())
                : 'You have the ball')
            : planBySeat(owner).team === planBySeat(me).team
              ? (net ? net.roles[owner] + ' has the ball' : 'Teammate has ball')
              : (planBySeat(owner).team === 0 ? 'Ember' : 'Indigo') + ' · ' + net?.roles[owner],
      threat: net?.threats?.[me] ?? '',
      stats: net?.stats,
      respawn: net?.respawn ?? 0,
      lead: charge === 0,
      guide: !this.trials.active && owner === me ? this.guide(charge) : [],
      boost: state.boost,
      speed: air,
      hovering: state.hoverAssist && state.speed === 0,
      stall: state.stall,
      reset: state.reset / FLIGHT.resetSeconds,
      tier: this.tier,
      boosting,
      yaw: state.yaw,
      pitch: state.pitch,
      roll: state.roll,
      score: net ? net.scores[team] : matchScore(this.quaffle.score, this.snitch),
      charge,
      carried: this.isCarrier(),
      goal: net ? net.goal : this.quaffle.goalFlash,
      warn: net ? (net.warn[this.onlineSeat] ?? 0) : this.guards[this.seats.seat].warn,
      flash: this.flash,
      role: net ? (roleLabel === 'Seeker' ? 'seeker' : 'field') : this.role,
      snitchSpeed: net ? net.snitch.speed : this.snitch.live ? this.snitch.speed : 0,
      snitchLive: net ? net.snitch.live : this.snitch.live,
      matchOver: net ? net.phase === 'over' : this.snitch.over,
      catch: net ? net.catch : this.snitch.flash,
      tackleCool: net?.tackleCool?.[this.onlineSeat] ?? 0,
      tackle: this.tacklePaint > 0 ? this.tacklePaint : (net?.tackle?.[this.onlineSeat] ?? 0),
      defend: net?.defend?.[this.onlineSeat] ?? 0,
      mark,
      mate: mateCue,
      balls,
      match: net
        ? {
            phase: net.phase,
            clock: net.clock,
            countdown: net.countdown,
            scores: net.scores,
            roleLabel,
            team,
            goalTeam: net.goalTeam,
            catchTeam: net.catchTeam,
            catchPoints: net.catchPoints,
            winner: net.winner,
            reason: net.reason,
            banner: net.banner,
            snitchSpeed: net.snitch.speed,
            snitchLive: net.snitch.live,
          }
        : null,
    })
    this.adapt(dt)
    const mate = this.flyers[otherFlyer(this.seats.seat)]
    window.__fenice = {
      ready: true,
      tier: this.tier,
      score: matchScore(this.quaffle.score, this.snitch),
      carried: this.quaffle.carried,
      role: this.role,
      matchOver: this.snitch.over,
      snitchX: this.snitch.x,
      snitchY: this.snitch.y,
      snitchZ: this.snitch.z,
      snitchLive: this.snitch.live,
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
      swing: this.swing.time,
      warn: this.guards[this.seats.seat].warn,
      flash: this.flash,
      ballSpeed: Math.hypot(this.bludgers[0].vx, this.bludgers[0].vy, this.bludgers[0].vz),
      ballX: this.bludgers[0].x,
      ballY: this.bludgers[0].y,
      ballZ: this.bludgers[0].z,
      offscreen: balls.map((cue) => cue.label),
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
    rescaleBludgers(this.bludgers, prev, next)
    this.snitch.x *= k
    this.snitch.y *= k
    this.snitch.z *= k
    this.snitchView.clear()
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
    const level = this.adaptive.sample(dt)
    if (level !== undefined) this.pipeline.setLevel(level)
  }
}
