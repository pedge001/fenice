import {
  BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { BROOM_AXIS, SHAFT_ROTATION_X } from '../broom-axis'
import type { Quality } from '../quality'
import { placed, unite } from './geom'
import { makeHide, makeBracer, makeLeather, makeWoodMaps } from './textures'

export const FIRST_PERSON_OFFSET = -0.135

/** Model the wrist and curled fingers in the same space as the handle. */
function gauntlet(
  side: number,
  hide: MeshStandardMaterial,
  sleeveMat: MeshStandardMaterial,
  brass: MeshStandardMaterial,
): Group {
  const hand = new Group()
  const leather: BufferGeometry[] = []
  const trim: BufferGeometry[] = []
  const palm = new SphereGeometry(1, 24, 16)
  leather.push(placed(palm, side * 0.032, 0.016, 0, 0, 0.061, 0.061, 0.084))
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.035
    const y = 0.047 - 0.005 * Math.abs(i - 1)
    const size = 0.022 - i * 0.001
    leather.push(new CapsuleGeometry(size, 0.067, 5, 12).rotateZ(1.52).translate(side * 0.005, y, z))
    leather.push(new CapsuleGeometry(size, 0.052, 5, 12).rotateZ(-side * 0.17).translate(-side * 0.039, 0.012, z))
    leather.push(
      new CapsuleGeometry(size * 0.91, 0.026, 4, 12).rotateZ(1.24 * side).translate(-side * 0.026, -0.025, z),
    )
  }
  leather.push(
    new CapsuleGeometry(0.029, 0.081, 6, 16)
      .rotateX(1.31)
      .rotateY(-side * 0.95)
      .translate(side * 0.009, 0.004, 0.067),
  )
  // Rolled cuff, piping and a row of rivets on the bracer.
  const axis = new Vector3(side * 0.54, -0.31, 0.79).normalize()
  const rot = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis)
  const origin = new Vector3(side * 0.049, 0.01, 0.025)
  const sleeve = (g: BufferGeometry, d: number) =>
    g.applyQuaternion(rot).translate(origin.x + axis.x * d, origin.y + axis.y * d, origin.z + axis.z * d)
  hand.add(new Mesh(sleeve(new CylinderGeometry(0.103, 0.055, 0.45, 40), 0.225), sleeveMat))
  // Knuckle pads and gathered leather at the wrist.
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.035
    leather.push(placed(palm, side * 0.038, 0.059 - 0.007 * Math.abs(i - 1), z, 0, 0.028, 0.016, 0.017))
  }
  for (let i = 0; i < 4; i++) {
    leather.push(
      sleeve(
        new TorusGeometry(0.057 + i * 0.001, 0.005, 7, 28).rotateX(Math.PI / 2 + 0.048 * Math.sin(i * 2)),
        0.023 + i * 0.009,
      ),
    )
  }
  for (const d of [0.081, 0.19]) {
    const r = 0.066 + d * 0.105
    leather.push(sleeve(new CylinderGeometry(r + 0.003, r, 0.048, 32), d))
    for (const edge of [-0.021, 0.021]) {
      trim.push(sleeve(new TorusGeometry(r + 0.002, 0.002, 6, 32).rotateX(Math.PI / 2), d + edge))
    }
    // Recessed segments along the rolled cuff edge.
    for (let i = 0; i < 32; i++) {
      const stitch = new TorusGeometry(r + 0.0027, 0.0008, 4, 3, 0.12)
      trim.push(sleeve(stitch.rotateZ(i * Math.PI / 16).rotateX(Math.PI / 2), d + 0.014))
    }
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5
      trim.push(
        sleeve(new SphereGeometry(0.004, 8, 6).translate(Math.cos(a) * (r + 0.002), 0, Math.sin(a) * (r + 0.002)), d),
      )
    }
  }
  hand.add(new Mesh(unite(leather)!, hide), new Mesh(unite(trim)!, brass))
  palm.dispose()
  return hand
}

