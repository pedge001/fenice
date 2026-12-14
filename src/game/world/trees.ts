import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ARENA } from '../arena'
import type { Quality } from '../quality'
import { hash2 } from '../math'
import { terrainHeight } from './height'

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

export function createTrees(quality: Quality): InstancedMesh | null {
  if (quality.trees <= 0) return null
  const trunk = new CylinderGeometry(0.16, 0.24, 1.5, 5)
  trunk.translate(0, 0.75, 0)
  paint(trunk, new Color('#5a3a22'))
  const c1 = new ConeGeometry(1.15, 2.5, 6)
  c1.translate(0, 2.3, 0)
  paint(c1, new Color('#2f6a32'))
  const c2 = new ConeGeometry(0.72, 1.7, 6)
  c2.translate(0, 3.55, 0)
  paint(c2, new Color('#c4a24a'))
  const geo = mergeGeometries([trunk, c1, c2], false)
  trunk.dispose()
  c1.dispose()
  c2.dispose()
  if (!geo) return null
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 })
  const mesh = new InstancedMesh(geo, mat, quality.trees)
  const dummy = new Object3D()
  let n = 0
  for (let i = 0; i < quality.trees * 3 && n < quality.trees; i++) {
    const a = hash2(i, 2) * Math.PI * 2
    const rad = 120 + hash2(i, 5) * 150
    const x = Math.cos(a) * rad
    const z = Math.sin(a) * rad * 1.04
    const lake = Math.hypot((x - ARENA.lakeX) / ARENA.lakeRx, (z - ARENA.lakeZ) / ARENA.lakeRz)
    if (lake < 1.25) continue
    if (Math.hypot(x / ARENA.boundX, z / ARENA.boundZ) < 1.35) continue
    const y = terrainHeight(x, z)
    if (y < -0.2) continue
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, a, 0)
    const s = 0.75 + hash2(i, 9) * 1.35
    dummy.scale.set(s, s * (0.85 + hash2(i, 4) * 0.5), s)
    dummy.updateMatrix()
    mesh.setMatrixAt(n, dummy.matrix)
    n += 1
  }
  mesh.count = Math.max(0, n)
  mesh.instanceMatrix.needsUpdate = true
  mesh.name = 'trees'
  return mesh
}
