import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three'
import { hash2 } from '../math'
import { simTime } from './uniforms'

/** Deterministic updrafts in stadium space. Distant sparks fade before the ridgeline. */
export function createSparks(count: number): Points {
  const geo = new BufferGeometry()
  const xyz = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    xyz.set([(hash2(i, 0) - 0.5) * 92, hash2(i, 1) * 42, (hash2(i, 2) - 0.5) * 132], i * 3)
  }
  geo.setAttribute('position', new BufferAttribute(xyz, 3))
  const mat = new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    uniforms: { time: simTime },
    vertexShader: `
      uniform float time;
      varying float light;
      varying vec2 axis;
      void main(){
        vec3 p = position;
        float phase = p.x*4. + p.z;
        p.y = mod(p.y+time*(.62+.28*sin(phase)),42.);
        p.x += 1.7*sin(.46*time+phase);
        vec4 mv = modelViewMatrix*vec4(p,1.);
        float dist = length(mv.xyz);
        light = (.58+.38*sin(time*2.+phase))*smoothstep(0.,3.,p.y)*(1.-smoothstep(31.,42.,p.y));
        light *= (1.-smoothstep(90.,265.,dist))*smoothstep(3.,12.,dist);
        gl_Position = projectionMatrix*mv;
        axis = normalize(gl_Position.xy + vec2(.001));
        gl_PointSize = clamp(990./dist,2.,21.);
      }`,
    fragmentShader: `
      varying float light;
      varying vec2 axis;
      void main(){
        vec2 p = gl_PointCoord-.5;
        float r = length(p);
        p.y = -p.y;
        float core = length(vec2(dot(p,axis),dot(p,vec2(-axis.y,axis.x)))*vec2(4.,12.));
        gl_FragColor = vec4(vec3(2.3,.64,.065),light*(.43*exp(-15.*r*r)+1.8*exp(-core*core)));
      }`,
  })
  return new Points(geo, mat)
}
