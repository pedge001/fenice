import { Group, Mesh, MeshStandardMaterial } from 'three'
import { ARENA } from '../arena'
import { GEO, placed, unite } from './geom'
import { BufferGeometry, SphereGeometry, TorusGeometry } from 'three'

const goldMat = new MeshStandardMaterial({
  color: '#f0c56e',
  metalness: 0.9,
  roughness: 0.28,
  envMapIntensity: 1.2,
})
const emberMat = new MeshStandardMaterial({
  color: '#3a1208',
  emissive: '#ff5c24',
  emissiveIntensity: 2.6,
  roughness: 0.4,
  metalness: 0.15,
})
const stoneMat = new MeshStandardMaterial({
  color: '#8a8478',
  roughness: 0.72,
  metalness: 0.08,
})

interface HoopSpec {
  x: number
  y: number
  z: number
  r: number
}

const NORTH: HoopSpec[] = [
  { x: -11.5, y: 7.6, z: -ARENA.hoopZ, r: 2.85 },
  { x: 0, y: 14.6, z: -ARENA.hoopZ - 1.2, r: 2.15 },
  { x: 11.5, y: 9.8, z: -ARENA.hoopZ, r: 2.45 },
]

function addHoop(gold: BufferGeometry[], ember: BufferGeometry[], stone: BufferGeometry[], h: HoopSpec): void {
  gold.push(placed(new TorusGeometry(h.r, 0.12, 12, 40), h.x, h.y, h.z))
  ember.push(placed(new TorusGeometry(Math.max(0.4, h.r - 0.2), 0.04, 8, 32), h.x, h.y, h.z))
  gold.push(placed(new TorusGeometry(h.r + 0.2, 0.03, 8, 36), h.x, h.y, h.z))
  const colH = Math.max(0.8, h.y - h.r)
  stone.push(placed(GEO.cyl, h.x, colH / 2, h.z, 0, 0.42, colH, 0.42))
  gold.push(placed(GEO.cyl, h.x, colH * 0.62, h.z, 0, 0.56, 0.16, 0.56))
  gold.push(placed(GEO.cyl, h.x, 0.18, h.z, 0, 1.15, 0.36, 1.15))
  gold.push(placed(GEO.cone, h.x, h.y + h.r + 0.55, h.z, 0, 0.34, 1.15, 0.34))
  ember.push(placed(GEO.cone, h.x, h.y + h.r + 1.15, h.z, 0, 0.16, 0.55, 0.16))
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const px = h.x + Math.cos(a) * h.r
    const py = h.y + Math.sin(a) * h.r
    gold.push(placed(new SphereGeometry(0.07, 8, 6), px, py, h.z))
    if (i % 2 === 0) {
      ember.push(placed(GEO.cone, px, py, h.z + 0.02, 0, 0.08, 0.28, 0.08))
    }
  }
  gold.push(placed(new TorusGeometry(h.r * 0.72, 0.035, 8, 24), h.x, h.y, h.z))
  for (let i = 0; i < 5; i++) {
    const a = -0.5 + i * 0.25
    ember.push(
      placed(GEO.cone, h.x + Math.sin(a) * 0.35, h.y + h.r + 0.55 + i * 0.02, h.z, 0, 0.1, 0.55, 0.1),
    )
  }
}

export function createHoops(): Group {
  const gold: BufferGeometry[] = []
  const ember: BufferGeometry[] = []
  const stone: BufferGeometry[] = []
  for (const h of NORTH) {
    addHoop(gold, ember, stone, h)
    addHoop(gold, ember, stone, { x: h.x, y: h.y, z: -h.z, r: h.r })
  }
  const group = new Group()
  group.name = 'hoops'
  const add = (parts: BufferGeometry[], mat: MeshStandardMaterial, shadow: boolean) => {
    const geo = unite(parts)
    if (!geo) return
    const mesh = new Mesh(geo, mat)
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    group.add(mesh)
  }
  add(gold, goldMat, true)
  add(ember, emberMat, false)
  add(stone, stoneMat, true)
  return group
}
