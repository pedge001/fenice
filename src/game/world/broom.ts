import {
  BufferGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { BROOM_AXIS, SHAFT_ROTATION_X } from '../broom-axis'
import type { Quality } from '../quality'
import { unite } from './geom'
import { makeLeather, makeWoodMaps } from './textures'

function glove(side: number): BufferGeometry {
  const parts: BufferGeometry[] = []
  const q = new Quaternion()
  const add = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    q.setFromEuler(new Euler(rx, ry, rz))
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, 1, 1)))
    parts.push(g)
  }
  add(new CapsuleGeometry(0.026, 0.055, 2, 6), 0, 0.028, 0.01, 0, 0, Math.PI / 2)
  add(new SphereGeometry(0.03, 8, 6), 0, 0.04, -0.012)
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.015
    add(new CapsuleGeometry(0.009, 0.032, 1, 5), x, 0.034, -0.04, 1.15, 0, side * 0.04)
    add(new CapsuleGeometry(0.008, 0.02, 1, 4), x, 0.006, -0.062, 2.15, 0, side * 0.05)
  }
  add(new CapsuleGeometry(0.011, 0.028, 1, 5), side * 0.038, 0.012, 0.02, 0.35, 0, -side * 1.05)
  add(new CylinderGeometry(0.028, 0.032, 0.04, 8), 0, 0.012, 0.05, Math.PI / 2, 0, 0)
  const merged = unite(parts)
  if (!merged) throw new Error('glove')
  return merged
}

/** First-person broom. Thin tip and grips sit on −Z (ahead). Bristles sit on +Z (behind the camera). */
export function createBroom(quality: Quality): Group {
  const group = new Group()
  group.name = 'broom'
  const woodMaps = makeWoodMaps()
  const wood = new MeshStandardMaterial({
    map: woodMaps.map,
    normalMap: woodMaps.normal,
    roughness: 0.62,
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
  const gloveMat = new MeshStandardMaterial({
    color: '#6a3018',
    roughness: 0.55,
    metalness: 0.06,
    emissive: '#3a1408',
    emissiveIntensity: 0.18,
  })

  const tip = BROOM_AXIS.tip
  const bristle = BROOM_AXIS.bristle
  const grip = BROOM_AXIS.grip
  const shaftY = tip.y
  const thickZ = bristle.z - 0.16
  const shaftLen = thickZ - tip.z
  const shaft = new Mesh(new CylinderGeometry(0.02, 0.046, shaftLen, 14), wood)
  shaft.rotation.x = SHAFT_ROTATION_X
  shaft.position.set(0, shaftY, (tip.z + thickZ) / 2)
  shaft.castShadow = true
  group.add(shaft)

  const nose = new Mesh(new ConeGeometry(0.026, 0.18, 10), gold)
  nose.rotation.x = SHAFT_ROTATION_X
  nose.position.set(tip.x, tip.y, tip.z + 0.08)
  nose.castShadow = true
  group.add(nose)

  for (const z of [grip.z + 0.22, grip.z, grip.z - 0.28, thickZ - 0.06]) {
    const band = new Mesh(new TorusGeometry(z > 0.2 ? 0.055 : 0.04, 0.008, 8, 16), gold)
    band.position.set(0, shaftY, z)
    group.add(band)
  }

  for (const z of [grip.z, grip.z - 0.3]) {
    const wrap = new Mesh(new CylinderGeometry(0.034, 0.034, 0.16, 12), leather)
    wrap.rotation.x = SHAFT_ROTATION_X
    wrap.position.set(0, shaftY, z)
    wrap.castShadow = true
    group.add(wrap)
  }

  const bristles: BufferGeometry[] = []
  for (let i = 0; i < quality.bristles; i++) {
    const a = (i / quality.bristles) * Math.PI * 2
    const spread = 0.16 + (i % 5) * 0.02
    const len = 0.42 + (i % 7) * 0.028
    const geo = new CylinderGeometry(0.008, 0.003, len, 4)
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
  const tie = new Mesh(new TorusGeometry(0.07, 0.014, 6, 14), gold)
  tie.position.set(0, shaftY, bristle.z - 0.08)
  group.add(tie)

  const right = new Mesh(glove(1), gloveMat)
  right.position.set(0.02, shaftY + 0.045, grip.z)
  right.rotation.set(0.25, 0.08, -0.35)
  right.scale.setScalar(1.7)
  right.castShadow = true
  group.add(right)

  const left = new Mesh(glove(-1), gloveMat)
  left.position.set(-0.015, shaftY + 0.04, grip.z - 0.3)
  left.rotation.set(0.3, -0.06, 0.28)
  left.scale.setScalar(1.45)
  left.castShadow = true
  group.add(left)

  for (const hand of [right, left]) {
    const cuff = new Mesh(new TorusGeometry(0.04, 0.007, 6, 12), gold)
    cuff.rotation.x = Math.PI / 2
    cuff.position.set(0, 0.01, 0.055)
    hand.add(cuff)
  }
  return group
}
