import { BackSide, Mesh, RepeatWrapping, TextureLoader, ShaderMaterial, SphereGeometry } from 'three'
import type { Quality } from '../quality'
import { SUN_DIR, simTime } from './uniforms'

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDir = world.xyz;
  world.xyz += cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSun;
uniform float uTime;
uniform float uOctaves;
#ifdef PANORAMA
uniform sampler2D uClouds;
#endif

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
  float h = max(dir.y, 0.0);
  float d = length(dir - uSun);
  float glow = exp(-d * 2.9);
  #ifdef PANORAMA
  // Map the photographed sun to the key light. Compress only the lowest
  // latitudes so the textured horizon stays below the ridgelines.
  vec2 bearing = normalize(uSun.xz);
  float azimuth = atan(dir.x*bearing.y-dir.z*bearing.x, dot(dir.xz,bearing));
  float altitude = asin(clamp(h,0.,1.));
  float latitude = altitude * mix(.071 / asin(uSun.y), 1., smoothstep(.17,1.15,altitude));
  vec2 st = vec2(.600 - azimuth*.15915494, latitude*.63661977);
  vec3 plate = texture2D(uClouds, st).rgb;
  // Recover highlight contrast from the LDR plate in linear light.
  vec3 sky = pow(plate, vec3(3.65)) * vec3(.52,.61,.98);
  float dusk = exp(-h*3.4);
  float scatter = dusk*(.44 + 2.35*glow);
  sky *= mix(vec3(1.),vec3(1.5,.66,.31),min(1.,scatter));
  sky += vec3(1.,.27,.039) * scatter * (.16 + pow(plate.r,5.)*1.65);
  sky += vec3(.62,.18,.048)*exp(-h*14.);
  sky = mix(vec3(.095,.044,.032),sky,smoothstep(-.21,.008,dir.y));
  #else
  vec3 amber = vec3(1.0, .20, .014);
  vec3 sky = mix(vec3(.98,.26,.095), vec3(.117,.083,.193), smoothstep(.01,.33,h));
  sky = mix(sky,vec3(.026,.04,.125),smoothstep(.22,.64,h));
  sky += amber * glow * 1.55;
  // Intersect the view ray with a high cloud deck. Thin edges transmit sunset light.
  vec2 uv = dir.xz / (.085 + h);
  vec3 p = vec3(uv * vec2(3.6,5.2) + vec2(uTime * .008,0.), .83);
  float n = 0.;
  float amp = .51;
  for (int i = 0; i < 7; i++) {
    if (float(i) >= uOctaves + 2.) break;
    n += amp * noise(p);
    p = vec3(mat2(1.64,1.24,-1.24,1.64)*p.xy, p.z*2.07)+13.41;
    amp *= .51;
  }
  // A second thin layer above the broken clouds catches the low light.
  float veil = noise(vec3(uv*vec2(2.8,15.)+uTime*.004,2.8));
  sky += vec3(.35,.11,.069)*smoothstep(.45,.85,veil)*(.12+glow);
  float density = n + .065*smoothstep(.1,.4,h) - .17*glow;
  float edge = 1.-smoothstep(.49,.63,density);
  vec3 shade = mix(vec3(.16,.068,.092),vec3(.022,.022,.062),smoothstep(.08,.43,h));
  vec3 cloud = shade*(1.28-.65*n) + vec3(1.,.25,.077)*(edge*edge*(.13+glow*1.65)+.31*glow);
  // Warm light through the shallow leading edge, cool fill under dense banks.
  cloud += vec3(1.,.52,.16) * glow * (1.-smoothstep(.0,.055,abs(density-.526)));
  cloud += vec3(.014,.019,.048)*smoothstep(.5,.73,density);
  sky += vec3(.4,.19,.08) * (1.-smoothstep(.0,.15,h)) * (.35+glow);
  sky = mix(sky,cloud,smoothstep(.46,.545,density)*smoothstep(.03,.14,h));
  #endif
  sky += vec3(1.,.27,.012)*3.2*exp(-d*12.);
  sky += vec3(1.,.42,.037)*6.*exp(-d*47.);
  sky += vec3(14.,12.,8.)*(1.-smoothstep(.011,.015,d));
  gl_FragColor = vec4(sky, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export async function createSky(quality: Quality): Promise<Mesh> {
  const clouds = quality.tier === 'low' ? null : await new TextureLoader()
    .loadAsync('/assets/sunset.webp').catch(() => null)
  if (clouds) clouds.wrapS = RepeatWrapping
  const geo = new SphereGeometry(900, 40, 24)
  const mat = new ShaderMaterial({
    defines: clouds ? { PANORAMA: 1 } : {},
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uClouds: { value: clouds },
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

  return mesh
}
