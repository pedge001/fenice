import {
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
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
import { unite } from './geom'
import { makeLeather, makeWoodMaps } from './textures'

function paint(geo: BufferGeometry, color: Color): void {
  const n = geo.attributes.position.count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r
    arr[i * 3 + 1] = color.g
    arr[i * 3 + 2] = color.b
  }
  geo.setAttribute('color', new BufferAttribute(arr, 3))
}

function glove(side: number): BufferGeometry {
  const parts: BufferGeometry[] = []
  const q = new Quaternion()
  const add = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    q.setFromEuler(new Euler(rx, ry, rz))
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, 1, 1)))
    parts.push(g)
  }
  add(new CapsuleGeometry(0.034, 0.07, 2, 6), side * 0.01, 0, 0.01, Math.PI / 2, 0, 0)
  for (let i = 0; i < 4; i++) {
    const fx = (i - 1.5) * 0.018
    add(new SphereGeometry(0.013, 6, 5), fx, 0.02, -0.02)
    add(new CapsuleGeometry(0.01, 0.036, 1, 5), fx, 0.028, -0.05, 1.15, 0, side * 0.05)
    add(new CapsuleGeometry(0.009, 0.026, 1, 4), fx + side * 0.004, 0.01, -0.086, 1.85, 0, side * 0.08)
  }
  add(new CapsuleGeometry(0.012, 0.038, 1, 5), side * 0.052, -0.004, 0.015, 0.35, 0.2 * side, -side * 0.85)
  add(new CylinderGeometry(0.04, 0.046, 0.05, 8), 0, -0.008, 0.07, Math.PI / 2, 0, 0)
  const merged = unite(parts)
  if (!merged) throw new Error('glove')
  return merged
}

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
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  })
  const gloveMat = new MeshStandardMaterial({
    color: '#6a3018',
    roughness: 0.55,
    metalness: 0.06,
    emissive: '#3a1408',
    emissiveIntensity: 0.15,
  })

  const shaft = new Mesh(new CylinderGeometry(0.048, 0.064, 1.55, 14), wood)
  shaft.rotation.x = Math.PI / 2
  shaft.position.set(0, -0.22, -0.02)
  shaft.castShadow = true
  group.add(shaft)

  for (const z of [-0.55, -0.12, 0.28]) {
    const band = new Mesh(new TorusGeometry(0.07, 0.014, 8, 16), gold)
    band.position.set(0, -0.22, z)
    band.castShadow = true
    group.add(band)
  }

  for (const z of [0.08, -0.32]) {
    const grip = new Mesh(new CylinderGeometry(0.058, 0.058, 0.2, 12), leather)
    grip.rotation.x = Math.PI / 2
    grip.position.set(0, -0.22, z)
    grip.castShadow = true
    group.add(grip)
  }

  const socket = new Mesh(new SphereGeometry(0.09, 12, 10), gold)
  socket.scale.set(1, 0.85, 1.3)
  socket.position.set(0, -0.24, -0.78)
  socket.castShadow = true
  group.add(socket)

  const bristles: BufferGeometry[] = []
  const base = new Color('#3a2614')
  for (let i = 0; i < quality.bristles; i++) {
    const a = (i / quality.bristles) * Math.PI * 2
    const spread = 0.18 + (i % 5) * 0.028
    const len = 0.46 + (i % 7) * 0.03
    const geo = new CylinderGeometry(0.008, 0.0032, len, 4)
    const dir = new Vector3(Math.cos(a) * spread, Math.sin(a) * spread * 0.7 - 0.08, -1).normalize()
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir)
    const pos = new Vector3(Math.cos(a) * 0.06, -0.2 + Math.sin(a) * 0.04, -0.82)
    pos.addScaledVector(dir, len * 0.42)
    geo.applyMatrix4(new Matrix4().compose(pos, q, new Vector3(1, 1, 1)))
    const tone = base.clone()
    tone.offsetHSL(0.02 * ((i % 3) - 1), 0.05, ((i % 4) - 1.5) * 0.03)
    paint(geo, tone)
    bristles.push(geo)
  }
  const bristleGeo = unite(bristles)
  if (bristleGeo) {
    const mesh = new Mesh(bristleGeo, bristleMat)
    mesh.castShadow = true
    group.add(mesh)
  }
  const tie = new Mesh(new TorusGeometry(0.11, 0.018, 6, 14), gold)
  tie.position.set(0, -0.22, -0.8)
  group.add(tie)

  const right = new Mesh(glove(1), gloveMat)
  right.position.set(0.13, -0.1, -0.58)
  right.rotation.set(1.05, 0.35, -0.7)
  right.scale.setScalar(1.75)
  right.castShadow = true
  group.add(right)

  const left = new Mesh(glove(-1), gloveMat)
  left.position.set(-0.11, -0.12, -0.82)
  left.rotation.set(0.95, -0.4, 0.65)
  left.scale.setScalar(1.45)
  left.castShadow = true
  group.add(left)

  for (const hand of [right, left]) {
    const cuff = new Mesh(new TorusGeometry(0.046, 0.008, 6, 12), gold)
    cuff.rotation.x = Math.PI / 2
    cuff.position.set(0, 0, 0.07)
    hand.add(cuff)
  }
  return group
}
