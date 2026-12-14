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
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = (col - vec3(0.5)) * 1.14 + vec3(0.48);
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.15);
      col *= mix(vec3(0.78, 0.82, 0.95), vec3(1.04, 1.0, 0.94), smoothstep(0.0, 0.55, l));
      float vig = smoothstep(1.1, 0.4, length(vUv - 0.5));
      col *= mix(0.84, 1.0, vig);
      if (uKick > 0.04) {
        vec2 d = vUv - 0.5;
        float r = length(d) + 0.0001;
        vec2 dir = d / r;
        vec3 acc = col;
        for (int i = 1; i <= 5; i++) {
          acc += texture2D(tDiffuse, vUv - dir * float(i) * 0.007 * uKick).rgb;
        }
        col = mix(col, acc / 6.0, smoothstep(0.12, 0.7, r) * uKick);
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `,
}

export interface Pipeline {
  render: () => void
  setSize: (width: number, height: number) => void
  setKick: (kick: number) => void
  disableHeavy: () => void
}

export function createPipeline(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  quality: Quality,
): Pipeline {
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  if (!quality.post) {
    return {
      render: () => renderer.render(scene, camera),
      setSize: (w, h) => renderer.setSize(w, h, false),
      setKick: () => undefined,
      disableHeavy: () => {
        renderer.setPixelRatio(1)
        renderer.shadowMap.enabled = false
      },
    }
  }

  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  let ssao: SSAOPass | null = null
  if (quality.ssao) {
    ssao = new SSAOPass(scene, camera, 512, 512, 12)
    ssao.kernelRadius = 0.55
    ssao.minDistance = 0.0008
    ssao.maxDistance = 0.035
    composer.addPass(ssao)
  }
  let bloom: UnrealBloomPass | null = null
  if (quality.bloom) {
    bloom = new UnrealBloomPass(new Vector2(512, 512), 0.22, 0.4, 1.0)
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
    setKick: (kick: number) => {
      const uniform = grade.uniforms['uKick']
      if (uniform) uniform.value = kick
    },
    disableHeavy: () => {
      if (ssao) ssao.enabled = false
      if (bloom) bloom.enabled = false
      renderer.setPixelRatio(1)
      composer.setPixelRatio(1)
    },
  }
}
