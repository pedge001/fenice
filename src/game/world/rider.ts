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
  Vector3,
  MathUtils,
} from 'three'
import { GEO, placed, span, unite } from './geom'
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
  private bank = 0
  private wind = 0
  private phase = 0
  constructor() {
    super()
    this.setSide(false)
    const ball = new SphereGeometry(1, 20, 14)
    const taper = new CylinderGeometry(0.31, 0.54, 1, 14)
    const suit = [
      placed(ball, 0, 0.23, 0.015, 0, 0.2, 0.31, 0.146).rotateX(-0.48),
      placed(ball, 0, 0.412, -0.186, 0, 0.25, 0.127, 0.146),
      placed(ball, 0, 0.495, -0.21, 0, 0.166, 0.08, 0.154),
    ]
    const boots = [placed(ball, 0, 0.053, 0.025, 0, 0.203, 0.131, 0.164)]
    const straps: BufferGeometry[] = [
      new TorusGeometry(0.166, 0.028, 8, 28)
        .rotateX(Math.PI / 2)
        .scale(1, 0.96, 0.86)
        .translate(0, 0.126, -0.051),
    ]
    const trim: BufferGeometry[] = []
    const mask = [placed(ball, 0, 0, 0, 0, 0.133, 0.163, 0.145), placed(ball, 0, -0.079, -0.079, 0, 0.11, 0.076, 0.103)]
    const brow = [placed(ball, 0, 0.031, -0.026, 0, 0.144, 0.018, 0.154)]
    brow.push(new TorusGeometry(0.144, 0.005, 6, 32, Math.PI).scale(1, 1.13, 1).rotateY(Math.PI / 2))
    const glass: BufferGeometry[] = []
    for (const s of [-1, 1]) {
      suit.push(span(taper, 0.18 * s, 0.418, -0.18, 0.286 * s, 0.18, -0.21, 0.15))
      straps.push(placed(ball, 0.283 * s, 0.17, -0.214, 0, 0.077, 0.084, 0.082))
      trim.push(placed(ball, 0.219 * s, 0.431, -0.17, 0, 0.086, 0.07, 0.126))
      straps.push(span(taper, 0.18 * s, 0.44, -0.271, 0.105 * s, 0.13, -0.169, 0.04))
      boots.push(span(taper, 0.108 * s, 0.045, 0.02, 0.179 * s, -0.249, -0.275, 0.215))
      boots.push(placed(ball, 0.18 * s, -0.25, -0.272, 0, 0.091, 0.103, 0.094))
      boots.push(span(taper, 0.179 * s, -0.249, -0.275, 0.195 * s, -0.56, 0.038, 0.16))
      boots.push(placed(ball, 0.195 * s, -0.582, -0.018, 0, 0.081, 0.076, 0.158))
      brow.push(new TorusGeometry(0.046, 0.009, 8, 24).rotateY(-s * 0.23).translate(0.054 * s, -0.01, -0.142))
      glass.push(placed(ball, 0.054 * s, -0.01, -0.144, -s * 0.23, 0.045, 0.045, 0.023))
      brow.push(placed(ball, 0.129 * s, -0.011, 0, 0, 0.017, 0.055, 0.055))
      mask.push(placed(ball, 0.14 * s, -0.011, 0, 0, 0.011, 0.04, 0.04))
      // The observer sees short fitted gloves. The camera rig has separate full sleeves.
      const x = s < 0 ? -0.123 : 0.17
      const z = s < 0 ? -0.51 : -0.465
      boots.push(span(taper, 0.286 * s, 0.18, -0.21, x, -0.08, z, 0.147))
      boots.push(placed(ball, x, -0.08, z, 0, 0.077, 0.072, 0.09))
      trim.push(span(GEO.cyl, 0.286 * s, 0.18, -0.21, 0.273 * s, 0.15, -0.24, 0.148))
    }
    // Reinforced knees, layered boot cuffs, and a brass buckle.
    const buckles = [placed(GEO.box, 0, 0.12, -0.205, 0, 0.096, 0.062, 0.026)]
    for (const s of [-1, 1]) {
      buckles.push(placed(ball, 0.18 * s, -0.26, -0.351, 0, 0.068, 0.076, 0.023))
      boots.push(placed(ball, 0.195 * s, -0.633, -0.023, 0, 0.082, 0.029, 0.161))
      for (const t of [0.21, 0.32, 0.8]) {
        const p = new Vector3(0.179 * s, -0.249, -0.275)
        const dir = new Vector3(0.016 * s, -0.311, 0.313)
        p.addScaledVector(dir, t)
        const q = p.clone().addScaledVector(dir, 0.032)
        buckles.push(span(GEO.cyl, p.x, p.y, p.z, q.x, q.y, q.z, 0.184 - 0.07 * t))
      }
    }
    this.add(new Mesh(unite(buckles)!, brass))
    this.helmet.position.set(0, 0.627, -0.275)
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
    taper.dispose()
    ball.dispose()
  }
  setSide(indigo: boolean) {
    this.fabric.color.set(indigo ? '#495eff' : '#d53818')
    this.fabric.emissive.copy(this.fabric.color).multiplyScalar(0.22)
    this.cape.material.map = cloth[Number(indigo)]
    this.cape.material.emissive.copy(this.fabric.emissive).multiplyScalar(0.52)
  }
  animate(time: number, dt: number, speed: number, roll: number) {
    this.wind = MathUtils.damp(this.wind, Math.min(1, Math.abs(speed) / 52), 5, dt)
    this.phase += dt * (3.3 + this.wind * 3.6)
    this.bank = MathUtils.damp(this.bank, roll, 7, dt)
    this.chest.rotation.set(-0.128 * this.wind + 0.009 * Math.sin(time * 2.5), 0, this.bank * 0.19)
    this.helmet.rotation.set(0.095 * this.wind, -0.54 * this.bank, -0.57 * this.bank)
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
        x * (0.41 + 0.36 * t) + t * t * (this.bank * 0.39 + 0.038 * Math.sin(phase)),
        0.506 - t * (0.57 - 0.42 * this.wind) + (0.013 + t * 0.042) * fold + t * flap,
        -0.11 + t * (0.96 + 0.33 * this.wind) - t * t * (0.52 * x * x + 0.13 * Math.exp(-124 * x * x)),
      )
    }
    position.needsUpdate = true
    geo.computeVertexNormals()
  }
}
