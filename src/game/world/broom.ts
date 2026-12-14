import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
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
import type { Quality } from '../quality'
import { cc0, cloneRepeat } from './assets'
import { unite } from './geom'
import { VIEW_LAYER } from './uniforms'

function hand(side: number): BufferGeometry {
  const parts: BufferGeometry[] = []
  const q = new Quaternion()
  const add = (
    g: BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    q.setFromEuler(new Euler(rx, ry, rz))
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, 1, 1)))
    parts.push(g)
  }
  add(new BoxGeometry(0.1, 0.038, 0.12), side * 0.012, 0.05, 0)
  add(new BoxGeometry(0.092, 0.022, 0.028), 0, 0.062, -0.045)
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.022
    add(new SphereGeometry(0.012, 6, 5), x, 0.058, -0.03)
    add(new CapsuleGeometry(0.009, 0.042, 2, 6), x, 0.04, -0.07, 1.15, 0, side * 0.04)
    add(new CapsuleGeometry(0.008, 0.03, 2, 5), x + side * 0.004, 0.012, -0.105, 2.15, 0, side * 0.08)
  }
  add(new CapsuleGeometry(0.011, 0.046, 2, 6), side * 0.058, 0.03, 0.02, 0.45, side * 0.2, -side * 1.15)
  add(new SphereGeometry(0.014, 6, 5), side * 0.048, 0.04, 0.0)
  add(new CylinderGeometry(0.042, 0.05, 0.07, 8), 0, 0.03, 0.09, Math.PI / 2, 0, 0)
  const merged = unite(parts)
  if (!merged) throw new Error('hand')
  return merged
}

/** Shaft tip points forward (−Z). Bristles sit behind the rider (+Z). The group is on the view-model layer. */
export function createBroom(quality: Quality): Group {
  const group = new Group()
  group.name = 'broom'
  const woodMap = cloneRepeat(cc0.wood.map, 1, 3)
  const woodNor = cloneRepeat(cc0.wood.normal, 1, 3)
  const woodRough = cc0.wood.rough ? cloneRepeat(cc0.wood.rough, 1, 3) : null
  const leatherMap = cloneRepeat(cc0.leather.map, 1, 1)
  const leatherNor = cloneRepeat(cc0.leather.normal, 1, 1)

  const wood = new MeshStandardMaterial({
    map: woodMap,
    normalMap: woodNor,
    roughnessMap: woodRough ?? null,
    color: '#ffffff',
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.25,
  })
  const gold = new MeshStandardMaterial({
    color: '#a67c3d',
    metalness: 0.72,
    roughness: 0.46,
    envMapIntensity: 0.28,
  })
  const leather = new MeshStandardMaterial({
    map: leatherMap,
    normalMap: leatherNor,
    color: '#6b4228',
    roughness: 0.74,
    metalness: 0.02,
    envMapIntensity: 0.15,
  })
  const bristle = new MeshStandardMaterial({
    color: '#4a3422',
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.05,
  })

  const shaft = new Mesh(new CylinderGeometry(0.034, 0.046, 1.85, 16), wood)
  shaft.rotation.x = Math.PI / 2
  shaft.position.set(0, -0.34, -0.05)
  shaft.castShadow = true
  group.add(shaft)

  const tip = new Mesh(new SphereGeometry(0.055, 12, 10), gold)
  tip.scale.set(1, 1, 1.6)
  tip.position.set(0, -0.34, -0.98)
  group.add(tip)
  const tipCap = new Mesh(new TorusGeometry(0.05, 0.012, 8, 16), gold)
  tipCap.position.set(0, -0.34, -0.86)
  group.add(tipCap)

  for (const z of [-0.62, -0.28, 0.22]) {
    const band = new Mesh(new TorusGeometry(0.052, 0.011, 8, 18), gold)
    band.position.set(0, -0.34, z)
    group.add(band)
  }

  const gripNear = new Mesh(new CylinderGeometry(0.042, 0.042, 0.16, 12), leather)
  gripNear.rotation.x = Math.PI / 2
  gripNear.position.set(0, -0.34, -0.12)
  group.add(gripNear)
  const gripFar = new Mesh(new CylinderGeometry(0.04, 0.04, 0.14, 12), leather)
  gripFar.rotation.x = Math.PI / 2
  gripFar.position.set(0, -0.34, -0.55)
  group.add(gripFar)

  const bristles: BufferGeometry[] = []
  const count = quality.bristles
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const len = 0.42 + (i % 5) * 0.04
    const geo = new CylinderGeometry(0.007, 0.003, len, 4)
    const dir = new Vector3(Math.cos(a) * 0.16, Math.sin(a) * 0.1 + 0.02, 1).normalize()
    const quat = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir)
    const pos = new Vector3(Math.cos(a) * 0.04, -0.34 + Math.sin(a) * 0.02, 0.78)
    pos.addScaledVector(dir, len * 0.45)
    geo.applyMatrix4(new Matrix4().compose(pos, quat, new Vector3(1, 1, 1)))
    bristles.push(geo)
  }
  const bristleGeo = unite(bristles)
  if (bristleGeo) {
    const mesh = new Mesh(bristleGeo, bristle)
    mesh.castShadow = true
    group.add(mesh)
  }
  const tie = new Mesh(new TorusGeometry(0.09, 0.016, 6, 14), gold)
  tie.position.set(0, -0.34, 0.72)
  group.add(tie)

  const right = new Mesh(hand(1), leather)
  right.position.set(0.04, -0.3, -0.48)
  right.rotation.set(0.35, 0.15, -0.5)
  right.scale.setScalar(1.05)
  right.castShadow = true
  group.add(right)
  const left = new Mesh(hand(-1), leather)
  left.position.set(-0.03, -0.31, -0.78)
  left.rotation.set(0.4, -0.2, 0.45)
  left.scale.setScalar(0.95)
  left.castShadow = true
  group.add(left)
  for (const glove of [right, left]) {
    const cuff = new Mesh(new TorusGeometry(0.048, 0.008, 6, 14), gold)
    cuff.rotation.x = Math.PI / 2
    cuff.position.set(0, 0.03, 0.09)
    glove.add(cuff)
  }

  group.traverse((obj) => {
    obj.layers.set(VIEW_LAYER)
  })
  return group
}
