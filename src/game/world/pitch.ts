import { Mesh, MeshStandardMaterial, PlaneGeometry } from 'three'
import { getWorldScale } from '../scale'

/** Pitch markings read this. The world group scales the mesh; this keeps the chalk on the field. */
export const pitchScaleUniform = { value: getWorldScale() }

export function createPitch(): Mesh {
  pitchScaleUniform.value = getWorldScale()
  const geo = new PlaneGeometry(220, 220, 1, 1)
  geo.rotateX(-Math.PI / 2)
  const mat = new MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0.0,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldScale = pitchScaleUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFeniceWorld;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFeniceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWorldScale;
        varying vec3 vFeniceWorld;
        float feniceHash(vec2 p){return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);}
        float feniceNoise(vec2 p){
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = feniceHash(i);
          float b = feniceHash(i + vec2(1.0, 0.0));
          float c = feniceHash(i + vec2(0.0, 1.0));
          float d = feniceHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        vec3 feniceGrass(vec2 p){
          float s = max(uWorldScale, 0.001);
          float n = feniceNoise(p * 0.15) * 0.7 + feniceNoise(p * 0.47) * 0.3;
          float stripe = smoothstep(0.36, 0.64, fract(p.x * 0.048));
          vec3 col = mix(vec3(0.03, 0.1, 0.035), vec3(0.05, 0.16, 0.05), stripe);
          col *= 0.88 + n * 0.26;
          float e = (p.x * p.x) / (28.0 * 28.0 * s * s) + (p.y * p.y) / (48.0 * 48.0 * s * s);
          float inField = smoothstep(1.05, 0.96, e);
          vec3 dirt = vec3(0.46, 0.34, 0.22);
          vec3 outer = vec3(0.22, 0.20, 0.22);
          col = mix(mix(outer, dirt, smoothstep(1.45, 1.02, e)), col, inField);
          float chalk = smoothstep(0.018, 0.0, abs(e - 0.90));
          chalk = max(chalk, smoothstep(0.12 * s, 0.0, abs(p.x)) * step(abs(p.y), 46.0 * s));
          chalk = max(chalk, smoothstep(0.11 * s, 0.0, abs(p.y)) * step(abs(p.x), 16.0 * s));
          chalk = max(chalk, smoothstep(0.15 * s, 0.0, abs(length(p) - 8.0 * s)));
          float arcN = abs(length(p - vec2(0.0, -33.0 * s)) - 11.0 * s);
          float arcS = abs(length(p - vec2(0.0, 33.0 * s)) - 11.0 * s);
          chalk = max(chalk, smoothstep(0.13 * s, 0.0, arcN) * step(-33.0 * s, p.y) * step(p.y, -20.0 * s));
          chalk = max(chalk, smoothstep(0.13 * s, 0.0, arcS) * step(p.y, 33.0 * s) * step(20.0 * s, p.y));
          col = mix(col, vec3(0.95, 0.92, 0.84), clamp(chalk, 0.0, 1.0) * inField);
          return col;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb *= feniceGrass(vFeniceWorld.xz);',
      )
  }
  mat.customProgramCacheKey = () => 'fenice-pitch'
  const mesh = new Mesh(geo, mat)
  mesh.position.y = 0.05
  mesh.receiveShadow = true
  mesh.name = 'pitch'
  return mesh
}
