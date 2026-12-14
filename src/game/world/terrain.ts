import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ARENA } from '../arena'
import { cc0, cloneRepeat } from './assets'
import type { Quality } from '../quality'
import { fbm2 } from '../math'
import { terrainHeight } from './height'
import { SUN_DIR, simCamera, simTime } from './uniforms'

export function createTerrain(quality: Quality): Mesh {
  const seg = quality.terrainSeg
  const geo = new PlaneGeometry(1500, 1500, seg, seg)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const grass = new Color('#3e7a3a')
  const dry = new Color('#8a7a3e')
  const rock = new Color('#6e6a78')
  const snow = new Color('#e7e4ee')
  const sand = new Color('#c4a06a')
  const soil = new Color('#4e463c')
  const tmp = new Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const y = terrainHeight(x, z)
    pos.setY(i, y)
    const slope =
      Math.abs(terrainHeight(x + 3, z) - terrainHeight(x - 3, z)) +
      Math.abs(terrainHeight(x, z + 3) - terrainHeight(x, z - 3))
    const n = fbm2(x * 0.03, z * 0.03)
    const ld = Math.hypot((x - ARENA.lakeX) / ARENA.lakeRx, (z - ARENA.lakeZ) / ARENA.lakeRz)
    if (ld < 1.2 && y < 0.6) tmp.copy(sand)
    else if (y > 22 && slope < 2.2) tmp.copy(snow)
    else if (slope > 1.6 || y > 16) tmp.copy(rock)
    else if (y > 7) tmp.copy(dry)
    else if (n < 0.32) tmp.copy(soil)
    else tmp.copy(grass)
    tmp.multiplyScalar(0.78 + n * 0.32)
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const groundMap = cloneRepeat(cc0.ground.map, 28, 28)
  const groundNor = cloneRepeat(cc0.ground.normal, 28, 28)
  const mat = new MeshStandardMaterial({
    map: groundMap,
    normalMap: groundNor,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
  })
  const mesh = new Mesh(geo, mat)
  mesh.receiveShadow = false
  mesh.name = 'terrain'
  return mesh
}

const WATER_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vec3 p = position;
  float w = sin(p.x * 0.35 + uTime * 0.8) * 0.08 + sin(p.y * 0.28 - uTime * 0.6) * 0.06;
  p.z += w;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  float dx = cos(p.x * 0.35 + uTime * 0.8) * 0.35 * 0.08;
  float dy = cos(p.y * 0.28 - uTime * 0.6) * 0.28 * 0.06;
  vec3 n = normalize(vec3(-dx, -dy, 1.0));
  vNormalW = normalize(mat3(modelMatrix) * n);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const WATER_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec3 vWorld;
varying vec3 vNormalW;
uniform vec3 uSun;
uniform vec3 uCam;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(uCam - vWorld);
  vec3 L = normalize(uSun);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 deep = vec3(0.04, 0.10, 0.26);
  vec3 shallow = vec3(0.20, 0.42, 0.48);
  vec3 col = mix(deep, shallow, fres);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 90.0);
  col += spec * vec3(1.0, 0.86, 0.55) * 1.4;
  col += vec3(0.35, 0.42, 0.7) * fres * 0.25;
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}
`

export function createLake(): Mesh {
  const geo = new CircleGeometry(1, 56)
  const mat = new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      {
        uTime: simTime,
        uSun: { value: SUN_DIR.clone() },
        uCam: simCamera,
      },
    ]),
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
  })
  const mesh = new Mesh(geo, mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(ARENA.lakeX, -0.85, ARENA.lakeZ)
  mesh.scale.set(ARENA.lakeRx, ARENA.lakeRz, 1)
  mesh.name = 'lake'
  return mesh
}

export function createMountains(): Mesh {
  const parts: BufferGeometry[] = []
  const haze = new Color('#9aa4c4')
  const far = new Color('#6d78a4')
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 36 : 28
    const radius = ring === 0 ? 980 : 760
    const tint = ring === 0 ? far : haze
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.11
      const jitter = ((i * 13) % 9) * 18
      const x = Math.cos(a) * (radius + jitter)
      const z = Math.sin(a) * (radius + jitter * 0.8)
      const h = (ring === 0 ? 160 : 90) + ((i * 5) % 11) * 18
      const base = 90 + ((i * 3) % 7) * 16
      const cone = new ConeGeometry(base, h, 6)
      cone.translate(x, h * 0.35, z)
      const cols = new Float32Array(cone.attributes.position.count * 3)
      for (let v = 0; v < cone.attributes.position.count; v++) {
        const py = cone.attributes.position.getY(v)
        const k = Math.min(1, Math.max(0, py / h))
        const snow = k > 0.72 ? 0.35 : 0
        cols[v * 3] = tint.r * (0.55 + k * 0.7) + snow
        cols[v * 3 + 1] = tint.g * (0.55 + k * 0.7) + snow
        cols[v * 3 + 2] = tint.b * (0.7 + k * 0.5) + snow * 0.9
      }
      cone.setAttribute('color', new BufferAttribute(cols, 3))
      parts.push(cone)
    }
  }
  const geo = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  if (!geo) throw new Error('mountains')
  const mat = new MeshBasicMaterial({ vertexColors: true, fog: true })
  const mesh = new Mesh(geo, mat)
  mesh.name = 'mountains'
  return mesh
}
