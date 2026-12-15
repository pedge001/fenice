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
  float h = dir.y;
  vec3 zenith = vec3(0.008, 0.02, 0.11);
  vec3 high = vec3(0.04, 0.045, 0.16);
  vec3 mid = vec3(0.62, 0.22, 0.06);
  vec3 horizon = vec3(0.95, 0.38, 0.06);
  vec3 sky = mix(horizon, mid, smoothstep(-0.02, 0.09, h));
  sky = mix(sky, high, smoothstep(0.07, 0.26, h));
  sky = mix(sky, zenith, smoothstep(0.2, 0.55, h));
  float sunDot = max(dot(dir, normalize(uSun)), 0.0);
  vec3 sunCol = vec3(1.0, 0.78, 0.38);
  sky += vec3(1.0, 0.95, 0.75) * smoothstep(0.9992, 0.9998, sunDot);
  sky += sunCol * pow(sunDot, 220.0) * 0.7;
  sky += vec3(0.9, 0.32, 0.06) * pow(sunDot, 36.0) * 0.16;
  if (dir.y > 0.22) {
    vec3 cell = floor(dir * 240.0);
    float hs = hash(cell);
    float sd = length(fract(dir * 240.0) - 0.5);
    float star = smoothstep(0.03, 0.0, sd) * step(0.994, hs) * smoothstep(0.22, 0.5, dir.y);
    sky += vec3(0.86, 0.9, 1.0) * star * clamp(uOctaves / 5.0, 0.45, 1.0);
  }
  if (dir.y > 0.02 && dir.y < 0.28) {
    vec2 cuv = dir.xz / max(dir.y, 0.12);
    float n = noise(vec3(cuv * 0.35, uTime * 0.008));
    float d = smoothstep(0.62, 0.82, n) * smoothstep(0.28, 0.08, dir.y);
    sky = mix(sky, vec3(0.72, 0.34, 0.16), d * 0.35);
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
      color: new Color('#ffd7a4'),
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.95,
      fog: false,
    }),
  )
  glow.position.copy(SUN_DIR).multiplyScalar(640)
  glow.scale.set(22, 22, 1)
  glow.material.opacity = 0.7
  glow.renderOrder = -1
  mesh.add(glow)
  return mesh
}
