import {
  InstancedMesh,
  Object3D,
  RingGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three'
import { BallTrack } from '../feedback'
import { hoopMarks } from '../hoop-marks'
import { clamp } from '../math'
import { SUN_DIR } from '../world/uniforms'
import type { Vec } from '../quaffle'

/** Isolated goal camera. Shared static geometry, recorded ball samples and a separate clock.
 * Never rewind live actors, input or the room simulation. */
export class GoalReplay {
  readonly track = new BallTrack()
  private readonly frame = document.querySelector<HTMLButtonElement>('#replay')!
  private readonly camera = new PerspectiveCamera(46, 16 / 9, 0.1, 10000)
  private readonly stage = new Scene()
  private readonly trail = new InstancedMesh(
    new SphereGeometry(1, 8, 6),
    new MeshBasicMaterial({ color: 0xffce60, toneMapped: false }),
    24,
  )
  private readonly dot = new Object3D()
  private readonly marker = new Mesh(
    new RingGeometry(0.87, 1, 48),
    new MeshBasicMaterial({ color: 0xffedab, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false }),
  )
  private readonly center = new Vector3()
  private readonly focus = new Vector3()
  private readonly viewport = new Vector4()
  private readonly scissor = new Vector4()
  private readonly wave = new Mesh(
    new TorusGeometry(1, 0.028, 8, 72),
    new MeshBasicMaterial({ color: 0xffdc87, transparent: true, depthWrite: false }),
  )
  private ball?: Group
  private clock = -1
  private radius = 1
  private facing = 1
  private world?: Group
  constructor() {
    const sun = new DirectionalLight(0xffbe87, 4)
    sun.position.copy(SUN_DIR)
    this.stage.add(sun, new HemisphereLight(0xffebdc, 0xb07666, 1.35), this.trail, this.wave)
    this.stage.add(this.marker)
    this.trail.frustumCulled = false
    this.frame.onclick = () => this.close()
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyX') this.close()
    })
  }
  prepare(world: Group, ball: Group, scene: Scene) {
    this.world = world
    this.stage.environment = scene.environment
    this.stage.fog = scene.fog
    this.ball = ball.clone()
    this.ball.scale.setScalar(2.6)
    this.stage.add(this.ball)
  }
  close() {
    this.frame.hidden = true
    this.clock = -1
  }
  start(point: Vec, t: number, team: number) {
    this.track.score(point, t)
    if (!this.world || !this.ball || this.track.clip.length < 2) return
    // Clone once on the first replay. Materials and vertex buffers stay shared.
    let arena = this.stage.getObjectByName('replay-arena')
    if (!arena) {
      arena = this.world.clone()
      arena.name = 'replay-arena'
      this.stage.add(arena)
    }
    arena.scale.copy(this.world.scale)
    this.focus.copy(point)
    const marks = hoopMarks()
    const hoop = marks.reduce((a, b) => (this.focus.distanceToSquared(a) < this.focus.distanceToSquared(b) ? a : b))
    this.radius = hoop.r
    this.facing = hoop.facing
    this.center.copy(hoop)
    this.wave.position.copy(this.center)
    this.wave.material.color.copy(new Color(team === 1 ? 0x92bdff : 0xffce73))
    this.clock = 0
    this.frame.hidden = false
  }
  draw(renderer: WebGLRenderer, dt: number) {
    if (this.clock < 0 || !this.ball) return
    this.clock += dt
    if (this.clock >= 2.65) {
      this.close()
      return
    }
    const clip = this.track.clip
    const end = clip[clip.length - 1]
    const duration = Math.min(1.35, end.t - clip[0].t)
    const time = end.t - duration * (1 - Math.min(1, this.clock / 2.12))
    const at = (target: Vector3, t: number) => {
      let i = clip.length - 1
      while (i > 1 && clip[i - 1].t > t) i--
      const a = clip[i - 1],
        b = clip[i]
      target.copy(a).lerp(b, clamp((t - a.t) / Math.max(0.00001, b.t - a.t), 0, 1))
    }
    at(this.ball.position, time)
    this.ball.rotation.x = this.clock * 4
    for (let i = 0; i < this.trail.count; i++) {
      const p = this.dot
      at(p.position, time - (i + 1) * 0.013)
      p.scale.setScalar(0.28 * (1 - i / 24))
      p.updateMatrix()
      this.trail.setMatrixAt(i, p.matrix)
    }
    this.trail.instanceMatrix.needsUpdate = true
    const pulse = clamp((this.clock - 2.06) / 0.56, 0, 1)
    this.wave.visible = pulse > 0
    this.wave.scale.setScalar(this.radius * (1 + pulse * 0.65))
    this.wave.material.opacity = 1 - pulse
    const r = this.radius
    this.camera.position.set(this.center.x + r * 2.7, this.center.y + r * 0.88, this.center.z - this.facing * r * 2.3)
    this.focus.copy(this.ball.position).lerp(this.center, 0.33)
    this.camera.lookAt(this.focus)
    this.marker.position.copy(this.ball.position)
    this.marker.quaternion.copy(this.camera.quaternion)
    this.marker.scale.setScalar(this.camera.position.distanceTo(this.ball.position) * 0.045)
    this.marker.material.opacity = 0.9 * (1 - pulse)
    const box = this.frame.getBoundingClientRect()
    if (!box.width) return
    const y = renderer.domElement.clientHeight - box.bottom
    renderer.getViewport(this.viewport)
    renderer.getScissor(this.scissor)
    const test = renderer.getScissorTest()
    try {
      renderer.setViewport(box.left, y, box.width, box.height)
      renderer.setScissor(box.left, y, box.width, box.height)
      renderer.setScissorTest(true)
      renderer.clear()
      renderer.render(this.stage, this.camera)
    } finally {
      renderer.setScissorTest(test)
      renderer.setScissor(this.scissor)
      renderer.setViewport(this.viewport)
    }
  }
}
