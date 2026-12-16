import { gallery } from './gallery'
import {
  AdditiveBlending,
  IcosahedronGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  ShaderMaterial,
  Texture,
  SphereGeometry,
  TorusGeometry,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three'
import { ARENA, STAND, ellipseOutward, ellipsePoint } from '../arena'
import type { Quality } from '../quality'
import { hash2 } from '../math'
import { GEO, placed, span, unite } from './geom'
import { makeAshlar, makeBanner, makeBeamFade, makeSoft, makePennant, makePlaster, type BannerKind } from './textures'
import { SUN_DIR, crowdCheer, simCamera, stadiumTime } from './uniforms'

const stoneMat = new MeshStandardMaterial({ color: '#a77a58', roughness: 0.84, metalness: 0.05 })
// Project masonry in arena coordinates so merged arches and boxes share a block scale.
const ashlar = makeAshlar()
stoneMat.color.set('#bc936e')
stoneMat.onBeforeCompile = (shader) => {
  shader.uniforms.ashlar = { value: ashlar }
  shader.vertexShader =
    'varying vec3 stoneP, stoneN;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
    #include <begin_vertex>
    stoneP=position/5.6;
    stoneN=normal;
  `,
    )
  shader.fragmentShader =
    'uniform sampler2D ashlar; varying vec3 stoneP, stoneN;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
    #include <color_fragment>
    vec3 w=pow(abs(stoneN),vec3(6.));
    w/=max(.0001,dot(w,vec3(1.)));
    diffuseColor.rgb*=texture2D(ashlar,stoneP.zy).rgb*w.x
                     +texture2D(ashlar,stoneP.xz).rgb*w.y
                     +texture2D(ashlar,stoneP.xy).rgb*w.z;
    float baseDamp=1.-smoothstep(.0,.85,stoneP.y);
    diffuseColor.rgb*=mix(vec3(1.),vec3(.51,.58,.63),baseDamp);
    diffuseColor.rgb+=vec3(.065,.037,.011)*max(stoneN.y,0.);
  `,
    )
}
const plasterMat = new MeshStandardMaterial({
  color: '#291722',
  map: makePlaster(),
  roughness: 0.78,
  metalness: 0.05,
})
const goldMat = new MeshStandardMaterial({
  color: '#e8c27a',
  metalness: 0.88,
  roughness: 0.32,
  envMapIntensity: 1.15,
})
const emberMat = new MeshStandardMaterial({
  color: '#2a0e08',
  emissive: '#ff6424',
  emissiveIntensity: 2.3,
  roughness: 0.42,
})

const CLOTH_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
uniform float uPhase;
uniform float uWidth;
uniform float uHeight;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vUv = uv;
  float hang = pow(1.0 - uv.y, 1.2);
  float p1 = uv.x * 7.2 + uTime * 1.45 + uPhase;
  float p2 = uv.x * 15.0 - uTime * 2.15 + uPhase * 1.6;
  float wave = sin(p1) * 0.24 + sin(p2) * 0.065;
  float disp = wave * hang;
  float dWave = cos(p1) * 7.2 * 0.24 + cos(p2) * 15.0 * 0.065;
  float dHang = -1.2 * pow(max(1.0 - uv.y, 0.0001), 0.2);
  float ddx = dWave * hang / max(uWidth, 0.2);
  float ddy = wave * dHang / max(uHeight, 0.2);
  vec3 nLocal = normalize(cross(vec3(1.0, 0.0, ddx), vec3(0.0, 1.0, ddy)));
  vec4 world = modelMatrix * vec4(position + vec3(0.0, 0.0, disp), 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * nLocal);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const CLOTH_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uSun;
uniform vec3 uCam;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vec3 col = texture2D(uMap, vUv).rgb;
  vec3 N = normalize(vNormalW);
  if (!gl_FrontFacing) N = -N;
  float ndl = max(dot(N, normalize(uSun)), 0.0);
  float rim = pow(1.0 - max(dot(N, normalize(uCam - vWorld)), 0.0), 2.4);
  float back = max(-dot(N, uSun), 0.0);
  col *= vec3(.54 + .77 * ndl) + vec3(.68,.32,.14) * back;
  col += rim * vec3(0.45, 0.52, 0.9) * 0.32;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

