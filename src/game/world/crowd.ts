import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Quality } from '../quality'
import { simTime } from './uniforms'

export interface CrowdSeat {
  x: number
  y: number
  z: number
  ox: number
  oz: number
  kind: 'indigo' | 'ember' | 'gold'
}

const ROBE: Record<CrowdSeat['kind'], Color> = {
  indigo: new Color('#3a2a6e'),
  ember: new Color('#b8431c'),
  gold: new Color('#e0b15a'),
}

function personGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const push = (g: BufferGeometry, x: number, y: number, z: number) => {
    g.translate(x, y, z)
    parts.push(g)
  }
  push(new CapsuleGeometry(0.11, 0.28, 2, 6), 0, 0.72, 0)
  push(new SphereGeometry(0.11, 8, 6), 0, 1.12, 0)
  push(new CapsuleGeometry(0.045, 0.28, 1, 5), -0.07, 0.28, 0)
  push(new CapsuleGeometry(0.045, 0.28, 1, 5), 0.07, 0.28, 0)
  const leftArm = new CapsuleGeometry(0.038, 0.22, 1, 4)
  leftArm.rotateZ(0.9)
  leftArm.translate(-0.16, 0.7, 0.02)
  parts.push(leftArm)
  const rightArm = new CapsuleGeometry(0.038, 0.22, 1, 4)
  rightArm.rotateZ(-0.9)
  rightArm.translate(0.16, 0.7, 0.02)
  parts.push(rightArm)
  push(new BoxGeometry(0.16, 0.05, 0.06), 0, 0.96, 0.09)
  const merged = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  if (!merged) throw new Error('crowd')
  return merged
}

function idleMaterial(kind: CrowdSeat['kind'], animate: boolean): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.2,
  })
  if (!animate) return mat
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = simTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float feniceId = float(gl_InstanceID);
          float sway = sin(uTime * 1.6 + feniceId * 0.73) * 0.045;
          sway += sin(uTime * 2.7 + feniceId) * 0.015;
          float lift = smoothstep(0.55, 1.15, position.y);
          transformed.x += sway * lift;
          transformed.z += cos(uTime * 1.3 + feniceId * 0.5) * 0.02 * lift;
        #endif`,
      )
  }
  mat.customProgramCacheKey = () => `fenice-crowd-${kind}`
  return mat
}

/** Low-poly spectators. Desktop and medium tiers sway; low tier stays still. */
export function createCrowd(seats: CrowdSeat[], quality: Quality): Group {
  const group = new Group()
  group.name = 'crowd'
  if (!quality.crowd || seats.length === 0) return group
  const geo = personGeometry()
  const kinds: CrowdSeat['kind'][] = ['indigo', 'ember', 'gold']
  const animate = quality.tier !== 'low'
  const dummy = new Object3D()
  for (const kind of kinds) {
    const mine = seats.filter((s) => s.kind === kind)
    if (mine.length === 0) continue
    const mesh = new InstancedMesh(geo, idleMaterial(kind, animate), mine.length)
    mesh.castShadow = false
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    mine.forEach((s, i) => {
      const n = 0.9 + ((i * 17) % 7) * 0.035
      dummy.position.set(s.x - s.ox * 0.02, s.y + 0.02, s.z - s.oz * 0.02)
      dummy.scale.setScalar(n)
      dummy.lookAt(s.x + s.ox, s.y + 0.4, s.z + s.oz)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      const tint = ROBE[kind].clone()
      tint.offsetHSL(0, 0, ((i % 5) - 2) * 0.03)
      mesh.setColorAt(i, tint)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    group.add(mesh)
  }
  return group
}
