import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, Vector4 } from 'three'
import type { FlightState } from '../flight'
import { getWorldScale } from '../scale'
import { simTime } from './uniforms'

export const tracks = { value: Array.from({ length: 10 }, () => new Vector4()) }
// xz position, pressure, time left. World metres keep the breeze local at all arena scales.
export const washShader = `
uniform vec4 tracks[10];
vec3 wash(vec2 p){
 vec3 result=vec3(0.);
 for(int i=0;i<10;i++){
   vec4 a=tracks[i];
   vec2 d=p-a.xy;
   float pressure=a.z*a.w*(1.-smoothstep(.1,8.,dot(d,d)));
   result.xy+=d*pressure;
   result.z=max(result.z,pressure);
 }
 return result;
}`

// A single camera-local draw. Wrap each root on the same world grid as the rider moves.
export function meadow(count: number) {
  const geo = new BufferGeometry()
  const data = []
  for (let i = 0; i < count; i++) {
    const x = Math.random() * 28,
      z = Math.random() * 28
    for (let j = 0; j < 3; j++) data.push(x, j, z)
  }
  geo.setAttribute('position', new Float32BufferAttribute(data, 3))
  const material = new ShaderMaterial({
    uniforms: { tracks, time: simTime, scaleFactor: { value: getWorldScale() } },
    side: DoubleSide,
    vertexShader: `
 ${washShader}
 uniform float time,scaleFactor;
 varying vec3 grass;
 void main(){
   vec2 p=mod(position.xz-cameraPosition.xz+14.,28.)-14.+cameraPosition.xz;
   vec2 q=p/(vec2(28.,48.)*scaleFactor);
   float live=(1.-smoothstep(10.,14.,length(p-cameraPosition.xz)))*(1.-smoothstep(.92,1.,dot(q,q)))*(1.-smoothstep(6.,12.,cameraPosition.y));
   float seed=fract(dot(position.xz,vec2(17.43,63.71)));
   vec3 wake=wash(p);
   float tip=step(1.5,position.y);
   vec2 edge=vec2(cos(seed*15.),sin(seed*15.))*(position.y-.5)*.024;
   vec2 gust=vec2(.045+.06*sin(dot(p,vec2(.88,.4))+time*2.),.02);
   float h=(.10+.19*seed)*live*(1.-wake.z*.74);
   vec2 offset=mix(edge, gust+clamp(wake.xy,vec2(-1.),vec2(1.))*.21,tip);
   vec3 pos=vec3(p.x,.052*scaleFactor,p.y)+vec3(offset.x*live,h*tip,offset.y*live);
   grass=mix(vec3(.046,.082,.028),vec3(.38,.39,.092),tip*(.45+seed*.55));
   gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
 }`,
    fragmentShader: `varying vec3 grass;
 void main(){
 gl_FragColor=vec4(grass,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`,
  })
  const mesh = new Mesh(geo, material)
  mesh.frustumCulled = false
  mesh.name = 'meadow'
  let cursor = 0
  function update(s: FlightState, dt: number) {
    material.uniforms.scaleFactor.value = getWorldScale()
    mesh.visible = s.y < 12
    const prev = tracks.value[cursor]
    if (Math.hypot(s.x - prev.x, s.z - prev.y) > 10) for (const a of tracks.value) a.w = 0
    for (const a of tracks.value) a.w = Math.max(0, a.w - dt * 1.65)
    if (s.y > 9) return
    if (Math.hypot(s.x - prev.x, s.z - prev.y) > 1.25) cursor = (cursor + 1) % tracks.value.length
    tracks.value[cursor].set(s.x, s.z, (1 - s.y / 9) * Math.min(1, Math.hypot(s.speed, s.slip) / 38), 1)
  }
  return { mesh, update }
}