function clothMaterial(map: Texture, phase: number, width: number, height: number): ShaderMaterial {
  return new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uTime: stadiumTime,
      uPhase: { value: phase },
      uWidth: { value: width },
      uHeight: { value: height },
      uMap: { value: map },
      uSun: { value: SUN_DIR.clone() },
      uCam: simCamera,
    },
    vertexShader: CLOTH_VERT,
    fragmentShader: CLOTH_FRAG,
  })
}

function endGap(x: number, z: number): boolean {
  return Math.abs(x) < 17.5 && Math.abs(z) > 49
}

function quad(
  dst: number[],
  a: number[],
  b: number[],
  c: number[],
  d: number[],
  tx: number,
  ty: number,
  tz: number,
): void {
  const abx = b[0] - a[0]
  const aby = b[1] - a[1]
  const abz = b[2] - a[2]
  const acx = c[0] - a[0]
  const acy = c[1] - a[1]
  const acz = c[2] - a[2]
  const nx = aby * acz - abz * acy
  const ny = abz * acx - abx * acz
  const nz = abx * acy - aby * acx
  const flip = nx * tx + ny * ty + nz * tz < 0
  if (!flip) dst.push(...a, ...b, ...c, ...a, ...c, ...d)
  else dst.push(...a, ...c, ...b, ...a, ...d, ...c)
}

function meshFrom(positions: number[], material: MeshStandardMaterial, shadow: boolean): Mesh | null {
  if (positions.length < 9) return null
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.computeVertexNormals()
  const mesh = new Mesh(geo, material)
  mesh.castShadow = shadow
  mesh.receiveShadow = true
  return mesh
}

interface Seat {
  x: number
  y: number
  z: number
  ox: number
  oz: number
  kind: BannerKind
}

function sectionKind(angle: number, salt: number): BannerKind {
  const u = (angle + Math.PI) / (Math.PI * 2)
  const flip = hash2(Math.floor(salt * 3), Math.floor(angle * 9)) < 0.16
  let kind: BannerKind = u < 0.34 ? 'indigo' : u < 0.67 ? 'ember' : 'gold'
  if (flip) kind = kind === 'indigo' ? 'gold' : kind === 'gold' ? 'ember' : 'indigo'
  return kind
}

/** Octagonal masonry belfry with a ribbed copper cupola. */
function addTower(
  stone: BufferGeometry[],
  gold: BufferGeometry[],
  ember: BufferGeometry[],
  copper: BufferGeometry[],
  x: number,
  z: number,
  height: number,
) {
  const base = height - 9
  const drum = (parts: BufferGeometry[], y: number, r: number, h: number) => {
    parts.push(new CylinderGeometry(r, r, h, 8).translate(x, y, z))
  }
  drum(stone, base / 2, 2.65, base)
  for (const y of [0.9, base * 0.5, base - 1, base, base + 4.1]) {
    drum(stone, y, 3.07, 0.44)
    drum(gold, y + 0.24, 3.13, 0.09)
  }
  const arc = new TorusGeometry(1, 0.124, 5, 12, Math.PI)
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    const cx = x + Math.sin(a) * 2.59,
      cz = z + Math.cos(a) * 2.59
    stone.push(placed(GEO.cyl, cx, (base + 4) / 2, cz, 0, 0.52, base + 4, 0.52))
    const b = a + Math.PI / 8
    const at = (r: number) => [x + r * Math.sin(b), z + r * Math.cos(b)]
    const [ax, az] = at(2.39)
    stone.push(placed(arc, ax, base + 3, az, b, 1, 1, 2))
    const [wx, wz] = at(2.47)
    for (const y of [base * 0.34, base * 0.69]) {
      copper.push(placed(GEO.box, wx, y, wz, b, 0.84, 2, 0.12))
      ember.push(placed(GEO.box, wx + Math.sin(b) * 0.075, y, wz + Math.cos(b) * 0.075, b, 0.26, 1.59, 0.06))
    }
    gold.push(span(GEO.cyl, cx, base + 4.5, cz, x + Math.sin(a) * 1.85, base + 6.5, z + Math.cos(a) * 1.85, 0.128))
  }
  arc.dispose()
  drum(ember, base + 2, 0.48, 2.65)
  copper.push(new SphereGeometry(2.81, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, base + 4.35, z))
  drum(gold, height - 2, 0.84, 0.38)
  copper.push(placed(GEO.cone, x, height - 0.6, z, 0, 1.64, 2.6, 1.64))
  gold.push(placed(GEO.cyl, x, height + 0.94, z, 0, 0.115, 2, 0.115))
  ember.push(placed(GEO.cone, x, height + 1.98, z, 0, 0.33, 0.68, 0.33))
}

