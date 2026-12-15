import { fbm2, hash2 } from '../math'
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three'

function canvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')
  return { canvas: c, ctx }
}

function texOf(c: HTMLCanvasElement, color = true): CanvasTexture {
  const t = new CanvasTexture(c)
  if (color) t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Original mark: a ring and three flames. Not based on any existing crest. */
export function drawCrest(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  flame: string,
  core: string,
  ring: string,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(scale, scale)
  ctx.lineWidth = 2.2
  ctx.strokeStyle = ring
  ctx.beginPath()
  ctx.ellipse(0, 18, 22, 8, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = flame
  ctx.beginPath()
  ctx.moveTo(0, 46)
  ctx.bezierCurveTo(-28, 28, -26, 4, -8, -8)
  ctx.bezierCurveTo(-4, -28, 0, -18, 0, -46)
  ctx.bezierCurveTo(0, -18, 4, -28, 8, -8)
  ctx.bezierCurveTo(26, 4, 28, 28, 0, 46)
  ctx.fill()
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.moveTo(0, 34)
  ctx.bezierCurveTo(-12, 22, -10, 8, 0, -16)
  ctx.bezierCurveTo(10, 8, 12, 22, 0, 34)
  ctx.fill()
  ctx.restore()
}

export function makeWoodMaps(): { map: Texture; normal: Texture } {
  const w = 128
  const h = 512
  const { canvas: c, ctx } = canvas(w, h)
  const img = ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ring = x * 0.31 + 1.9 * Math.sin(y * 0.027 + x * 0.049) + fbm2(x * 0.057, y * 0.009) * 4
      const fibre = hash2(Math.floor(x + Math.sin(y * 0.025)), Math.floor(y / 12))
      const g = 0.51 + 0.23 * Math.sin(ring) + 0.11 * Math.sin(ring * 4) + 0.19 * fibre + 0.05 * hash2(x, y)
      const i = (y * w + x) * 4
      img.data[i] = 55 + g * 139
      img.data[i + 1] = 24 + g * 74
      img.data[i + 2] = 16 + g * 38
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const map = texOf(c)
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping

  const { canvas: nc, ctx: nx } = canvas(w, h)
  const normal = nx.createImageData(w, h)
  const src = img.data
  const hAt = (x: number, y: number) => src[(y * w + x) * 4] / 255
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = hAt(Math.max(0, x - 1), y)
      const r = hAt(Math.min(w - 1, x + 1), y)
      const u = hAt(x, Math.max(0, y - 1))
      const d = hAt(x, Math.min(h - 1, y + 1))
      const dx = (l - r) * 2.2
      const dy = (u - d) * 2.2
      const i = (y * w + x) * 4
      normal.data[i] = (dx * 0.5 + 0.5) * 255
      normal.data[i + 1] = (dy * 0.5 + 0.5) * 255
      normal.data[i + 2] = 255
      normal.data[i + 3] = 255
    }
  }
  nx.putImageData(normal, 0, 0)
  const ntex = texOf(nc, false)
  ntex.wrapS = RepeatWrapping
  ntex.wrapT = RepeatWrapping
  return { map, normal: ntex }
}

export function makeLeather(): Texture {
  const { canvas: c, ctx } = canvas(128, 128)
  ctx.fillStyle = '#4a2416'
  ctx.fillRect(0, 0, 128, 128)
  ctx.strokeStyle = '#e7b15a'
  ctx.lineWidth = 2
  ctx.strokeRect(8, 8, 112, 112)
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    ctx.moveTo(16, 24 + i * 16)
    ctx.lineTo(112, 24 + i * 16)
  }
  ctx.strokeStyle = 'rgba(240, 197, 110, 0.55)'
  ctx.stroke()
  return texOf(c)
}

export type BannerKind = 'indigo' | 'ember' | 'gold'

export function makeBanner(kind: BannerKind): Texture {
  const { canvas: c, ctx } = canvas(512, 1024)
  const g = ctx.createLinearGradient(0, 0, 0, 1024)
  if (kind === 'indigo') {
    g.addColorStop(0, '#3a2a78')
    g.addColorStop(1, '#1a1240')
  } else if (kind === 'ember') {
    g.addColorStop(0, '#e07038')
    g.addColorStop(1, '#8a2810')
  } else {
    g.addColorStop(0, '#ffe0a0')
    g.addColorStop(1, '#d4a04a')
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 1024)
  ctx.strokeStyle = kind === 'gold' ? '#3a2410' : '#f0c56e'
  ctx.lineWidth = 18
  ctx.strokeRect(28, 28, 456, 968)
  const flame = kind === 'gold' ? '#c2410c' : '#ff7a32'
  const core = kind === 'gold' ? '#ffd48a' : '#ffe1a8'
  const ring = kind === 'gold' ? '#3a2410' : '#f3d7a0'
  drawCrest(ctx, 256, 430, 5.2, flame, core, ring)
  ctx.fillStyle = kind === 'gold' ? '#2a160c' : '#f6e2b4'
  ctx.font = '600 72px Cinzel, Palatino, serif'
  ctx.textAlign = 'center'
  ctx.fillText('FENICE', 256, 860)
  return texOf(c)
}

