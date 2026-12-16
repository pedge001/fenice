import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  ShaderMaterial,
  Vector3,
  type Object3D,
} from 'three'
import { FLIGHT } from '../flight'
import type { Quality } from '../quality'

const EMBER_VERT = /* glsl */ `
attribute float aAlpha;
attribute vec3 color;
varying float vAlpha;
varying vec3 vColor;
uniform float uSize;
void main() {
  vAlpha = aAlpha;
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * aAlpha * clamp(220.0 / -mv.z, 0.0, 40.0);
}
`
const EMBER_FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d) * vAlpha;
  gl_FragColor = vec4(vColor, a);
}
`

interface Spark {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  max: number
}

export class Trails {
  readonly embers: Points
  readonly feathers: Mesh
  readonly streaks: Group
  private readonly spark: Spark[]
  private readonly feather: Spark[]
  private readonly ePos: Float32Array
  private readonly eCol: Float32Array
  private readonly eAlpha: Float32Array
  private readonly fPos: Float32Array
  private readonly fCol: Float32Array
  private readonly side = new Vector3()
  private readonly up = new Vector3(0, 1, 0)
  private streakPhase = 0

  constructor(world: Object3D, view: Object3D, quality: Quality) {
    this.spark = Array.from({ length: quality.embers }, () => this.dead())
    this.feather = Array.from({ length: quality.feathers }, () => this.dead())
    this.ePos = new Float32Array(quality.embers * 3)
    this.eCol = new Float32Array(quality.embers * 3)
    this.eAlpha = new Float32Array(quality.embers)
    const eGeo = new BufferGeometry()
    eGeo.setAttribute('position', new BufferAttribute(this.ePos, 3))
    eGeo.setAttribute('color', new BufferAttribute(this.eCol, 3))
    eGeo.setAttribute('aAlpha', new BufferAttribute(this.eAlpha, 1))
    const eMat = new ShaderMaterial({
      uniforms: { uSize: { value: 14 } },
      vertexShader: EMBER_VERT,
      fragmentShader: EMBER_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    })
    this.embers = new Points(eGeo, eMat)
    this.embers.frustumCulled = false
    world.add(this.embers)

    const fCount = Math.max(1, quality.feathers)
    this.fPos = new Float32Array(fCount * 6 * 3)
    this.fCol = new Float32Array(fCount * 6 * 4)
    const fGeo = new BufferGeometry()
    fGeo.setAttribute('position', new BufferAttribute(this.fPos, 3))
    fGeo.setAttribute('color', new BufferAttribute(this.fCol, 4))
    const fMat = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
      side: DoubleSide,
    })
    this.feathers = new Mesh(fGeo, fMat)
    this.feathers.frustumCulled = false
    world.add(this.feathers)

    this.streaks = new Group()
    if (quality.streaks) {
      const mat = new MeshBasicMaterial({
        color: '#ffe0a8',
        side: DoubleSide,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      })
      for (let i = 0; i < 14; i++) {
        const geo = new BufferGeometry()
        const angle = (i + 0.32) * Math.PI / 7
        const x = Math.cos(angle) * 2.65
        const y = Math.sin(angle) * 1.52
        const width = .003 + (i % 4) * .001
        const arr = new Float32Array([
          x - y * width, y + x * width, -1.65,
          x, y, -2.35 - (i % 3) * .24,
          x + y * width, y - x * width, -1.65,
        ])
        geo.setAttribute('position', new BufferAttribute(arr, 3))
        const m = new Mesh(geo, mat)
        m.name = `streak-${i}`
        this.streaks.add(m)
      }
      view.add(this.streaks)
    }
  }

  update(
    dt: number,
    origin: Vector3,
    forward: Vector3,
    speed: number,
    boosting: boolean,
    skim = 0,
    reduced = false,
  ): void {
    const emit = (boosting ? 48 : 10) * dt
    this.spawn(this.spark, emit, origin, forward, speed, 0.55)
    if (this.feather.length) this.spawn(this.feather, (boosting ? 36 : 3) * dt, origin, forward, speed, 1)
    this.integrate(this.spark, dt)
    this.integrate(this.feather, dt)
    this.writeEmbers()
    this.writeFeathers(forward)
    const mat = this.streaks.children[0] && (this.streaks.children[0] as Mesh).material
    if (mat && !Array.isArray(mat)) {
      const kick = reduced ? 0 : boosting ? 1 : Math.min(1, Math.max(0, (speed - FLIGHT.cruise) / 32) + skim * 0.9)
      mat.opacity = kick * kick * 0.13
      this.streakPhase += dt * (8 + speed * 0.15)
      this.streaks.children.forEach((child: { position: { z: number }; visible: boolean }, i: number) => {
        child.position.z = ((this.streakPhase * 0.18 + i * 0.37) % 1) * 1.3 - .28
        child.visible = kick > 0.42
      })
    }
  }

  private dead(): Spark {
    return { x: 0, y: -40, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1 }
  }

  private spawn(list: Spark[], count: number, origin: Vector3, forward: Vector3, speed: number, spread: number): void {
    let left = count
    for (const s of list) {
      if (left <= 0) break
      if (s.life > 0) continue
      left -= 1
      s.life = 0.45 + Math.random() * 0.55
      s.max = s.life
      s.x = origin.x + (Math.random() - 0.5) * spread
      s.y = origin.y + (Math.random() - 0.5) * spread * 0.6
      s.z = origin.z + (Math.random() - 0.5) * spread
      const back = 4 + Math.random() * 8 + speed * 0.15
      s.vx = -forward.x * back + (Math.random() - 0.5) * 2.5
      s.vy = -forward.y * back + Math.random() * 1.4
      s.vz = -forward.z * back + (Math.random() - 0.5) * 2.5
    }
  }

  private integrate(list: Spark[], dt: number): void {
    for (const s of list) {
      if (s.life <= 0) continue
      s.life -= dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.z += s.vz * dt
      s.vy += 0.4 * dt
    }
  }

  private writeEmbers(): void {
    for (let i = 0; i < this.spark.length; i++) {
      const s = this.spark[i]!
      const alive = s.life > 0
      this.ePos[i * 3] = alive ? s.x : 0
      this.ePos[i * 3 + 1] = alive ? s.y : -80
      this.ePos[i * 3 + 2] = alive ? s.z : 0
      const t = alive ? s.life / s.max : 0
      this.eAlpha[i] = t
      this.eCol[i * 3] = 1
      this.eCol[i * 3 + 1] = 0.45 + t * 0.45
      this.eCol[i * 3 + 2] = 0.15
    }
    const geo = this.embers.geometry
    geo.attributes.position!.needsUpdate = true
    geo.attributes.color!.needsUpdate = true
    geo.attributes.aAlpha!.needsUpdate = true
  }

  private writeFeathers(forward: Vector3): void {
    this.side.copy(forward).cross(this.up)
    if (this.side.lengthSq() < 1e-4) this.side.set(1, 0, 0)
    this.side.normalize()
    const side = this.side
    for (let i = 0; i < this.feather.length; i++) {
      const s = this.feather[i]!
      const base = i * 18
      const cbase = i * 24
      const alive = s.life > 0
      const t = alive ? s.life / s.max : 0
      const len = 0.35 + (1 - t) * 0.9
      const w = 0.06 * t
      const hx = s.vx * 0.04 - forward.x * len
      const hy = s.vy * 0.04 - forward.y * len
      const hz = s.vz * 0.04 - forward.z * len
      const ax = alive ? s.x + side.x * w : 0
      const ay = alive ? s.y + side.y * w : 0
      const az = alive ? s.z + side.z * w : 0
      const bx = alive ? s.x - side.x * w : 0
      const by = alive ? s.y - side.y * w : 0
      const bz = alive ? s.z - side.z * w : 0
      const cx = alive ? s.x + hx : 0
      const cy = alive ? s.y + hy : 0
      const cz = alive ? s.z + hz : 0
      const tri = [ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, bx, by, bz]
      for (let k = 0; k < 18; k++) this.fPos[base + k] = tri[k] ?? 0
      for (let v = 0; v < 6; v++) {
        this.fCol[cbase + v * 4] = 1.4
        this.fCol[cbase + v * 4 + 1] = 0.55 + t * 0.4
        this.fCol[cbase + v * 4 + 2] = 0.18
        this.fCol[cbase + v * 4 + 3] = t
      }
    }
    const geo = this.feathers.geometry
    geo.attributes.position!.needsUpdate = true
    geo.attributes.color!.needsUpdate = true
  }
}