/** First-person broom. Thin tip and grips sit on −Z (ahead). Bristles sit on +Z (behind the camera). */
export function createBroom(quality: Quality): Group {
  const group = new Group()
  group.name = 'broom'
  const woodMaps = makeWoodMaps()
  const wood = new MeshPhysicalMaterial({
    clearcoat: quality.tier === 'low' ? 0 : 0.46,
    clearcoatRoughness: 0.29,
    map: woodMaps.map,
    normalMap: woodMaps.normal,
    roughness: 0.34,
    metalness: 0.02,
    color: '#c48a55',
  })
  const gold = new MeshStandardMaterial({
    color: '#f0c56e',
    metalness: 0.92,
    roughness: 0.26,
    envMapIntensity: 1.25,
  })
  const leather = new MeshStandardMaterial({
    map: makeLeather(),
    color: '#ffffff',
    roughness: 0.58,
    metalness: 0.04,
  })
  const bristleMat = new MeshStandardMaterial({
    color: '#3a2614',
    roughness: 0.9,
    metalness: 0.0,
  })
  const { map, relief } = makeHide()
  const sleeveMat = new MeshStandardMaterial({
    map: makeBracer(),
    bumpMap: relief,
    bumpScale: 0.003,
    roughnessMap: relief,
    roughness: 0.64,
  })
  const gloveMat = new MeshStandardMaterial({
    color: '#805345',
    map,
    roughnessMap: relief,
    bumpMap: relief,
    bumpScale: 0.004,
    roughness: 0.78,
    metalness: 0,
    emissive: '#3a1408',
    emissiveIntensity: 0.18,
  })

  const shaftY = BROOM_AXIS.tip.y
  const bristle = BROOM_AXIS.bristle
  // One rigid axis for the wood, ferrules, grip and binding. The cap extends
  // from the end of the wood to the flight rig's authored tip.
  const capScale = 1.32
  const capZ = BROOM_AXIS.tip.z + capScale * (0.075 + 0.054 * 0.72)
  const shaft = new Mesh(new CylinderGeometry(0.034, 0.037, bristle.z - capZ, 32), wood)
  shaft.name = 'shaft'
  shaft.rotation.x = SHAFT_ROTATION_X
  shaft.position.set(0, shaftY, (capZ + bristle.z) / 2)
  group.add(shaft)

  const pommel = new Group()
  pommel.name = 'pommel'
  pommel.position.set(0, shaftY, capZ)
  pommel.scale.setScalar(capScale)
  pommel.rotation.x = SHAFT_ROTATION_X
  const mounts: BufferGeometry[] = []
  const inset = new Mesh(new CylinderGeometry(0.052, 0.047, 0.158, 40), leather)
  pommel.add(inset)
  mounts.push(new SphereGeometry(0.054, 32, 16).scale(1, 0.72, 1).translate(0, 0.075, 0))
  for (const y of [-0.084, -0.067, 0.051, 0.071]) {
    mounts.push(new TorusGeometry(y < 0 ? 0.048 : 0.053, 0.006, 10, 40).rotateX(Math.PI / 2).translate(0, y, 0))
  }
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6
    for (const sign of [-1, 1]) {
      const leaf = new TorusGeometry(0.047, 0.0028, 6, 16, Math.PI)
      leaf
        .scale(1, 0.28, 1)
        .rotateZ((sign * Math.PI) / 2)
        .translate(0, -0.007, 0.052)
        .rotateY(angle)
      mounts.push(leaf)
    }
    mounts.push(new SphereGeometry(0.005, 8, 6).translate(0, -0.007, 0.054).rotateY(angle))
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16
    mounts.push(new SphereGeometry(0.0038, 8, 5).translate(0, -0.076, 0.051).rotateY(a))
  }
  // Inlaid ferrules at the neck.
  for (const y of [-0.117, -0.178, -0.193]) {
    mounts.push(new TorusGeometry(0.027, 0.0028, 8, 36).rotateX(Math.PI / 2).translate(0, y, 0))
  }
  pommel.add(new Mesh(unite(mounts)!, gold))
  group.add(pommel)
  const bristles: BufferGeometry[] = [
    new CylinderGeometry(0.097, 0.041, 0.38, 18).rotateX(Math.PI / 2).translate(0, bristle.y - 0.012, bristle.z + 0.12),
  ]
  for (let i = 0; i < quality.bristles; i++) {
    const a = (i / quality.bristles) * Math.PI * 2
    const spread = 0.16 + (i % 5) * 0.02
    const len = 0.42 + (i % 7) * 0.028
    const geo = new CylinderGeometry(0.004, 0.014, len, 4)
    const dir = new Vector3(Math.cos(a) * spread, Math.sin(a) * spread * 0.65 - 0.05, 1).normalize()
    const quat = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir)
    const pos = new Vector3(Math.cos(a) * 0.04, bristle.y + Math.sin(a) * 0.03, bristle.z - 0.06)
    pos.addScaledVector(dir, len * 0.42)
    geo.applyMatrix4(new Matrix4().compose(pos, quat, new Vector3(1, 1, 1)))
    bristles.push(geo)
  }
  const bristleGeo = unite(bristles)
  if (bristleGeo) {
    const mesh = new Mesh(bristleGeo, bristleMat)
    mesh.castShadow = true
    group.add(mesh)
  }
  const tie = new Mesh(new TorusGeometry(0.049, 0.011, 6, 14), gold)
  tie.position.set(0, shaftY, bristle.z - 0.08)
  group.add(tie)

  const left = gauntlet(-1, gloveMat, sleeveMat, gold)
  left.name = 'grip'
  left.position.copy(BROOM_AXIS.grip)
  const right = gauntlet(1, gloveMat, sleeveMat, gold)
  right.name = 'free-hand'
  right.position.set(0.17 - FIRST_PERSON_OFFSET, -0.116, -0.465)
  right.rotation.set(0.18, 0.34, -0.7)
  const sleeves = new Group()
  sleeves.name = 'first-person'
  sleeves.add(left, right)
  group.add(sleeves)
  group.traverse((obj) => {
    if (obj instanceof Mesh) obj.castShadow = true
  })
  return group
}
