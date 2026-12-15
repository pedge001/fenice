import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedMesh,
  DoubleSide,
  EquirectangularReflectionMapping,
  Fog,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PMREMGenerator,
  Points,
  PointsMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  TextureLoader,
  type WebGLRenderer,
} from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import type { Quality } from '../quality'
import { makeCrowdSprite, makePhoenixBanner } from './textures'
import { simTime } from './uniforms'

export interface PbrSet {
  diff: Texture
  nor: Texture
  rough: Texture | null
}

export interface WorldMaps {
  stone: PbrSet
  wood: PbrSet
  leather: PbrSet
  grass: PbrSet
  rock: PbrSet
  fabricNor: Texture
  fabricRough: Texture
  banner: Texture
}

function applyWrap(tex: Texture, color: boolean): Texture {
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.colorSpace = color ? SRGBColorSpace : NoColorSpace
  tex.anisotropy = 8
  return tex
}

async function loadMap(renderer: WebGLRenderer, quality: Quality, file: string, color: boolean): Promise<Texture> {
  if (quality.compressed) {
    if (!ktxReady) {
      ktx2.detectSupport(renderer)
      ktxReady = true
    }
    const tex = await ktx2.loadAsync(`/textures/ktx2/${file}.ktx2`)
    return applyWrap(tex, color)
  }
  const tex = await new TextureLoader().loadAsync(`/textures/pbr/${file}.jpg`)
  if (!color) tex.colorSpace = tex.colorSpace
  return applyWrap(tex, color)
}

const ktx2 = new KTX2Loader().setTranscoderPath('/basis/')
let ktxReady = false

async function loadSet(
  renderer: WebGLRenderer,
  quality: Quality,
  name: string,
  withRough = true,
): Promise<PbrSet> {
  const jobs: Promise<Texture>[] = [
    loadMap(renderer, quality, `${name}_diff`, true),
    loadMap(renderer, quality, `${name}_nor`, false),
  ]
  if (withRough) jobs.push(loadMap(renderer, quality, `${name}_rough`, false))
  const [diff, nor, rough] = await Promise.all(jobs)
  return { diff, nor, rough: rough ?? null }
}

export async function loadMaps(renderer: WebGLRenderer, quality: Quality): Promise<WorldMaps> {
  const [stone, wood, leather, grass, rock, fabricNor, fabricRough] = await Promise.all([
    loadSet(renderer, quality, 'stone'),
    loadSet(renderer, quality, 'wood'),
    loadSet(renderer, quality, 'leather'),
    loadSet(renderer, quality, 'grass'),
    loadSet(renderer, quality, 'rock', false),
    loadMap(renderer, quality, 'fabric_nor', false),
    loadMap(renderer, quality, 'fabric_rough', false),
  ])
  return { stone, wood, leather, grass, rock, fabricNor, fabricRough, banner: makePhoenixBanner() }
}

function anchorAlbedo(mat: MeshStandardMaterial, hex: string, keep: number): void {
  const tint = new Color(hex)
  const key = `anchor-${hex}-${keep}`
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb = mix(vec3(${tint.r.toFixed(4)}, ${tint.g.toFixed(4)}, ${tint.b.toFixed(4)}), diffuseColor.rgb, ${keep.toFixed(2)});`,
    )
  }
  mat.customProgramCacheKey = () => key
}

function pbr(set: PbrSet, color: string, rough: number, metal: number, env = 0.6, anchor = 0.45): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    map: set.diff,
    normalMap: set.nor,
    roughnessMap: set.rough,
    color,
    roughness: rough,
    metalness: metal,
    envMapIntensity: env,
  })
  anchorAlbedo(mat, color, anchor)
  return mat
}

function dress(root: Object3D, maps: WorldMaps, gold: MeshStandardMaterial): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const name = mesh.name || (mesh.material as MeshStandardMaterial).name
    mesh.castShadow = true
    mesh.receiveShadow = true
    if (name === 'Stone') {
      mesh.material = pbr(maps.stone, '#a67c52', 0.9, 0.02, 0.3, 0.55)
      mesh.material.side = DoubleSide
    } else if (name === 'Timber') mesh.material = pbr(maps.wood, '#4a2e1c', 0.62, 0.04, 0.35, 0.4)
    else if (name === 'Wood') mesh.material = pbr(maps.wood, '#8a5a32', 0.32, 0.14, 0.7, 0.42)
    else if (name === 'Leather') {
      const mat = new MeshStandardMaterial({
        map: maps.leather.diff,
        normalMap: maps.leather.nor,
        roughnessMap: maps.leather.rough,
        color: '#ffffff',
        roughness: 0.72,
        metalness: 0.0,
        emissive: '#3a2014',
        emissiveIntensity: 0.08,
        envMapIntensity: 0.2,
      })
      anchorAlbedo(mat, '#6b4228', 0.82)
      mesh.material = mat
    }
    else if (name === 'Bristle') mesh.material = pbr(maps.wood, '#2a1a10', 0.9, 0, 0.15)
    else if (name === 'Crowd') {
      const mat = new MeshStandardMaterial({
        map: makeCrowdSprite(),
        color: '#ffffff',
        roughness: 0.8,
        metalness: 0,
        vertexColors: true,
        transparent: true,
        alphaTest: 0.4,
        side: DoubleSide,
      })
      mesh.material = mat
    } else if (name === 'Banner') {
      const mat = new MeshStandardMaterial({
        map: maps.banner,
        normalMap: maps.fabricNor,
        roughnessMap: maps.fabricRough,
        color: '#ffffff',
        roughness: 0.62,
        metalness: 0,
        emissive: '#6a1820',
        emissiveIntensity: 0.22,
        side: DoubleSide,
        envMapIntensity: 0.25,
      })
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = simTime
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            transformed.x += sin(uTime * 1.3 + position.y * 0.35) * 0.18 * uv.y;`,
          )
      }
      mesh.material = mat
    } else if (name === 'Gold' || name === 'SpireGold' || name === 'Hoop') mesh.material = gold
  })
}

function goldMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: '#f0c56e',
    metalness: 1,
    roughness: 0.28,
    emissive: '#ff7a2a',
    emissiveIntensity: 0.12,
    envMapIntensity: 1.35,
  })
}

const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('/draco/')

export async function loadGlb(url: string): Promise<Group> {
  const loader = new GLTFLoader()
  loader.setDRACOLoader(dracoLoader)
  const gltf = await loader.loadAsync(url)
  return gltf.scene
}

export function starDome(): Mesh {
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vDir = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      float hash(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      void main() {
        vec3 d = normalize(vDir);
        float up = smoothstep(0.25, 0.72, d.y);
        vec3 cell = floor(d * 180.0);
        float h = hash(cell);
        float dist = length(fract(d * 180.0) - 0.5);
        float star = smoothstep(0.04, 0.0, dist) * step(0.992, h);
        vec3 indigo = vec3(0.05, 0.08, 0.22) * up * 0.0;
        gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * star * up + indigo, star * up);
      }
    `,
  })
  const mesh = new Mesh(new SphereGeometry(1400, 24, 16), mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  mesh.name = 'stars'
  return mesh
}

export async function mountArena(scene: Object3D, rig: Object3D, maps: WorldMaps): Promise<void> {
  const gold = goldMaterial()
  const [colosseum, broom] = await Promise.all([
    loadGlb('/models/colosseum.glb'),
    loadGlb('/models/broom.glb'),
  ])
  dress(colosseum, maps, gold)
  dress(broom, maps, gold)
  colosseum.name = 'colosseum'
  scene.add(colosseum)
  broom.name = 'broom'
  rig.add(broom)
  scene.add(addCrowd())
  scene.add(starDome())
  scene.add(makeEmbers())
}

function addCrowd(): InstancedMesh {
  const rx = 44.8
  const rz = 60.4
  const bays = 48
  const steps = 8
  const per = 7
  const count = bays * steps * per
  const mesh = new InstancedMesh(
    new BoxGeometry(0.5, 1.05, 0.36).translate(0, 0.62, 0),
    new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0 }),
    count,
  )
  const heads = new InstancedMesh(
    new BoxGeometry(0.28, 0.28, 0.28),
    new MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, metalness: 0 }),
    count,
  )
  const dummy = new Object3D()
  const tint = new Color()
  let n = 0
  for (let s = 0; s < steps; s++) {
    const inset = 2.3 + s * 1.35
    const y = 3.15 + s * 0.7
    for (let bay = 0; bay < bays; bay++) {
      for (let k = 0; k < per; k++) {
        const a = ((bay + (k + 0.5) / per) / bays) * Math.PI * 2
        const nx = Math.cos(a)
        const nz = Math.sin(a)
        const len = Math.hypot(nx / (rx * rx), nz / (rz * rz)) || 1
        const ox = nx / (rx * rx) / len
        const oz = nz / (rz * rz) / len
        const px = nx * rx - ox * inset
        const pz = nz * rz - oz * inset
        dummy.position.set(px, y, pz)
        dummy.rotation.set(0, -a, 0)
        dummy.scale.set(1, 0.86 + ((bay + k + s) % 5) * 0.07, 1)
        dummy.updateMatrix()
        mesh.setMatrixAt(n, dummy.matrix)
        dummy.position.set(px, y + 1.15, pz)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        heads.setMatrixAt(n, dummy.matrix)
        const roll = (bay * 3 + k + s) % 11
        tint.set(roll % 5 === 0 ? '#e7c56a' : roll % 3 === 0 ? '#f4f0e6' : roll % 2 === 0 ? '#c41628' : '#24160f')
        mesh.setColorAt(n, tint)
        tint.set(roll % 3 === 0 ? '#d7b08a' : '#f0d2b0')
        heads.setColorAt(n, tint)
        n += 1
      }
    }
  }
  mesh.count = n
  heads.count = n
  mesh.instanceMatrix.needsUpdate = true
  heads.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  if (heads.instanceColor) heads.instanceColor.needsUpdate = true
  mesh.name = 'crowd'
  heads.name = 'crowd-heads'
  mesh.add(heads)
  return mesh
}

function makeEmbers(): Points {
  const count = 220
  const pos = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const a = (i * 2.399) % (Math.PI * 2)
    const r = 6 + (i % 23) * 1.7
    pos[i * 3] = Math.cos(a) * r
    pos[i * 3 + 1] = 3 + (i % 13) * 1.15
    pos[i * 3 + 2] = Math.sin(a) * r * 1.15
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  const pts = new Points(
    geo,
    new PointsMaterial({
      color: new Color('#ff7a32'),
      size: 0.16,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  )
  pts.name = 'embers'
  return pts
}

export async function loadSunset(renderer: WebGLRenderer): Promise<{ background: Texture; environment: Texture }> {
  const tex = await new RGBELoader().loadAsync('/hdri/kiara_8_sunset_1k.hdr')
  tex.mapping = EquirectangularReflectionMapping
  const pmrem = new PMREMGenerator(renderer)
  const environment = pmrem.fromEquirectangular(tex).texture
  pmrem.dispose()
  return { background: tex, environment }
}

export function sunsetFog(): Fog {
  return new Fog(0x3a2218, 520, 2800)
}
