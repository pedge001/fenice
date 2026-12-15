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
      const n =
        Math.sin(x * 0.35 + Math.sin(y * 0.08) * 2.2) * 0.5 +
        0.5 +
        Math.sin(y * 0.45 + x * 0.02) * 0.08
      const pore = Math.sin(y * 1.7 + x * 0.4) > 0.92 ? 0.15 : 0
      const g = Math.max(0, Math.min(1, 0.45 + n * 0.4 - pore))
      const i = (y * w + x) * 4
      img.data[i] = 92 + g * 70
      img.data[i + 1] = 48 + g * 36
      img.data[i + 2] = 24 + g * 18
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

/** One spectator card: cloak, shoulders, and a head. */
export function makeCrowdSprite(): Texture {
  const { canvas: c, ctx } = canvas(128, 256)
  ctx.clearRect(0, 0, 128, 256)
  ctx.fillStyle = '#9a1c28'
  ctx.beginPath()
  ctx.moveTo(34, 250)
  ctx.quadraticCurveTo(28, 160, 18, 128)
  ctx.quadraticCurveTo(24, 96, 64, 90)
  ctx.quadraticCurveTo(104, 96, 110, 128)
  ctx.quadraticCurveTo(100, 160, 94, 250)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#e7c56a'
  ctx.fillRect(30, 118, 68, 14)
  ctx.fillStyle = '#f0d2b0'
  ctx.beginPath()
  ctx.arc(64, 62, 22, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2a140e'
  ctx.beginPath()
  ctx.ellipse(64, 66, 12, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  const tex = texOf(c)
  tex.premultiplyAlpha = false
  return tex
}

/** Crimson banner with an original gold phoenix. Not a house crest. */
export function makePhoenixBanner(): Texture {
  const { canvas: c, ctx } = canvas(512, 1024)
  const g = ctx.createLinearGradient(0, 0, 0, 1024)
  g.addColorStop(0, '#8e1420')
  g.addColorStop(1, '#4a0610')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 1024)
  ctx.strokeStyle = '#e7c56a'
  ctx.lineWidth = 18
  ctx.strokeRect(28, 28, 456, 968)
  ctx.save()
  ctx.translate(256, 500)
  ctx.fillStyle = '#f0c56e'
  ctx.beginPath()
  ctx.ellipse(-90, -10, 120, 42, -0.45, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(90, -10, 120, 42, 0.45, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(0, 30, 36, 90, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(-16, 100)
  ctx.lineTo(-48, 340)
  ctx.lineTo(0, 120)
  ctx.lineTo(48, 340)
  ctx.lineTo(16, 100)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, -80, 32, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(18, -78)
  ctx.lineTo(72, -62)
  ctx.lineTo(20, -52)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fff6d0'
  ctx.beginPath()
  ctx.arc(10, -90, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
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

export function makeFigure(robe: string, scarf: string): Texture {
  const { canvas: c, ctx } = canvas(128, 256)
  ctx.clearRect(0, 0, 128, 256)
  ctx.fillStyle = robe
  ctx.beginPath()
  ctx.moveTo(34, 248)
  ctx.lineTo(22, 150)
  ctx.lineTo(16, 118)
  ctx.quadraticCurveTo(20, 86, 64, 78)
  ctx.quadraticCurveTo(108, 86, 112, 118)
  ctx.lineTo(106, 150)
  ctx.lineTo(94, 248)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = scarf
  ctx.fillRect(30, 108, 68, 18)
  ctx.fillStyle = robe
  ctx.beginPath()
  ctx.arc(64, 58, 26, Math.PI, 0)
  ctx.lineTo(90, 78)
  ctx.quadraticCurveTo(64, 96, 38, 78)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(12, 8, 20, 0.72)'
  ctx.beginPath()
  ctx.ellipse(64, 66, 14, 12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#f0c56e'
  ctx.lineWidth = 3
  ctx.strokeRect(28, 200, 72, 10)
  const t = texOf(c)
  t.premultiplyAlpha = false
  return t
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
