import { BackSide, Mesh, ShaderMaterial, SphereGeometry, AdditiveBlending, Sprite, SpriteMaterial, Color } from 'three'
import type { Quality } from '../quality'
import { makeSoft } from './textures'
import { SUN_DIR, simTime } from './uniforms'

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDir = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSun;
uniform float uTime;
uniform float uOctaves;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
  return n;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y, -0.05, 1.0);
  vec3 zenith = vec3(0.04, 0.14, 0.46);
  vec3 mid = vec3(0.24, 0.46, 0.84);
  vec3 horizon = vec3(0.93, 0.58, 0.32);
  vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.22, h));
  sky = mix(sky, zenith, smoothstep(0.16, 0.78, h));
  float sunDot = max(dot(dir, normalize(uSun)), 0.0);
  vec3 sunCol = vec3(1.0, 0.92, 0.72);
  sky += sunCol * pow(sunDot, 1400.0) * 2.2;
  sky += vec3(1.0, 0.55, 0.22) * pow(sunDot, 8.0) * 0.32;
  sky += vec3(0.95, 0.42, 0.18) * pow(clamp(1.0 - abs(h), 0.0, 1.0), 5.0) * 0.22;

  float clouds = 0.0;
  if (dir.y > 0.015) {
    vec2 cuv = dir.xz / max(dir.y, 0.08);
    vec3 p = vec3(cuv * 0.72, uTime * 0.012);
    float a = 0.55;
    float n = 0.0;
    float nLit = 0.0;
    vec3 sunStep = normalize(uSun) * 0.45;
    for (int i = 0; i < 5; i++) {
      if (float(i) >= uOctaves) break;
      n += a * noise(p);
      nLit += a * noise(p + sunStep);
      p = p * 2.05 + vec3(1.7, 4.2, 0.8);
      a *= 0.5;
    }
    float d = smoothstep(0.5, 0.78, n);
    float silver = smoothstep(0.4, 0.72, nLit);
    vec3 underside = vec3(0.22, 0.24, 0.38);
    vec3 lit = vec3(1.0, 0.78, 0.52);
    vec3 cloud = mix(underside, lit, silver);
    cloud = mix(cloud, vec3(1.0, 0.96, 0.9), pow(sunDot, 3.0) * d * 0.85);
    float mask = d * smoothstep(0.02, 0.18, dir.y);
    sky = mix(sky, cloud, mask);
    float shafts = pow(sunDot, 5.0) * (1.0 - d) * smoothstep(0.04, 0.35, dir.y);
    sky += sunCol * shafts * 0.28;
  }
  gl_FragColor = vec4(sky, 1.0);
}
`

export function createSky(quality: Quality): Mesh {
  const geo = new SphereGeometry(900, 40, 24)
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uTime: simTime,
      uOctaves: { value: quality.cloudOctaves },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
  })
  const mesh = new Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -2
  mesh.name = 'sky'

  const glow = new Sprite(
    new SpriteMaterial({
      map: makeSoft(),
      color: new Color('#fff1cf'),
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.95,
      fog: false,
    }),
  )
  glow.position.copy(SUN_DIR).multiplyScalar(640)
  glow.scale.set(28, 28, 1)
  glow.material.opacity = 0.85
  const glare = new Sprite(
    new SpriteMaterial({
      map: makeSoft(),
      color: new Color('#ffd2a0'),
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.28,
      fog: false,
    }),
  )
  glare.position.copy(SUN_DIR).multiplyScalar(620)
  glare.scale.set(120, 120, 1)
  glare.renderOrder = -1
  mesh.add(glare)
  glow.renderOrder = -1
  mesh.add(glow)
  return mesh
}
