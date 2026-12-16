import {
  ACESFilmicToneMapping,
  Vector2,
  WebGLRenderer,
  type Camera,
  type Scene,
} from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import type { Quality } from '../quality'

const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uFlow: { value: new Vector2() },
    uKick: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uKick;
    uniform vec2 uFlow;
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.69, 0.84, 1.22), (1. - smoothstep(0., .4, l)) * 0.52);
      col = mix(col, col * vec3(1.08, 0.97, 0.84), smoothstep(0.5, 1.2, l) * 0.38);
      float vig = 1. - smoothstep(.24, .76, length(vUv - 0.5));
      col *= mix(0.69, 1.0, vig);
      vec2 d = vUv - .5;
      float strength = smoothstep(.24, .64, length(d)) * uKick;
      if (strength > .025) {
        vec2 stepUV = (d * .011 + uFlow * .004) * strength;
        vec3 smear = vec3(0.);
        for (int i = 1; i <= 4; i++) {
          smear += texture2D(tDiffuse, vUv - stepUV * float(i)).rgb;
        }
        col = mix(col, smear * .25, strength * .56);
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `,
}

export interface Pipeline {
  render: () => void
  setSize: (width: number, height: number) => void
  setKick: (kick: number, lateral: number, vertical: number) => void
  setLevel: (level: number) => void
}

export function createPipeline(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  quality: Quality,
): Pipeline {
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  const base = renderer.getPixelRatio()
  const ratio = (level: number) => base * [1, .88, .76, .65][level]
  if (!quality.post) {
    return {
      render: () => renderer.render(scene, camera),
      setSize: (w, h) => renderer.setSize(w, h, false),
      setKick: () => undefined,
      setLevel: (level) => renderer.setPixelRatio(ratio(level)),
    }
  }

  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  let ssao: SSAOPass | null = null
  if (quality.ssao) {
    ssao = new SSAOPass(scene, camera, 512, 512, 12)
    ssao.kernelRadius = 1.6
    ssao.minDistance = 0.001
    ssao.maxDistance = 0.06
    composer.addPass(ssao)
  }
  let bloom: UnrealBloomPass | null = null
  if (quality.bloom) {
    bloom = new UnrealBloomPass(new Vector2(512, 512), 0.21, 0.42, 1.18)
    composer.addPass(bloom)
  }
  const grade = new ShaderPass(GRADE)
  composer.addPass(grade)
  composer.addPass(new OutputPass())
  const fxaa = new ShaderPass(FXAAShader)
  composer.addPass(fxaa)

  const resize = (w: number, h: number) => {
    renderer.setSize(w, h, false)
    composer.setSize(w, h)
    const pr = renderer.getPixelRatio()
    const rw = Math.max(1, Math.floor(w * pr))
    const rh = Math.max(1, Math.floor(h * pr))
    fxaa.uniforms['resolution']?.value.set(1 / rw, 1 / rh)
  }

  return {
    render: () => composer.render(),
    setSize: resize,
    setKick: (kick: number, lateral: number, vertical: number) => {
      grade.uniforms['uFlow'].value.set(lateral, vertical)
      const uniform = grade.uniforms['uKick']
      if (uniform) uniform.value = kick
    },
    setLevel: (level) => {
      if (ssao) ssao.enabled = level === 0
      if (bloom) bloom.enabled = level < 3
      const size = renderer.getSize(new Vector2())
      renderer.setPixelRatio(ratio(level))
      composer.setPixelRatio(ratio(level))
      resize(size.x, size.y)
    },
  }
}
