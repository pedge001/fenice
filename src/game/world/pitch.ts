import {tracks,washShader} from './downwash'
import { Vector3 } from 'three'
export const riderGround={value:new Vector3(0,100,0)}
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
    shader.uniforms.tracks = tracks
    shader.uniforms.riderGround = riderGround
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
        ${washShader}
        uniform vec3 riderGround;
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
        float lineMask(float width, float dist) {
          float aa = max(.001, fwidth(dist)*.65);
          return 1.-smoothstep(width*.6-aa,width+aa,dist);
        }
        vec3 feniceGrass(vec2 p){
          float s = max(uWorldScale, 0.001);
          vec2 q = p/s;
          float n = feniceNoise(q*.33)*.55 + feniceNoise(q*1.8)*.3 + feniceNoise(q*12.)*.15;
          float stripe = smoothstep(-.12,.12,cos(q.y*.78));
          vec3 col = mix(vec3(.073,.138,.068),vec3(.103,.169,.079),stripe);
          col *= .55 + n*.93;
          // Fine turf falls away with distance. Near the floor it gives the eye
          // a stationary reference for speed without extra camera movement.
          float closeUp = 1.-smoothstep(4.,26.,length(cameraPosition.xz-p)+abs(cameraPosition.y));
          if (closeUp>0.) {
            float tuft=feniceNoise(p*vec2(15.,5.));
            float blade=feniceNoise(p*vec2(42.,17.)+tuft);
            col*=1.+closeUp*(.54*(tuft-.5)+.44*(blade-.5));
          }
          float e = (p.x * p.x) / (28.0 * 28.0 * s * s) + (p.y * p.y) / (48.0 * 48.0 * s * s);
          float inField = 1.-smoothstep(.96,1.05,e);
          vec3 dirt = vec3(.32,.155,.074)*(.55+n);
          vec3 outer = vec3(.12,.062,.052)*(.6+n);
          col = mix(mix(outer, dirt, 1.-smoothstep(1.02,1.45,e)), col, inField);
          vec2 goal=vec2(min(abs(q.x),abs(abs(q.x)-11.5)),abs(q.y)-40.);
          float worn=1.-smoothstep(.6,3.8,length(goal*vec2(1.15,.74))+1.7*(n-.5));
          col=mix(col,dirt,.65*worn);
          float chalk = lineMask(0.018, abs(e - 0.90));
          chalk = max(chalk, lineMask(0.12 * s, abs(p.x)) * step(abs(p.y), 46.0 * s));
          chalk = max(chalk, lineMask(0.11 * s, abs(p.y)) * step(abs(p.x), 16.0 * s));
          chalk = max(chalk, lineMask(0.15 * s, abs(length(p) - 8.0 * s)));
          float arcN = abs(length(p - vec2(0.0, -33.0 * s)) - 11.0 * s);
          float arcS = abs(length(p - vec2(0.0, 33.0 * s)) - 11.0 * s);
          chalk = max(chalk, lineMask(0.13 * s, arcN) * step(-33.0 * s, p.y) * step(p.y, -20.0 * s));
          chalk = max(chalk, lineMask(0.13 * s, arcS) * step(p.y, 33.0 * s) * step(20.0 * s, p.y));
          chalk*=.76+.24*smoothstep(.18,.6,n);
          col = mix(col, vec3(.88,.63,.35)*(.5+n), clamp(chalk, 0.0, 1.0) * inField);
          float r = length(q);
          float angle = atan(q.y,q.x);
          float spokes = pow(abs(cos(angle*8.)), 8.);
          float inlay = 1.-smoothstep(.045,.13,abs(r-6.9));
          inlay += (lineMask(.09,abs(r-3.1-3.35*spokes))) * .8;
          inlay += 1.-smoothstep(.04,.13,abs(r-2.65));
          col = mix(col,vec3(.83,.39,.084),min(inlay,1.));
          if(closeUp>0.){
            vec3 wake=wash(p);
            col*=1.+closeUp*(.28*wake.z+.09*clamp(wake.x,-1.,1.));
          }
          vec2 shadow=(p-riderGround.xz)/vec2(.86,1.55);
          col*=1.-.5*exp(-dot(shadow,shadow)*.8)*(1.-smoothstep(1.,11.,riderGround.y));
          return col*(1.-.46*smoothstep(.72,1.85,e));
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
