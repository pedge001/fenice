import {
  BufferAttribute,
  CircleGeometry,
  Color,
  BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  DoubleSide,
} from 'three'
import { ARENA } from '../arena'
import type { Quality } from '../quality'
import { fbm2 } from '../math'
import { terrainHeight } from './height'
import { SUN_DIR, simTime } from './uniforms'

export function createTerrain(quality: Quality): Mesh {
  const seg = quality.terrainSeg
  const geo = new PlaneGeometry(1500, 1500, seg, seg)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const grass = new Color('#2c7a3a')
  const dry = new Color('#7c8f3c')
  const rock = new Color('#7a7690')
  const sand = new Color('#d2b07a')
  const soil = new Color('#5c5348')
  const tmp = new Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const y = terrainHeight(x, z)
    pos.setY(i, y)
    const n = fbm2(x * 0.03, z * 0.03)
    const ld = Math.hypot((x - ARENA.lakeX) / ARENA.lakeRx, (z - ARENA.lakeZ) / ARENA.lakeRz)
    if (ld < 1.25 && y < 0.4) tmp.copy(sand)
    else if (y > 14) tmp.copy(rock)
    else if (y > 6) tmp.copy(dry)
    else if (n < 0.35) tmp.copy(soil)
    else tmp.copy(grass)
    tmp.multiplyScalar(0.82 + n * 0.35)
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const mat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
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
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const WATER_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec3 vWorld;
uniform vec3 uSun;
uniform float uTime;
void main() {
  vec2 p = vWorld.xz;
  // Fade capillary waves before they become narrower than a pixel.
  vec2 footprint = fwidth(p);
  float detail = 1. - smoothstep(.4, 3., max(footprint.x, footprint.y));
  float swell = sin(p.y*.051 + sin(p.x*.035) + uTime*.65) * .008;
  float ripple = sin(p.y*.63 + sin(p.x*.36) + uTime*1.7) * .027
               + sin(p.y*1.15 - p.x*.22 - uTime)*.012;
  vec3 N = normalize(vec3(.021*cos(p.x*.44+p.y+uTime)*detail,1.,swell + ripple*detail));
  vec3 R = reflect(normalize(vWorld-cameraPosition),N);
  float sun = max(dot(R,uSun),0.);
  vec3 col = mix(vec3(.035,.022,.055),vec3(.27,.125,.087),1.-smoothstep(.01,.32,abs(R.y)));
  col += vec3(1.,.41,.1)*(.48*pow(sun,14.) + 4.*pow(sun,280.));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function createLake(): Mesh {
  const geo = new CircleGeometry(1, 56)
  const mat = new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uTime: simTime,
      uSun: { value: SUN_DIR.clone() },
    },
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

/** Closed ridgelines, with warm haze accumulating between successive valleys. */
export function createMountains(): Mesh {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const count = 1536
  for (let layer = 0; layer < 3; layer++) {
    const mist = new Color('#ffb567')
    const cool = new Color('#302d4b')
    const tint = new Color(['#482936', '#84453e', '#d18052'][layer])
    for (let i = 0; i <= count; i++) {
      const angle = (i * Math.PI * 2) / count
      const x = Math.cos(angle),
        z = Math.sin(angle)
      // Leave room for the far shore and rooftops before the first foothills.
      const radius = 345 + 102 * layer
      const detail = fbm2(x * 36 + 12 * layer, z * 36)
      const crags = fbm2(x * 140, z * 140 + 7 * layer)
      const ridge = 1 - Math.abs(2 * detail - 1)
      const h = radius * (0.003 + 0.032 * layer + 0.098 * fbm2(x * 9 + layer * 18, z * 9) + 0.024 * ridge + .018 * crags)
      const base = positions.length / 3
      for (let row = 0; row <= 5; row++) {
        const r = radius - (5 - row) * (11 + 7 * detail + 4 * fbm2(x * 15 + row, z * 15))
        positions.push(x * r, ((h + 16) * row) / 5 - 16, z * r)
        const col = tint.clone().multiplyScalar(0.38 + 0.38 * detail + 0.37 * crags + 0.035 * row)
        // Backlit crests and warm layers of valley mist, cooler away from the sunset.
        const light = Math.pow(Math.max(0, x * SUN_DIR.x + z * SUN_DIR.z), 5)
        col.lerp(cool, (1 - light) * (0.54 - layer * 0.1))
        col.lerp(mist, (1 - row / 5) ** 2 * .43 + light * (.12 + .08 * layer))
        col.multiplyScalar(.72 + light * .7)
        colors.push(col.r, col.g, col.b)
        if (i && row) {
          const k = base + row
          indices.push(k - 7, k - 6, k, k - 7, k, k - 1)
        }
      }
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geo.setIndex(indices)
  return new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false }))
}
