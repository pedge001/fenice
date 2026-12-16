import {
  BufferGeometry,
  DoubleSide,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Quaternion,
  Vector3,
  MathUtils,
} from 'three'
import { GEO, placed, span, unite } from './geom'
import { BROOM_AXIS } from '../broom-axis'
import { RidingArm, pattern } from './tailoring'
import { makeCape } from './textures'

const cloth = [makeCape(false), makeCape(true)]
const leather = new MeshStandardMaterial({ color: '#231827', roughness: 0.42 })
const brass = new MeshStandardMaterial({ color: '#ffbf54', metalness: 0.64, roughness: 0.27 })
const visor = new MeshStandardMaterial({ color: '#28415e', roughness: 0.13, metalness: 0.78 })

/** A mounted pilot with a pivot at the waist and a separate helmet and mantle. */
export class Rider extends Group {
  private readonly fabric = new MeshStandardMaterial({ roughness: 0.78 })
  private readonly chest = new Group()
  private readonly helmet = new Group()
  private readonly cape = new Mesh(
    new PlaneGeometry(1, 1, 16, 20),
    new MeshStandardMaterial({ side: DoubleSide, roughness: 0.82, map: cloth[0] }),
  )
  private readonly arms: RidingArm[] = []
  private load = 0
  private drift = 0
  private bank = 0
  private wind = 0
  private phase = 0
  constructor() {
    super()
    this.setSide(false)
    const ball = new SphereGeometry(1, 20, 14)
    const suit = [
      pattern(
        [0.017, 0.125, 0.11, 0.015],
        [0.1, 0.152, 0.114, -0.034],
        [0.18, 0.148, 0.113, -0.071],
        [0.244, 0.163, 0.139, -0.106],
        [0.345, 0.193, 0.147, -0.157],
        [0.41, 0.213, 0.127, -0.187],
        [0.451, 0.207, 0.105, -0.199],
        [0.48, 0.111, 0.088, -0.216],
        [0.53, 0.083, 0.082, -0.24],
      ),
      pattern(
        [0.455, 0.147, 0.106, -0.212],
        [0.477, 0.141, 0.124, -0.214],
        [0.49, 0.146, 0.13, -0.22],
        [0.527, 0.122, 0.109, -0.238],
      ),
    ]
    const boots = [placed(ball, 0, 0.022, 0.028, 0, 0.169, 0.124, 0.141)]
    const straps: BufferGeometry[] = [pattern([0.097, 0.155, 0.12, -0.035], [0.155, 0.158, 0.124, -0.063])]
    const trim: BufferGeometry[] = []
    const mask = [
      pattern(
        [-0.128, 0.044, 0.061, -0.044],
        [-0.103, 0.077, 0.092, -0.025],
        [-0.04, 0.101, 0.113, -0.012],
        [0.024, 0.109, 0.13],
        [0.08, 0.102, 0.112, 0.008],
        [0.122, 0.075, 0.081, 0.009],
        [0.143, 0.038, 0.04],
        [0.148, 0.001, 0.001],
      ),
      placed(ball, 0, -0.078, -0.093, 0, 0.072, 0.058, 0.057),
    ]
    const brow: BufferGeometry[] = [
      new TorusGeometry(0.118, 0.0035, 6, 32, Math.PI).scale(1, 1.22, 1).rotateY(Math.PI / 2),
    ]
    const glass: BufferGeometry[] = []
    const buckles = [placed(GEO.box, 0, 0.123, -0.175, 0, 0.075, 0.046, 0.016)]
    for (const s of [-1, 1]) {
      const arm = new RidingArm(s, this.fabric, leather, brass)
      this.arms.push(arm)
      this.add(arm)
      trim.push(placed(ball, 0.192 * s, 0.445, -0.189, 0, 0.082, 0.049, 0.103))
      straps.push(span(GEO.cyl, 0.173 * s, 0.443, -0.271, 0.111 * s, 0.35, -0.281, 0.035))
      straps.push(span(GEO.cyl, 0.111 * s, 0.35, -0.281, 0.09 * s, 0.153, -0.162, 0.034))
      // The cupped fingers close around the same axis on both grips.
      const z = BROOM_AXIS.grip.z + (s > 0 ? 0.155 : 0)
      boots.push(placed(ball, s * 0.033, -0.054, z, 0, 0.049, 0.052, 0.072))
      for (let i = 0; i < 4; i++)
        boots.push(placed(ball, -0.018 * s, -0.055, z + 0.03 * (i - 1.5), 0, 0.042, 0.033, 0.017))
      boots.push(placed(ball, 0, -0.072, z + 0.054, 0, 0.062, 0.025, 0.024))
      const hip = new Vector3(s * 0.102, 0.038, 0.05)
      const knee = new Vector3(s * 0.171, -0.253, -0.246)
      const ankle = new Vector3(s * 0.18, -0.574, 0.058)
      const leg = (g: BufferGeometry, a: Vector3, b: Vector3) => {
        const axis = b.clone().sub(a)
        return g
          .scale(1, axis.length(), 1)
          .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()))
          .translate(a.x, a.y, a.z)
      }
      boots.push(
        leg(
          pattern(
            [-0.16, 0.028, 0.032],
            [-0.04, 0.096, 0.099],
            [0.24, 0.1, 0.108],
            [0.53, 0.085, 0.091],
            [0.83, 0.068, 0.074],
            [1.05, 0.062, 0.063],
          ),
          hip,
          knee,
        ),
      )
      boots.push(placed(ball, knee.x, knee.y, knee.z, 0, 0.073, 0.077, 0.082))
      boots.push(
        leg(
          pattern(
            [0, 0.062, 0.063],
            [0.18, 0.071, 0.073],
            [0.21, 0.079, 0.083],
            [0.27, 0.08, 0.08],
            [0.34, 0.071, 0.076],
            [0.53, 0.063, 0.069],
            [0.81, 0.042, 0.047],
            [1.04, 0.056, 0.063],
          ),
          knee,
          ankle,
        ),
      )
      buckles.push(placed(ball, knee.x, -0.266, -0.31, 0, 0.06, 0.062, 0.019))
      for (const [t, r] of [
        [0.205, 0.084],
        [0.282, 0.079],
        [0.83, 0.052],
      ])
        buckles.push(leg(new CylinderGeometry(r, r, 0.026, 16).translate(0, t, 0), knee, ankle))
      boots.push(
        pattern(
          [-0.668, 0.001, 0.001, -0.016],
          [-0.665, 0.066, 0.137, -0.016],
          [-0.626, 0.067, 0.14, -0.016],
          [-0.603, 0.062, 0.122, -0.002],
          [-0.565, 0.055, 0.067, 0.045],
          [-0.551, 0.044, 0.049, 0.05],
        ).translate(ankle.x, 0, 0),
      )
      brow.push(
        new TorusGeometry(0.038, 0.006, 8, 24)
          .scale(1.13, 0.92, 1)
          .rotateY(-s * 0.23)
          .translate(0.047 * s, -0.008, -0.126),
      )
      glass.push(placed(ball, 0.047 * s, -0.008, -0.127, -s * 0.23, 0.042, 0.034, 0.018))
      brow.push(placed(ball, 0.106 * s, -0.009, 0, 0, 0.013, 0.045, 0.042))
      mask.push(placed(ball, 0.112 * s, -0.009, 0, 0, 0.012, 0.033, 0.034))
    }
    this.add(new Mesh(unite(buckles)!, brass))
    straps.push(span(GEO.cyl, 0, 0.475, -0.224, 0, 0.595, -0.271, 0.15))
    this.helmet.position.set(0, 0.639, -0.285)
    this.helmet.add(new Mesh(unite(mask)!, leather), new Mesh(unite(brow)!, brass), new Mesh(unite(glass)!, visor))
    this.chest.add(
      this.helmet,
      this.cape,
      new Mesh(unite(suit)!, this.fabric),
      new Mesh(unite(straps)!, leather),
      new Mesh(unite(trim)!, brass),
    )
    this.add(this.chest, new Mesh(unite(boots)!, leather))
    this.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = true
    })
    this.animate(0, 0, 0, 0)
    ball.dispose()
  }
  setSide(indigo: boolean) {
    this.fabric.color.set(indigo ? '#495eff' : '#d53818')
    this.fabric.emissive.copy(this.fabric.color).multiplyScalar(0.22)
    this.cape.material.map = cloth[Number(indigo)]
    this.cape.material.emissive.copy(this.fabric.emissive).multiplyScalar(0.52)
  }
  animate(time: number, dt: number, speed: number, roll: number, pitch = 0, slip = 0) {
    const brace = MathUtils.clamp((24 - speed) / 24, 0, 1)
    this.load = MathUtils.damp(this.load, pitch * .12 + brace * .17, 6, dt)
    this.drift = MathUtils.damp(this.drift, MathUtils.clamp(slip / 18,-1,1), 4, dt)
    this.wind = MathUtils.damp(this.wind, Math.min(1, Math.abs(speed) / 52), 5, dt)
    this.phase += dt * (3.3 + this.wind * 3.6)
    this.bank = MathUtils.damp(this.bank, roll, 7, dt)
    this.chest.rotation.set(this.load - 0.128 * this.wind + 0.009 * Math.sin(time * 2.5), -this.drift * .1, this.bank * 0.19)
    for (const arm of this.arms) arm.pose(this.chest)
    this.helmet.rotation.set(0.095 * this.wind - this.load * .8, -0.34 * this.bank - .2 * roll, -0.57 * this.bank)
    // Pin the shoulder edge. Successive rows trail the bank and lift with airspeed.
    const geo = this.cape.geometry
    const { position, uv } = geo.attributes
    for (let i = 0; i < position.count; i++) {
      const x = uv.getX(i) - 0.5,
        t = 1 - uv.getY(i)
      const phase = t * 8 - this.phase
      const fold = Math.cos(26 * x + Math.sin(phase) * 0.88 * t)
      const flap = Math.sin(phase + 3 * x) * (0.025 + 0.058 * this.wind)
      position.setXYZ(
        i,
        x * (0.41 + 0.36 * t) + t * t * (this.bank * 0.39 - this.drift * .32 + 0.038 * Math.sin(phase)),
        0.506 - t * (0.57 - 0.42 * this.wind) + (0.013 + t * 0.042) * fold + t * flap,
        -0.11 + t * (0.96 + 0.33 * this.wind) - t * t * (0.52 * x * x + 0.13 * Math.exp(-124 * x * x)),
      )
    }
    position.needsUpdate = true
    geo.computeVertexNormals()
  }
}
