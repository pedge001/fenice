import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { SNITCH } from '../snitch.ts'

const TRAIL = 16

const SPARK_VERT = /* glsl */ `
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uScale / max(0.001, -mv.z), 12.0, 34.0);
}
`

const SPARK_FRAG = /* glsl */ `
uniform vec3 uColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  gl_FragColor = vec4(uColor, a);
}
`

const TRAIL_VERT = /* glsl */ `
attribute vec3 color;
varying vec3 vColor;
uniform float uScale;
void main() {
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uScale / max(0.001, -mv.z), 4.0, 18.0) * color.r;
}
`

const TRAIL_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d) * vColor.g;
  gl_FragColor = vec4(1.0, 0.62, 0.32, a);
}
`

interface Sample {
  x: number
  y: number
  z: number
}

export interface SnitchView {
  readonly root: Group
  sync(x: number, y: number, z: number, live: boolean, caught: boolean, time: number, reduced: boolean): void
  seedTrail(x: number, y: number, z: number, yaw: number): void
  clear(): void
}

/** A wingless ember. The core is the gameplay radius. The spark stays readable across the pitch. */
export function createSnitchView(): SnitchView {
  const root = new Group()
  root.name = 'snitch'

  const mote = new Group()
  const core = new Mesh(
    new SphereGeometry(SNITCH.radius, 18, 14),
    new MeshBasicMaterial({ color: 0xfff1c4 }),
  )
  const glow = new Mesh(
    new SphereGeometry(SNITCH.radius * 2.4, 16, 12),
    new MeshBasicMaterial({
      color: 0xff6a2c,
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  )
  core.castShadow = false
  core.receiveShadow = false
  glow.castShadow = false
  glow.receiveShadow = false
  ;(core.material as MeshBasicMaterial).toneMapped = false
  ;(glow.material as MeshBasicMaterial).toneMapped = false
  const light = new PointLight(0xff8a3c, 2.4, 18, 2)
  const sparkMat = new ShaderMaterial({
    uniforms: {
      uScale: { value: 460 },
      uColor: { value: new Color(0xffe1a8) },
    },
    vertexShader: SPARK_VERT,
    fragmentShader: SPARK_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  })
  const spark = new Points(new BufferGeometry().setFromPoints([new Vector3()]), sparkMat)
  spark.frustumCulled = false
  mote.add(core, glow, light, spark)

  const trailGeo = new BufferGeometry()
  const positions = new Float32Array(TRAIL * 3)
  const colors = new Float32Array(TRAIL * 3)
  trailGeo.setAttribute('position', new BufferAttribute(positions, 3))
  trailGeo.setAttribute('color', new BufferAttribute(colors, 3))
  const trail = new Points(
    trailGeo,
    new ShaderMaterial({
      uniforms: { uScale: { value: 240 } },
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
  )
  trail.frustumCulled = false
  root.add(mote, trail)

  const samples: Sample[] = []
  const coreMat = core.material as MeshBasicMaterial
  const glowMat = glow.material as MeshBasicMaterial

  function writeTrail(): void {
    const pos = trail.geometry.getAttribute('position') as BufferAttribute
    const col = trail.geometry.getAttribute('color') as BufferAttribute
    for (let i = 0; i < TRAIL; i++) {
      const sample = samples[i]
      const fade = sample ? 1 - i / TRAIL : 0
      pos.setXYZ(i, sample?.x ?? 0, sample?.y ?? 0, sample?.z ?? 0)
      col.setXYZ(i, fade, fade, 0)
    }
    pos.needsUpdate = true
    col.needsUpdate = true
  }

  return {
    root,
    seedTrail(x, y, z, yaw) {
      samples.length = 0
      for (let i = 0; i < TRAIL; i++) {
        const d = i * 0.9
        samples.push({
          x: x - Math.sin(yaw) * d,
          y,
          z: z + Math.cos(yaw) * d,
        })
      }
      writeTrail()
    },
    clear() {
      samples.length = 0
      writeTrail()
      root.visible = false
    },
    sync(x, y, z, live, caught, time, reduced) {
      root.visible = live
      if (!live) return
      mote.position.set(x, y, z)
      const last = samples[0]
      const moved = !last || Math.hypot(last.x - x, last.y - y, last.z - z) > 0.15
      if (moved) {
        samples.unshift({ x, y, z })
        if (samples.length > TRAIL) samples.pop()
        writeTrail()
      }
      const pulse = reduced || caught ? 1 : 1 + Math.sin(time * 7) * 0.08
      glow.scale.setScalar(pulse)
      coreMat.color.setHex(caught ? 0xfff6d8 : 0xfff1c4)
      glowMat.opacity = caught ? 0.62 : 0.42
      light.intensity = caught ? 6 : 2.4
    },
  }
}
