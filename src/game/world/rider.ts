import { BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry } from 'three'
import { GEO, placed, span, unite } from './geom'

/** The flight suit belongs to the third-person silhouette only. */
export class Rider extends Group {
  private readonly fabric = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.8 })
  constructor() {
    super()
    this.setSide(false)
    const ball = new SphereGeometry(1, 16, 12)
    const suit: BufferGeometry[] = [
      placed(ball, 0, 0.23, 0.015, 0, 0.214, 0.32, 0.164).rotateX(-0.48),
      placed(ball, 0, 0.412, -0.186, 0, 0.256, 0.136, 0.152),
    ]
    const boots = [
      placed(ball, 0, 0.615, -0.275, 0, 0.137, 0.158, 0.147),
      placed(ball, 0, 0.59, -0.36, 0, 0.137, 0.084, 0.097),
      placed(ball, 0, 0.053, 0.025, 0, 0.203, 0.131, 0.164),
    ]
    const brass = [placed(ball, 0, 0.638, -0.302, 0, 0.151, 0.023, 0.15)]
    for (const side of [-1, 1]) {
      suit.push(span(GEO.cyl, 0.18 * side, 0.418, -0.18, 0.296 * side, 0.18, -0.21, 0.152))
      boots.push(span(GEO.cyl, 0.296 * side, 0.18, -0.21, 0.164 * side, -0.064, -0.48, 0.117))
      brass.push(placed(ball, 0.22 * side, 0.429, -0.167, 0, 0.082, 0.076, 0.121))
      suit.push(span(GEO.cyl, 0.108 * side, 0.045, 0.02, 0.179 * side, -0.249, -0.275, 0.18))
      boots.push(span(GEO.cyl, 0.179 * side, -0.249, -0.275, 0.195 * side, -0.56, 0.038, 0.13))
      boots.push(placed(ball, 0.195 * side, -0.582, -0.018, 0, 0.081, 0.076, 0.158))
    }
    const cape = new PlaneGeometry(1, 1, 12, 14)
    const pos = cape.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        t = 0.5 - pos.getY(i)
      pos.setXYZ(
        i,
        x * (0.41 + 0.36 * t),
        0.49 - 0.29 * t + 0.04 * Math.cos(26 * x + t * 5),
        -0.11 + t * 1.18 - 0.54 * t * t * x * x,
      )
    }
    cape.computeVertexNormals()
    suit.push(cape)
    this.add(
      new Mesh(unite(suit)!, this.fabric),
      new Mesh(unite(boots)!, new MeshStandardMaterial({ color: '#241827', roughness: 0.44 })),
      new Mesh(unite(brass)!, new MeshStandardMaterial({ color: '#ffbf54', metalness: 0.64, roughness: 0.27 })),
    )
    for (const part of this.children) part.castShadow = true
    ball.dispose()
  }
  setSide(indigo: boolean) {
    this.fabric.color.set(indigo ? '#495eff' : '#d53818')
    this.fabric.emissive.copy(this.fabric.color).multiplyScalar(0.22)
  }
}
