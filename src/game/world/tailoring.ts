import { BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { unite } from './geom'
import { BROOM_AXIS } from '../broom-axis'

// Cross sections run from bottom to top in local Y. They describe the width,
// depth and fore/aft shift at each seam of a garment.
type Section = [y: number, width: number, depth: number, z?: number]
export function pattern(...rows: Section[]): BufferGeometry {
  const sides = 20
  const geo = new CylinderGeometry(1, 1, 1, sides, rows.length - 1, true)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const [y, w, d, z = 0] = rows[rows.length - 1 - Math.floor(i / (sides + 1))]
    p.setXYZ(i, p.getX(i) * w, y, p.getZ(i) * d + z)
  }
  geo.computeVertexNormals()
  return geo
}

const up = new Vector3(0, 1, 0)
function fit(part: Group, from: Vector3, to: Vector3, axis: Vector3) {
  axis.subVectors(to, from)
  part.scale.y = axis.length()
  part.position.copy(from)
  part.quaternion.setFromUnitVectors(up, axis.normalize())
}

/** Two-link arm. Solve in broom space, after the torso banks. */
export class RidingArm extends Group {
  private readonly upper = new Group()
  private readonly lower = new Group()
  private readonly wrist = new Vector3()
  private readonly shoulder = new Vector3()
  private readonly axis = new Vector3()
  private readonly elbow = new Vector3()
  private readonly bend = new Vector3()
  constructor(
    private readonly side: number,
    jersey: MeshStandardMaterial,
    hide: MeshStandardMaterial,
    metal: MeshStandardMaterial,
  ) {
    super()
    this.wrist.set(0, BROOM_AXIS.grip.y, BROOM_AXIS.grip.z + (side > 0 ? 0.155 : 0))
    const sleeve = pattern(
      [-0.14, 0.015, 0.013],
      [-0.06, 0.068, 0.07],
      [0.12, 0.085, 0.086],
      [0.36, 0.079, 0.082],
      [0.68, 0.064, 0.069],
      [0.78, 0.068, 0.073],
      [0.91, 0.052, 0.055],
      [1.08, 0.044, 0.047],
      [1.12, 0.001, 0.001],
    )
    const cuff = pattern(
      [-0.09, 0.001, 0.001],
      [0, 0.058, 0.058],
      [0.18, 0.073, 0.065],
      [0.41, 0.065, 0.06],
      [0.79, 0.042, 0.042],
      [1, 0.044, 0.042],
    )
    this.upper.add(new Mesh(sleeve, jersey))
    this.lower.add(new Mesh(cuff, hide))
    const bands = [0.18, 0.26, 0.76].map((t) => {
      const r = 0.083 - 0.048 * t
      return new CylinderGeometry(r, r, 0.033, 18).translate(0, t, 0)
    })
    this.lower.add(new Mesh(unite(bands)!, metal))
    this.add(this.upper, this.lower)
  }
  pose(chest: Group) {
    this.shoulder.set(0.184 * this.side, 0.42, -0.188).applyQuaternion(chest.quaternion)
    const d = this.axis.subVectors(this.wrist, this.shoulder).length()
    this.axis.normalize()
    // Project the outward/backward elbow direction onto the bend plane.
    this.bend.set(this.side * 0.72, -0.27, 1)
    this.bend.addScaledVector(this.axis, -this.axis.dot(this.bend)).normalize()
    const along = (d * d + 0.302 ** 2 - 0.324 ** 2) / (2 * d)
    const height = Math.sqrt(Math.max(0, 0.302 ** 2 - along * along))
    this.elbow.copy(this.shoulder).addScaledVector(this.axis, along).addScaledVector(this.bend, height)
    fit(this.upper, this.shoulder, this.elbow, this.axis)
    fit(this.lower, this.elbow, this.wrist, this.axis)
  }
}