function addArch(stone: BufferGeometry[], gold: BufferGeometry[], ember: BufferGeometry[], z: number): void {
  const R = 13.2
  const base = 10.5
  stone.push(placed(new TorusGeometry(R, 1.15, 10, 28, Math.PI), 0, base, z))
  gold.push(placed(new TorusGeometry(R - 0.2, 0.1, 8, 24, Math.PI), 0, base, z))
  for (const radius of [R - 1.08, R + 1.1]) {
    gold.push(placed(new TorusGeometry(radius, 0.16, 8, 64, Math.PI), 0, base, z))
  }
  for (let i = 0; i <= 40; i++) {
    const a = (i * Math.PI) / 40
    const block = GEO.box.clone().scale(2.54, 0.92, 2.4).rotateZ(a)
    stone.push(block.translate(Math.cos(a) * R, base + Math.sin(a) * R, z))
  }
  // Raised sunburst centered on the keystone, visible from both approaches.
  for (const face of [-1, 1]) {
    const y = base + R
    const front = z + face * 1.34
    gold.push(placed(new TorusGeometry(1.38, 0.15, 8, 32), 0, y, front))
    gold.push(new SphereGeometry(0.92, 16, 12).scale(1, 1, 0.41).translate(0, y, front))
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8
      const ray = GEO.cone
        .clone()
        .scale(0.33, i % 2 === 0 ? 1.05 : 0.64, 0.32)
        .rotateZ(a)
      gold.push(ray.translate(-Math.sin(a) * 1.85, y + Math.cos(a) * 1.85, front))
    }
  }
  for (const side of [-1, 1]) {
    for (const y of [0.5, 1.2, 8.8, 9.5, 10.4]) {
      stone.push(placed(GEO.box, side * R, y, z, 0, 3, 0.56, 3.3))
      gold.push(placed(GEO.box, side * R, y + 0.3, z, 0, 3.1, 0.11, 3.4))
    }
    stone.push(placed(GEO.box, side * R, base / 2, z, 0, 2.15, base, 2.5))
    gold.push(placed(GEO.box, side * R, base + 0.15, z, 0, 2.45, 0.2, 2.8))
    ember.push(placed(GEO.cone, side * (R - 0.2), base + 0.85, z, 0, 0.26, 0.85, 0.26))
  }
  ember.push(placed(GEO.cone, 0, base + R + 0.35, z, 0, 0.38, 1.2, 0.38))
}

function hangBanner(
  parent: Group,
  x: number,
  y: number,
  z: number,
  ox: number,
  oz: number,
  kind: BannerKind,
  phase: number,
  w: number,
  h: number,
): void {
  const geo = new PlaneGeometry(w, h, 8, 6)
  const map = banners[kind]
  if (!map) return
  const mesh = new Mesh(geo, clothMaterial(map, phase, w, h))
  mesh.position.set(x, y, z)
  const dummy = new Object3D()
  dummy.position.copy(mesh.position)
  dummy.lookAt(x + ox, y, z + oz)
  mesh.quaternion.copy(dummy.quaternion)
  parent.add(mesh)
}

const banners = {
  indigo: null as Texture | null,
  ember: null as Texture | null,
  gold: null as Texture | null,
}

