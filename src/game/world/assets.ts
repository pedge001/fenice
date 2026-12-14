import {
  LinearSRGBColorSpace,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three'

export interface MapSet {
  map: Texture
  normal: Texture
  rough?: Texture
}

export interface Cc0Maps {
  wood: MapSet
  rock: MapSet
  ground: MapSet
  leather: MapSet
}

const loader = new TextureLoader()

function loadTex(url: string, color: boolean): { tex: Texture; done: Promise<void> } {
  let ok: () => void = () => undefined
  let bad: (err: unknown) => void = () => undefined
  const done = new Promise<void>((resolve, reject) => {
    ok = resolve
    bad = reject
  })
  const tex = loader.load(
    url,
    () => ok(),
    undefined,
    (err) => bad(err),
  )
  tex.colorSpace = color ? SRGBColorSpace : NoColorSpace
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.anisotropy = 8
  return { tex, done }
}

function set(diff: string, normal: string, rough?: string): { maps: MapSet; done: Promise<void> } {
  const map = loadTex(`/textures/cc0/${diff}`, true)
  const nor = loadTex(`/textures/cc0/${normal}`, false)
  const jobs = [map.done, nor.done]
  const maps: MapSet = { map: map.tex, normal: nor.tex }
  if (rough) {
    const r = loadTex(`/textures/cc0/${rough}`, false)
    r.tex.colorSpace = LinearSRGBColorSpace
    maps.rough = r.tex
    jobs.push(r.done)
  }
  return { maps, done: Promise.all(jobs).then(() => undefined) }
}

const wood = set('wood_diff.jpg', 'wood_nor.jpg', 'wood_rough.jpg')
const rock = set('rock_diff.jpg', 'rock_nor.jpg')
const ground = set('ground_diff.jpg', 'ground_nor.jpg')
const leather = set('leather_diff.jpg', 'leather_nor.jpg')

/** Poly Haven CC0 textures. Images stream in; `cc0Ready` resolves when they have uploaded. */
export const cc0: Cc0Maps = {
  wood: wood.maps,
  rock: rock.maps,
  ground: ground.maps,
  leather: leather.maps,
}

export const cc0Ready: Promise<void> = Promise.all([wood.done, rock.done, ground.done, leather.done]).then(
  () => undefined,
)

export function cloneRepeat(source: Texture, x: number, y: number): Texture {
  const tex = source.clone()
  tex.repeat.set(x, y)
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.needsUpdate = true
  return tex
}
