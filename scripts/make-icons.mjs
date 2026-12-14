import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')
mkdirSync(root, { recursive: true })

function crc32(buf) {
  let c = ~0
  for (const b of buf) {
    c ^= b
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function flame(size, pad) {
  const rgba = Buffer.alloc(size * size * 4)
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x - cx) / (size * 0.5)
      const ny = (cy - y) / (size * 0.5)
      const r2 = nx * nx + ny * ny
      const bg = r2 < 0.92 ? 1 : 0
      const px = nx / (1 - pad)
      const py = ny / (1 - pad)
      const ring = Math.abs(Math.hypot(px, py + 0.15) - 0.34)
      const inRing = ring < 0.035 && py < 0.05
      const body = Math.hypot(px * 1.15, (py - 0.05) * 0.72)
      const flameIn = body < 0.46 && py > -0.55 && py < 0.42
      const core = Math.hypot(px * 1.8, (py - 0.02) * 1.05) < 0.22 && py > -0.35
      let r = 20
      let g = 12
      let b = 36
      let a = bg ? 255 : 0
      if (inRing) {
        r = 240
        g = 197
        b = 110
        a = 255
      }
      if (flameIn) {
        const t = (py + 0.5) / 0.9
        r = 255
        g = 90 + t * 80
        b = 36
        a = 255
      }
      if (core) {
        r = 255
        g = 225
        b = 168
        a = 255
      }
      const i = (y * size + x) * 4
      rgba[i] = r
      rgba[i + 1] = g
      rgba[i + 2] = b
      rgba[i + 3] = a
    }
  }
  return png(size, size, rgba)
}

writeFileSync(join(root, 'icon-192.png'), flame(192, 0.08))
writeFileSync(join(root, 'icon-512.png'), flame(512, 0.18))
writeFileSync(join(root, 'apple-touch-icon.png'), flame(180, 0.08))
console.log('icons written')