export function createStadium(quality: Quality): Group {
  banners.indigo = makeBanner('indigo')
  banners.ember = makeBanner('ember')
  banners.gold = makeBanner('gold')

  const root = new Group()
  root.name = 'stadium'
  const bowl: number[] = []
  const wall: number[] = []
  const rail: number[] = []
  const stone: BufferGeometry[] = []
  const gold: BufferGeometry[] = []
  const ember: BufferGeometry[] = []
  const seats: Seat[] = []
  const seg = quality.segments
  const tread = STAND.tread
  const rise = STAND.rise

  for (let tier = 0; tier < quality.tiers; tier++) {
    const rx0 = ARENA.wallRx + STAND.inset + tier * tread
    const rz0 = ARENA.wallRz + 1.6 + tier * tread
    const rx1 = rx0 + tread
    const rz1 = rz0 + tread
    const y0 = ARENA.wallH + tier * rise
    const y1 = y0 + rise
    for (let s = 0; s < seg; s++) {
      const a0 = (s / seg) * Math.PI * 2
      const a1 = ((s + 1) / seg) * Math.PI * 2
      const p0 = ellipsePoint(rx0, rz0, a0)
      const p1 = ellipsePoint(rx0, rz0, a1)
      const o0 = ellipsePoint(rx1, rz1, a0)
      const o1 = ellipsePoint(rx1, rz1, a1)
      const mx = (p0.x + p1.x) * 0.5
      const mz = (p0.z + p1.z) * 0.5
      if (endGap(mx, mz)) continue
      const inward = ellipseOutward(rx0, rz0, (a0 + a1) / 2)
      quad(bowl, [p0.x, y0, p0.z], [p1.x, y0, p1.z], [p1.x, y1, p1.z], [p0.x, y1, p0.z], -inward.x, 0, -inward.z)
      quad(bowl, [p0.x, y1, p0.z], [p1.x, y1, p1.z], [o1.x, y1, o1.z], [o0.x, y1, o0.z], 0, 1, 0)
      // Leave the middle walkway free for the vaulted arcade and its lights.
      if (quality.tiers >= 6 && tier === Math.floor(quality.tiers / 2) - 1) continue
      const arc = ((Math.PI * 2) / seg) * ((rx0 + rz0) * 0.5)
      const n = Math.max(1, Math.round((arc * 1.35) / quality.seatSpacing))
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n
        const a = a0 + (a1 - a0) * (t + ((hash2(k + s * 31, tier) - 0.5) * 0.45) / n)
        const seatR = ellipsePoint((rx0 + rx1) * 0.5, (rz0 + rz1) * 0.5, a)
        const out = ellipseOutward(rx0, rz0, a)
        seats.push({
          x: seatR.x - out.x * 0.15,
          y: y1 + 0.16,
          z: seatR.z - out.z * 0.15,
          ox: out.x,
          oz: out.z,
          kind: sectionKind(a, k + tier * 13),
        })
      }
    }
  }

  const wallSeg = Math.max(36, Math.floor(seg * 0.9))
  for (let s = 0; s < wallSeg; s++) {
    const a0 = (s / wallSeg) * Math.PI * 2
    const a1 = ((s + 1) / wallSeg) * Math.PI * 2
    const p0 = ellipsePoint(ARENA.wallRx, ARENA.wallRz, a0)
    const p1 = ellipsePoint(ARENA.wallRx, ARENA.wallRz, a1)
    const mx = (p0.x + p1.x) * 0.5
    const mz = (p0.z + p1.z) * 0.5
    if (endGap(mx, mz)) continue
    const inward = ellipseOutward(ARENA.wallRx, ARENA.wallRz, (a0 + a1) / 2)
    quad(
      wall,
      [p0.x, 0, p0.z],
      [p1.x, 0, p1.z],
      [p1.x, ARENA.wallH, p1.z],
      [p0.x, ARENA.wallH, p0.z],
      -inward.x,
      0,
      -inward.z,
    )
    const lip0 = ellipsePoint(ARENA.wallRx + 0.55, ARENA.wallRz + 0.55, a0)
    const lip1 = ellipsePoint(ARENA.wallRx + 0.55, ARENA.wallRz + 0.55, a1)
    quad(
      rail,
      [p0.x, ARENA.wallH, p0.z],
      [p1.x, ARENA.wallH, p1.z],
      [lip1.x, ARENA.wallH + 0.16, lip1.z],
      [lip0.x, ARENA.wallH + 0.16, lip0.z],
      0,
      1,
      0,
    )
    if (s % 2 === 0) {
      stone.push(placed(GEO.box, mx - inward.x * 0.35, 3.4, mz - inward.z * 0.35, a0, 0.4, 6.8, 0.52))
    }
  }

  const terraces = stoneMat.clone()
  terraces.onBeforeCompile = stoneMat.onBeforeCompile
  terraces.color.set('#68483e')
  const bowlMesh = meshFrom(bowl, terraces, true)
  const wallMesh = meshFrom(wall, plasterMat, true)
  const railMesh = meshFrom(rail, goldMat, false)
  if (bowlMesh) root.add(bowlMesh)
  if (wallMesh) root.add(wallMesh)
  if (railMesh) root.add(railMesh)

  gallery(stone, gold, ember, quality.tiers)
  const copper: BufferGeometry[] = []
  const towerSpots: { x: number; z: number }[] = []
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4, -Math.PI / 4, (-3 * Math.PI) / 4]) {
    const p = ellipsePoint(74, 100, a)
    towerSpots.push(p)
    addTower(stone, gold, ember, copper, p.x, p.z, 31)
  }
  for (const z of [-ARENA.archZ, ARENA.archZ]) {
    for (const sign of [-1, 1]) {
      addTower(stone, gold, ember, copper, 17.25 * sign, z, 22.6)
      // Step down from each gate tower to the colonnade.
      for (let i = 0; i < 4; i++) {
        const h = 14.4 - i * 0.85
        stone.push(placed(GEO.box, sign * (20.5 + i * 1.2), h / 2, z, 0, 1.25, h, 3.8))
        gold.push(placed(GEO.box, sign * (20.5 + i * 1.2), h, z, 0, 1.25, 0.14, 4))
      }
    }
  }
  addArch(stone, gold, ember, -ARENA.archZ)
  addArch(stone, gold, ember, ARENA.archZ)

  const addMerged = (parts: BufferGeometry[], mat: MeshStandardMaterial, shadow: boolean) => {
    const geo = unite(parts)
    if (!geo) return
    const mesh = new Mesh(geo, mat)
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    root.add(mesh)
  }
  addMerged(copper, new MeshStandardMaterial({ color: '#355054', metalness: 0.56, roughness: 0.49 }), true)
  addMerged(stone, stoneMat, true)
  addMerged(gold, goldMat, true)
  // Share a single batch of soft halos across the braziers.
  const lights = ember.map((g) => {
    g.computeBoundingSphere()
    return g.boundingSphere!.center
  })
  root.add(
    new Points(
      new BufferGeometry().setFromPoints(lights),
      new PointsMaterial({
        size: 4.8,
        map: makeSoft(),
        color: '#ff882a',
        transparent: true,
        depthWrite: false,
        opacity: 0.73,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    ),
  )
  addMerged(ember, emberMat, false)

  if (quality.crowd && seats.length > 0) addCrowd(root, seats)

  const bannerAngles = [-2.2, -1.15, -0.55, 0.55, 1.15, 2.2, 2.7, -2.7, 0.15, -0.15]
  bannerAngles.forEach((a, i) => {
    const p = ellipsePoint(ARENA.wallRx - 0.4, ARENA.wallRz - 0.6, a)
    if (endGap(p.x, p.z)) return
    const out = ellipseOutward(ARENA.wallRx, ARENA.wallRz, a)
    const kind = p.z > 0 ? 'ember' : 'indigo'
    hangBanner(root, p.x - out.x * 0.8, 6.6, p.z - out.z * 0.8, out.x, out.z, kind, i * 1.3, 3.1, 5.9)
  })

  const pennant = makePennant()
  towerSpots.forEach((p, i) => {
    const geo = new PlaneGeometry(0.7, 1.5, 4, 4)
    const mesh = new Mesh(geo, clothMaterial(pennant, i, 0.7, 1.5))
    mesh.position.set(p.x, 32.1, p.z)
    mesh.lookAt(0, 32.1, 0)
    root.add(mesh)
  })

  for (const side of [-1, 1]) {
    for (const sign of [-1, 1]) {
      hangBanner(
        root,
        sign * 17.25,
        10.4,
        side * (ARENA.archZ - 3.2),
        0,
        side,
        sign === side ? 'ember' : 'indigo',
        sign,
        2.85,
        8.3,
      )
    }
  }
  if (quality.beams) addBeams(root, towerSpots)
  return root
}

/** Volumetric spectators share three meshes across the bowl. */
function addCrowd(root: Group, seats: Seat[]) {
  const material = new MeshStandardMaterial({ roughness: 0.94 })
  // The same instance index drives robe, face and hood without updating seat matrices.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uStadiumTime = stadiumTime
    shader.uniforms.uCheer = crowdCheer
    shader.vertexShader = 'uniform float uStadiumTime, uCheer;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `float seed = fract(float(gl_InstanceID) * .618034);
       float phase = seed * 6.283185 + uStadiumTime * (2.0 + seed);
       float jump = max(0.0, sin(phase + 6.0 * uStadiumTime));
       float lift = .035 * sin(phase) + uCheer * (.08 + .26 * jump);
       transformed.y += lift / length(instanceMatrix[1].xyz);
       #include <project_vertex>`,
    )
  }
  const coat = new CylinderGeometry(0.146, 0.255, 0.88, 6, 2, true)
  const vertices = coat.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    if (Math.abs(vertices.getY(i)) < 0.1) vertices.setXYZ(i, vertices.getX(i) * 1.62, 0.29, vertices.getZ(i) * 1.18)
  }
  coat.computeVertexNormals()
  const robe = new InstancedMesh(coat, material, seats.length)
  const faces = new InstancedMesh(new IcosahedronGeometry(1, 0), material, seats.length)
  const hood = new InstancedMesh(new IcosahedronGeometry(1, 0), material, seats.length)
  const dummy = new Object3D()
  const dye = new Color()
  const coats = { indigo: '#3e3b87', ember: '#922f22', gold: '#a07540' }
  const skins = ['#e5a276', '#a15c40', '#f1be94', '#814633', '#c58b63']
  seats.forEach((seat, i) => {
    const { x, y, z, ox, oz } = seat
    const size = 0.62 + 0.47 * hash2(i, 52)
    const h = y + size * (0.64 + 0.52 * hash2(i, 12))
    const shift = (hash2(i, 30) - 0.5) * 0.65
    const cx = x + ox * shift,
      cz = z + oz * shift
    dummy.position.set(cx, y + (h - y) * 0.5 - 0.12, cz)
    dummy.rotation.set(0, Math.atan2(ox, oz), 0.18 * (hash2(i, 31) - 0.5))
    dummy.scale.set(size, (h - y + 0.21) / 0.88, size)
    dummy.updateMatrix()
    robe.setMatrixAt(i, dummy.matrix)
    dye.set(hash2(i, 19) < 0.48 ? coats[seat.kind] : '#332739').multiplyScalar(0.13 + hash2(i, 16) * 0.68)
    robe.setColorAt(i, dye)
    dummy.position.set(cx - ox * 0.062, h + 0.096, cz - oz * 0.062)
    dummy.scale.set(0.17, 0.209, 0.184).multiplyScalar(size)
    dummy.updateMatrix()
    faces.setMatrixAt(i, dummy.matrix)
    faces.setColorAt(i, dye.set(skins[i % skins.length]).multiplyScalar(.32 + hash2(i, 77) * .64))
    dummy.position.set(cx, h + 0.17, cz)
    dummy.scale.set(0.191, 0.172, 0.188).multiplyScalar(size)
    dummy.updateMatrix()
    hood.setMatrixAt(i, dummy.matrix)
    hood.setColorAt(i, dye.set(hash2(i, 68) < 0.75 ? '#281a21' : coats[seat.kind]))
  })
  for (const mesh of [robe, faces, hood]) {
    mesh.receiveShadow = true
    root.add(mesh)
  }
}

function addBeams(root: Group, towers: { x: number; z: number }[]): void {
  const mat = new MeshBasicMaterial({
    map: makeBeamFade(),
    color: '#ffe2b0',
    transparent: true,
    opacity: 0.034,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  })
  const north = towers.filter((t) => t.z < 0)
  for (const t of north) {
    const from = new Vector3(t.x * 0.92, 22, t.z * 0.92)
    const to = new Vector3(t.x * 0.15, 3, -8)
    const aim = to.clone().sub(from)
    const len = aim.length()
    aim.multiplyScalar(1 / len)
    const mesh = new Mesh(new CylinderGeometry(0.4, 7.2, 1, 7, 1, true), mat)
    mesh.scale.set(1, len, 1)
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), aim.clone().negate())
    mesh.position.copy(from).addScaledVector(aim, len * 0.5)
    mesh.renderOrder = 2
    mesh.frustumCulled = false
    root.add(mesh)
  }
}