export function makePennant(): Texture {
  const { canvas: c, ctx } = canvas(128, 256)
  ctx.fillStyle = '#1a1038'
  ctx.fillRect(0, 0, 128, 256)
  ctx.fillStyle = '#e25a22'
  ctx.fillRect(0, 80, 128, 50)
  ctx.fillStyle = '#f0c56e'
  ctx.fillRect(0, 130, 128, 28)
  return texOf(c)
}

export function makeSoft(): Texture {
  const { canvas: c, ctx } = canvas(64, 64)
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.4, 'rgba(255,255,255,0.65)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  const t = texOf(c, false)
  return t
}

export function makeBeamFade(): Texture {
  const { canvas: c, ctx } = canvas(8, 128)
  const g = ctx.createLinearGradient(0, 0, 0, 128)
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 8, 128)
  return texOf(c, false)
}

export function makePlaster(): Texture {
  const { canvas: c, ctx } = canvas(128, 128)
  const img = ctx.createImageData(128, 128)
  for (let i = 0; i < 128 * 128; i++) {
    const n = 180 + Math.floor(Math.random() * 50)
    img.data[i * 4] = n
    img.data[i * 4 + 1] = n - 6
    img.data[i * 4 + 2] = n + 8
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const t = texOf(c)
  t.wrapS = RepeatWrapping
  t.wrapT = RepeatWrapping
  t.repeat.set(3, 1)
  return t
}

/** Pebbled hide. The dark valleys between cells also drive relief and gloss. */
export function makeHide() {
  const size = 256
  const { canvas: c, ctx } = canvas(size, size)
  const img = ctx.createImageData(size, size)
  const seeds = Array.from({ length: 64 * 64 }, (_, i) => [hash2(i, 33), hash2(i, 65)])
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / 4,
        v = y / 4
      let a = 10,
        b = 10
      for (let iy = Math.floor(v) - 1; iy <= Math.floor(v) + 1; iy++)
        for (let ix = Math.floor(u) - 1; ix <= Math.floor(u) + 1; ix++) {
          const [sx, sy] = seeds[(iy & 63) * 64 + (ix & 63)]
          const d = (ix + sx - u) ** 2 + (iy + sy - v) ** 2
          if (d < a) {
            b = a
            a = d
          } else if (d < b) b = d
        }
      const crease = Math.min(1, (b - a) * 3)
      const wear = fbm2(x / 24, y / 32)
      const value = 98 + 54 * crease + 104 * wear + hash2(x, y) * 30
      const i = (y * size + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = value
      img.data[i + 3] = 255
    }
  ctx.putImageData(img, 0, 0)
  const map = texOf(c)
  const relief = texOf(c, false)
  return { map, relief }
}

export function makeBracer() {
  const { canvas: c, ctx } = canvas(512, 512)
  ctx.fillStyle = '#392428'
  ctx.fillRect(0, 0, 512, 512)
  for (let x = 0; x < 512; x += 64) {
    const g = ctx.createLinearGradient(x, 0, x + 64, 0)
    g.addColorStop(0, '#341f20')
    g.addColorStop(0.18, '#734331')
    g.addColorStop(0.8, '#562f26')
    g.addColorStop(1, '#281822')
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 64, 512)
    ctx.strokeStyle = '#c88758'
    ctx.lineWidth = 1.75
    ctx.setLineDash([6, 5])
    for (const d of [6, 58]) {
      ctx.beginPath()
      ctx.moveTo(x + d, 0)
      ctx.lineTo(x + d, 512)
      ctx.stroke()
    }
  }
  return texOf(c)
}
export function makeCape(indigo: boolean): Texture {
  const { canvas: c, ctx } = canvas(256, 512)
  const dye = ctx.createLinearGradient(0, 0, 0, 512)
  dye.addColorStop(0, indigo ? '#182061' : '#651129')
  dye.addColorStop(0.45, indigo ? '#465ef3' : '#f4471c')
  dye.addColorStop(1, indigo ? '#172060' : '#6c0e21')
  ctx.fillStyle = dye
  ctx.fillRect(0, 0, 256, 512)
  ctx.strokeStyle = '#ffcc71'
  for (const d of [7, 17]) {
    ctx.lineWidth = d === 7 ? 6 : 2
    ctx.strokeRect(d, d, 256 - d * 2, 512 - d * 2)
  }
  drawCrest(ctx, 128, 238, 2.55, '#ffc67a', '#fff2bf', '#ffe39c')
  return texOf(c)
}

/** A tile of offset sandstone courses with recessed mortar and chipped edges. */
export function makeAshlar(): Texture {
  const { canvas: c, ctx } = canvas(512, 512)
  const img = ctx.createImageData(512, 512)
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++) {
      const row = Math.floor(y / 64),
        u = (x + 64 * (row % 2)) % 512
      const d = Math.min(u % 128, 127 - (u % 128), y % 64, 63 - (y % 64))
      const grit = hash2(x, y)
      const stain = fbm2(x * 0.042, y * 0.042)
      const val =
        d < 1 + grit * 1.6
          ? 92 + grit * 29
          : 150 + hash2(Math.floor(u / 128), row) * 34 + stain * 65 + grit * 27 + (y % 64 < 5 ? 28 : 0)
      const i = 4 * (y * 512 + x)
      img.data[i] = val
      img.data[i + 1] = val - 6
      img.data[i + 2] = val - 11
      img.data[i + 3] = 255
    }
  ctx.putImageData(img, 0, 0)
  const t = texOf(c)
  t.wrapS = t.wrapT = RepeatWrapping
  return t
}
