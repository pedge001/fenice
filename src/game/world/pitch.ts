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
          float n = feniceNoise(p * 0.04);
          float stripe = smoothstep(0.42, 0.58, fract(p.y * 0.012 / s));
          vec3 col = mix(vec3(0.012, 0.04, 0.014), vec3(0.02, 0.065, 0.02), stripe);
          col *= 0.96 + n * 0.06;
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
