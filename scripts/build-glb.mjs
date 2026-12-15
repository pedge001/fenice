/**
 * Self-authored Fenice meshes. Geometry only; PBR maps are assigned at runtime.
 * Run: node scripts/build-glb.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models')
mkdirSync(root, { recursive: true })

class Surf {
  constructor() {
    this.pos = []
    this.nrm = []
    this.uv = []
    this.idx = []
  }
  v(x, y, z, nx, ny, nz, u, v) {
    const i = this.pos.length / 8
    this.pos.push(x, y, z, nx, ny, nz, u, v)
    return i
  }
  tri(a, b, c) {
    this.idx.push(a, b, c)
  }
  quad(a, b, c, d) {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }
}

function basis(ax, ay, az) {
  const len = Math.hypot(ax, ay, az) || 1
  ax /= len
  ay /= len
  az /= len
  const hx = Math.abs(ay) < 0.9 ? 0 : 1
  const hy = Math.abs(ay) < 0.9 ? 1 : 0
  let bx = ay * 0 - az * hy
  let by = az * hx - ax * 0
  let bz = ax * hy - ay * hx
  const bl = Math.hypot(bx, by, bz) || 1
  bx /= bl
  by /= bl
  bz /= bl
  const cx = ay * bz - az * by
  const cy = az * bx - ax * bz
  const cz = ax * by - ay * bx
  return { ax, ay, az, bx, by, bz, cx, cy, cz }
}

function rod(surf, x0, y0, z0, x1, y1, z1, r0, r1, sides = 10) {
  const b = basis(x1 - x0, y1 - y0, z1 - z0)
  const ring = []
  for (let i = 0; i <= sides; i++) {
    const t = (i / sides) * Math.PI * 2
    const c = Math.cos(t)
    const s = Math.sin(t)
    const nx = b.bx * c + b.cx * s
    const ny = b.by * c + b.cy * s
    const nz = b.bz * c + b.cz * s
    const u = i / sides
    const a = surf.v(x0 + nx * r0, y0 + ny * r0, z0 + nz * r0, nx, ny, nz, u, 0)
    const d = surf.v(x1 + nx * r1, y1 + ny * r1, z1 + nz * r1, nx, ny, nz, u, 1)
    ring.push([a, d])
  }
  for (let i = 0; i < sides; i++) {
    const A = ring[i]
    const B = ring[i + 1]
    surf.quad(A[0], B[0], B[1], A[1])
  }
  const cap0 = surf.v(x0, y0, z0, -b.ax, -b.ay, -b.az, 0.5, 0.5)
  const cap1 = surf.v(x1, y1, z1, b.ax, b.ay, b.az, 0.5, 0.5)
  for (let i = 0; i < sides; i++) {
    surf.tri(cap0, ring[i + 1][0], ring[i][0])
    surf.tri(cap1, ring[i][1], ring[i + 1][1])
  }
}

function torus(surf, cx, cy, cz, axis, major, minor, seg = 18, tube = 8) {
  const b = basis(axis[0], axis[1], axis[2])
  const rings = []
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2
    const c = Math.cos(t)
    const s = Math.sin(t)
    const mx = b.bx * c + b.cx * s
    const my = b.by * c + b.cy * s
    const mz = b.bz * c + b.cz * s
    const row = []
    for (let j = 0; j <= tube; j++) {
      const p = (j / tube) * Math.PI * 2
      const cp = Math.cos(p)
      const sp = Math.sin(p)
      const nx = mx * cp + b.ax * sp
      const ny = my * cp + b.ay * sp
      const nz = mz * cp + b.az * sp
      row.push(
        surf.v(
          cx + mx * major + nx * minor,
          cy + my * major + ny * minor,
          cz + mz * major + nz * minor,
          nx,
          ny,
          nz,
          i / seg,
          j / tube,
        ),
      )
    }
    rings.push(row)
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < tube; j++) {
      surf.quad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1])
    }
  }
}

function box(surf, cx, cy, cz, sx, sy, sz, yaw = 0) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const xf = (x, y, z) => [cx + x * c - z * s, cy + y, cz + x * s + z * c]
  const faces = [
    [0, 1, 0, [ -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1 ]],
    [0, -1, 0, [ -1, -1, -1, -1, -1, 1, 1, -1, 1, 1, -1, -1 ]],
    [0, 0, 1, [ -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1 ]],
    [0, 0, -1, [ 1, -1, -1, -1, -1, -1, -1, 1, -1, 1, 1, -1 ]],
    [1, 0, 0, [ 1, -1, 1, 1, -1, -1, 1, 1, -1, 1, 1, 1 ]],
    [-1, 0, 0, [ -1, -1, -1, -1, -1, 1, -1, 1, 1, -1, 1, -1 ]],
  ]
  for (const [nx, ny, nz, q] of faces) {
    const ids = []
    for (let i = 0; i < 4; i++) {
      const lx = q[i * 3] * sx
      const ly = q[i * 3 + 1] * sy
      const lz = q[i * 3 + 2] * sz
      const p = xf(lx, ly, lz)
      const n = xf(nx, ny, nz)
      const nn = [n[0] - cx, n[1] - cy, n[2] - cz]
      ids.push(surf.v(p[0], p[1], p[2], nn[0], nn[1], nn[2], i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0))
    }
    surf.quad(ids[0], ids[1], ids[2], ids[3])
  }
}

function pack(surfaces) {
  const parts = surfaces.map((surf) => {
    const n = surf.pos.length / 8
    const p = new Float32Array(n * 3)
    const nr = new Float32Array(n * 3)
    const uv = new Float32Array(n * 2)
    let min = [Infinity, Infinity, Infinity]
    let max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < n; i++) {
      const x = surf.pos[i * 8]
      const y = surf.pos[i * 8 + 1]
      const z = surf.pos[i * 8 + 2]
      p[i * 3] = x
      p[i * 3 + 1] = y
      p[i * 3 + 2] = z
      nr[i * 3] = surf.pos[i * 8 + 3]
      nr[i * 3 + 1] = surf.pos[i * 8 + 4]
      nr[i * 3 + 2] = surf.pos[i * 8 + 5]
      uv[i * 2] = surf.pos[i * 8 + 6]
      uv[i * 2 + 1] = surf.pos[i * 8 + 7]
      min = [Math.min(min[0], x), Math.min(min[1], y), Math.min(min[2], z)]
      max = [Math.max(max[0], x), Math.max(max[1], y), Math.max(max[2], z)]
    }
    const idx = n > 65535 || surf.idx.length > 65535 ? new Uint32Array(surf.idx) : new Uint16Array(surf.idx)
    return { p, nr, uv, idx, n, min, max }
  })
  const chunks = []
  for (const part of parts) {
    chunks.push(Buffer.from(part.p.buffer), Buffer.from(part.nr.buffer), Buffer.from(part.uv.buffer))
  }
  const indexChunks = parts.map((part) => Buffer.from(part.idx.buffer))
  let bytes = 0
  for (const c of chunks) bytes += c.length
  const floatBytes = bytes
  for (const c of indexChunks) bytes += c.length + ((4 - (c.length % 4)) % 4)
  const bin = Buffer.alloc(bytes)
  let cursor = 0
  const starts = []
  for (const c of chunks) {
    starts.push(cursor)
    c.copy(bin, cursor)
    cursor += c.length
  }
  const indexStarts = []
  for (const c of indexChunks) {
    indexStarts.push(cursor)
    c.copy(bin, cursor)
    cursor += c.length + ((4 - (c.length % 4)) % 4)
  }
  const accessors = []
  const bufferViews = []
  const meshes = []
  const nodes = []
  parts.forEach((part, i) => {
    const base = starts[i * 3]
    bufferViews.push({ buffer: 0, byteOffset: base, byteLength: part.p.byteLength + part.nr.byteLength + part.uv.byteLength, target: 34962 })
    const view = bufferViews.length - 1
    const posAcc = accessors.length
    accessors.push({
      bufferView: view,
      byteOffset: 0,
      componentType: 5126,
      count: part.n,
      type: 'VEC3',
      min: part.min,
      max: part.max,
    })
    accessors.push({
      bufferView: view,
      byteOffset: part.p.byteLength,
      componentType: 5126,
      count: part.n,
      type: 'VEC3',
    })
    accessors.push({
      bufferView: view,
      byteOffset: part.p.byteLength + part.nr.byteLength,
      componentType: 5126,
      count: part.n,
      type: 'VEC2',
    })
    bufferViews.push({
      buffer: 0,
      byteOffset: indexStarts[i],
      byteLength: indexChunks[i].length,
      target: 34963,
    })
    const idxAcc = accessors.length
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: part.idx instanceof Uint32Array ? 5125 : 5123,
      count: part.idx.length,
      type: 'SCALAR',
    })
    meshes.push({
      name: surfaces[i].name,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: posAcc + 1, TEXCOORD_0: posAcc + 2 },
          indices: idxAcc,
          material: surfaces[i].material,
        },
      ],
    })
    nodes.push({ name: surfaces[i].name, mesh: i })
  })
  void floatBytes
  const materials = [
    { name: 'fenice-stone', pbrMetallicRoughness: { baseColorFactor: [0.72, 0.58, 0.4, 1], metallicFactor: 0.02, roughnessFactor: 0.82 } },
    { name: 'fenice-timber', pbrMetallicRoughness: { baseColorFactor: [0.22, 0.12, 0.07, 1], metallicFactor: 0.04, roughnessFactor: 0.55 } },
    { name: 'fenice-banner', pbrMetallicRoughness: { baseColorFactor: [0.55, 0.08, 0.08, 1], metallicFactor: 0, roughnessFactor: 0.72 }, doubleSided: true },
    { name: 'fenice-gold', pbrMetallicRoughness: { baseColorFactor: [1, 0.72, 0.28, 1], metallicFactor: 1, roughnessFactor: 0.28 }, emissiveFactor: [0.45, 0.18, 0.02] },
    { name: 'fenice-wood', pbrMetallicRoughness: { baseColorFactor: [0.28, 0.14, 0.08, 1], metallicFactor: 0.08, roughnessFactor: 0.32 } },
    { name: 'fenice-leather', pbrMetallicRoughness: { baseColorFactor: [0.45, 0.26, 0.16, 1], metallicFactor: 0, roughnessFactor: 0.62 } },
    { name: 'fenice-bristle', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.12, 0.07, 1], metallicFactor: 0, roughnessFactor: 0.9 } },
  ]
  const used = [...new Set(surfaces.map((s) => s.material))].sort((a, b) => a - b)
  const remap = new Map(used.map((m, i) => [m, i]))
  for (const mesh of meshes) mesh.primitives[0].material = remap.get(mesh.primitives[0].material)
  const json = {
    asset: { version: '2.0', generator: 'fenice-build-glb' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials: used.map((i) => materials[i]),
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin.length }],
  }
  const jsonBuf = Buffer.from(JSON.stringify(json))
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4
  const jsonChunk = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)])
  const binPad = (4 - (bin.length % 4)) % 4
  const binChunk = Buffer.concat([bin, Buffer.alloc(binPad, 0)])
  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)
  const jh = Buffer.alloc(8)
  jh.writeUInt32LE(jsonChunk.length, 0)
  jh.writeUInt32LE(0x4e4f534a, 4)
  const bh = Buffer.alloc(8)
  bh.writeUInt32LE(binChunk.length, 0)
  bh.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, jh, jsonChunk, bh, binChunk])
}

function named(surf, name, material) {
  surf.name = name
  surf.material = material
  return surf
}

const TAU = Math.PI * 2

function ellipseXZ(a, rx, rz) {
  return [Math.cos(a) * rx, Math.sin(a) * rz]
}

function outN(a, rx, rz) {
  let x = Math.cos(a) / (rx * rx)
  let z = Math.sin(a) / (rz * rz)
  const len = Math.hypot(x, z) || 1
  return [x / len, z / len]
}

/** Solid elliptical wall band. Inner face points into the bowl. */
function band(surf, rx, rz, a0, a1, y0, y1, thick, segs) {
  const span = Math.abs(a1 - a0) || 0.001
  const row = []
  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const a = a0 + (a1 - a0) * t
    const [ix, iz] = ellipseXZ(a, rx, rz)
    const [nx, nz] = outN(a, rx, rz)
    const ox = ix + nx * thick
    const oz = iz + nz * thick
    const u = (t * span * (rx + rz) * 0.5) / 8
    const vh = (y1 - y0) / 6
    const ib0 = surf.v(ix, y0, iz, -nx, 0, -nz, u, 0)
    const ib1 = surf.v(ix, y1, iz, -nx, 0, -nz, u, vh)
    const ob0 = surf.v(ox, y0, oz, nx, 0, nz, u, 0)
    const ob1 = surf.v(ox, y1, oz, nx, 0, nz, u, vh)
    const top0 = surf.v(ix, y1, iz, 0, 1, 0, u, 0)
    const top1 = surf.v(ox, y1, oz, 0, 1, 0, u, 1)
    row.push({ ib0, ib1, ob0, ob1, top0, top1, ix, iz, ox, oz, nx, nz })
  }
  for (let i = 0; i < segs; i++) {
    const A = row[i]
    const B = row[i + 1]
    surf.quad(A.ib0, B.ib0, B.ib1, A.ib1)
    surf.quad(A.ob1, B.ob1, B.ob0, A.ob0)
    surf.quad(A.top0, B.top0, B.top1, A.top1)
  }
  return row
}

function jamb(surf, rx, rz, a, y0, y1, thick) {
  const [ix, iz] = ellipseXZ(a, rx, rz)
  const [nx, nz] = outN(a, rx, rz)
  const tx = -nz
  const tz = nx
  const ox = ix + nx * thick
  const oz = iz + nz * thick
  const ids = [
    surf.v(ix, y0, iz, tx, 0, tz, 0, 0),
    surf.v(ox, y0, oz, tx, 0, tz, 1, 0),
    surf.v(ox, y1, oz, tx, 0, tz, 1, 1),
    surf.v(ix, y1, iz, tx, 0, tz, 0, 1),
  ]
  surf.quad(ids[0], ids[1], ids[2], ids[3])
}

function archStory(stone, rx, rz, y0, y1, thick, bays) {
  const sill = y0 + Math.min(1.7, (y1 - y0) * 0.2)
  band(stone, rx, rz, 0, TAU, y0, sill, thick, bays * 2)
  const shell = 0.7
  band(stone, rx, rz, 0, TAU, sill, y1, shell, bays * 2)
  const faceThick = thick - shell
  for (let i = 0; i < bays; i++) {
    const a0 = (i / bays) * TAU
    const a1 = ((i + 1) / bays) * TAU
    const pw = (a1 - a0) * 0.22
    const open0 = a0 + pw
    const open1 = a1
    band(stone, rx, rz, a0, open0, sill, y1, faceThick, 2)
    jamb(stone, rx, rz, open0, sill, y1, faceThick)
    const mid = (open0 + open1) / 2
    const radius = (rx + rz) * 0.5
    const halfArc = (open1 - open0) * 0.5 * radius
    const spring = sill + 0.15
    const archR = Math.min(halfArc * 0.96, y1 - spring - 0.55)
    const steps = 8
    const cols = []
    for (let s = 0; s <= steps; s++) {
      const u = s / steps
      const ang = open0 + (open1 - open0) * u
      const xLocal = (u - 0.5) * (open1 - open0) * radius
      const under = Math.sqrt(Math.max(0, archR * archR - Math.min(archR * archR, xLocal * xLocal)))
      const yb = spring + under
      const [ix, iz] = ellipseXZ(ang, rx, rz)
      const [nx, nz] = outN(ang, rx, rz)
      const ox = ix + nx * faceThick
      const oz = iz + nz * faceThick
      const ib0 = stone.v(ix, yb, iz, -nx, 0, -nz, u, 0)
      const ib1 = stone.v(ix, y1, iz, -nx, 0, -nz, u, 1)
      const ob0 = stone.v(ox, yb, oz, nx, 0, nz, u, 0)
      const ob1 = stone.v(ox, y1, oz, nx, 0, nz, u, 1)
      cols.push({ ib0, ib1, ob0, ob1, ix, iz, ox, oz, yb, nx, nz, ang })
    }
    for (let s = 0; s < steps; s++) {
      const A = cols[s]
      const B = cols[s + 1]
      stone.quad(A.ib0, B.ib0, B.ib1, A.ib1)
      stone.quad(A.ob1, B.ob1, B.ob0, A.ob0)
      const rise = (A.yb + B.yb) / 2 - spring
      const ny = rise / (archR || 1)
      stone.quad(
        stone.v(A.ix, A.yb, A.iz, 0, -ny, 0, 0, 0),
        stone.v(A.ox, A.yb, A.oz, 0, -ny, 0, 1, 0),
        stone.v(B.ox, B.yb, B.oz, 0, -ny, 0, 1, 1),
        stone.v(B.ix, B.yb, B.iz, 0, -ny, 0, 0, 1),
      )
    }
    const mold = 7
    let prev = null
    for (let s = 0; s <= mold; s++) {
      const u = s / mold
      const xLocal = (u - 0.5) * 2 * archR
      const y = spring + Math.sqrt(Math.max(0, archR * archR - xLocal * xLocal))
      const ang = mid + xLocal / radius
      const [ix, iz] = ellipseXZ(ang, rx, rz)
      const [nx, nz] = outN(ang, rx, rz)
      const p = [ix - nx * 0.05, y, iz - nz * 0.05]
      if (prev) rod(stone, prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.28, 0.28, 6)
      prev = p
    }
  }
  band(stone, rx - 0.85, rz - 1.05, 0, TAU, y1, y1 + 0.72, thick + 1.7, bays * 2)
}

function seating(stone, rx, rz, y0) {
  const steps = 8
  const segs = 72
  for (let s = 0; s < steps; s++) {
    const inset0 = 1.5 + s * 1.35
    const inset1 = inset0 + 1.2
    const yA = y0 + s * 0.7
    const yB = yA + 0.55
    const row = []
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU
      const [nx, nz] = outN(a, rx, rz)
      const [px, pz] = ellipseXZ(a, rx, rz)
      const u = i / 6
      const riser0 = stone.v(px - nx * inset0, yA, pz - nz * inset0, -nx, 0, -nz, u, 0)
      const riser1 = stone.v(px - nx * inset0, yB, pz - nz * inset0, -nx, 0, -nz, u, 1)
      const tread0 = stone.v(px - nx * inset0, yB, pz - nz * inset0, 0, 1, 0, u, 0)
      const tread1 = stone.v(px - nx * inset1, yB, pz - nz * inset1, 0, 1, 0, u, 1)
      row.push({ riser0, riser1, tread0, tread1 })
    }
    for (let i = 0; i < segs; i++) {
      const A = row[i]
      const B = row[i + 1]
      stone.quad(A.riser0, B.riser0, B.riser1, A.riser1)
      stone.quad(A.tread0, B.tread0, B.tread1, A.tread1)
    }
  }
}

function hangBanner(banner, a, rx, rz, yTop) {
  const [nx, nz] = outN(a, rx, rz)
  const tx = -nz
  const tz = nx
  const [px, pz] = ellipseXZ(a, rx, rz)
  const cx = px - nx * 3.4
  const cz = pz - nz * 3.4
  const w = 4.8
  const h = 7.2
  const y0 = yTop
  const y1 = yTop - h
  const corners = [
    [cx - tx * w, y0, cz - tz * w],
    [cx + tx * w, y0, cz + tz * w],
    [cx + tx * w, y1, cz + tz * w],
    [cx - tx * w, y1, cz - tz * w],
  ]
  const ids = corners.map((pt, i) =>
    banner.v(pt[0], pt[1], pt[2], -nx, 0, -nz, i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0),
  )
  banner.quad(ids[0], ids[1], ids[2], ids[3])
}

function colosseum() {
  const stone = new Surf()
  const timber = new Surf()
  const banner = new Surf()
  const gold = new Surf()
  const rx = 46
  const rz = 62
  const bays = 36
  archStory(stone, rx, rz, 0, 9.4, 4.2, bays)
  archStory(stone, rx + 1.6, rz + 2.1, 10.3, 17.2, 3.6, bays)
  seating(stone, rx - 1.2, rz - 1.6, 2.4)
  band(timber, rx - 1.35, rz - 1.7, 0, TAU, 9.15, 9.62, 0.62, bays * 2)
  for (const a of [-2.15, -1.57 - 0.42, -1.57 + 0.42, -0.95, 0.35, 1.9, 2.55, -2.7]) {
    hangBanner(banner, a, rx, rz, 13.4)
  }
  for (let i = 0; i < 64; i++) {
    const a0 = (i / 64) * TAU
    const a1 = ((i + 1) / 64) * TAU
    const p0 = ellipseXZ(a0, rx - 0.2, rz - 0.3)
    const p1 = ellipseXZ(a1, rx - 0.2, rz - 0.3)
    rod(gold, p0[0], 17.95, p0[1], p1[0], 17.95, p1[1], 0.09, 0.09, 4)
  }
  return [named(stone, 'Stone', 0), named(timber, 'Timber', 1), named(banner, 'Banner', 2), named(gold, 'SpireGold', 3)]
}

function axes(dir, upHint) {
  let ax = dir[0]
  let ay = dir[1]
  let az = dir[2]
  const len = Math.hypot(ax, ay, az) || 1
  ax /= len
  ay /= len
  az /= len
  let sx = ay * upHint[2] - az * upHint[1]
  let sy = az * upHint[0] - ax * upHint[2]
  let sz = ax * upHint[1] - ay * upHint[0]
  const sl = Math.hypot(sx, sy, sz) || 1
  sx /= sl
  sy /= sl
  sz /= sl
  const ux = sy * az - sz * ay
  const uy = sz * ax - sx * az
  const uz = sx * ay - sy * ax
  return { ax, ay, az, sx, sy, sz, ux, uy, uz }
}

function glove(surf, side, origin, dir, up) {
  const b = axes(dir, up)
  const at = (x, y, z) => [
    origin[0] + b.ax * x + b.sx * y + b.ux * z,
    origin[1] + b.ay * x + b.sy * y + b.uy * z,
    origin[2] + b.az * x + b.sz * y + b.uz * z,
  ]
  const link = (a, c, r0, r1) => rod(surf, a[0], a[1], a[2], c[0], c[1], c[2], r0, r1, 8)
  link(at(-0.07, side * 0.004, 0.018), at(0.04, side * 0.002, 0.026), 0.046, 0.038)
  link(at(-0.1, 0, 0.01), at(-0.045, 0, 0.016), 0.05, 0.042)
  for (let f = 0; f < 4; f++) {
    const along = -0.018 + f * 0.02
    const spread = (f - 1.5) * 0.013
    const knuckle = at(along, spread, 0.042)
    const curl = at(along + 0.016, spread * 0.35, 0.012)
    const under = at(along + 0.018, spread * 0.12, -0.028)
    const tuck = at(along + 0.006, spread * 0.05, -0.018)
    link(knuckle, curl, 0.015, 0.013)
    link(curl, under, 0.013, 0.011)
    link(under, tuck, 0.011, 0.01)
  }
  link(at(-0.01, side * 0.038, 0.012), at(0.02, side * 0.048, 0.03), 0.016, 0.014)
  link(at(0.02, side * 0.048, 0.03), at(0.03, side * 0.012, 0.008), 0.014, 0.012)
}

function broom() {
  const wood = new Surf()
  const gold = new Surf()
  const leather = new Surf()
  const bristle = new Surf()
  const tail = [-0.681, -0.353, 0.341]
  const tip = [0.203, 0.221, -0.386]
  const axis = [tip[0] - tail[0], tip[1] - tail[1], tip[2] - tail[2]]
  const span = Math.hypot(axis[0], axis[1], axis[2]) || 1
  rod(wood, tail[0], tail[1], tail[2], tip[0] - axis[0] * 0.06, tip[1] - axis[1] * 0.06, tip[2] - axis[2] * 0.06, 0.011, 0.008, 12)
  const along = (t) => [tail[0] + axis[0] * t, tail[1] + axis[1] * t, tail[2] + axis[2] * t]
  const sleeve0 = along(0.93)
  const sleeve1 = tip
  rod(gold, sleeve0[0], sleeve0[1], sleeve0[2], sleeve1[0], sleeve1[1], sleeve1[2], 0.022, 0.02, 14)
  for (let i = 0; i < 6; i++) {
    const t = 0.94 + i * 0.01
    const p = along(t)
    const wobble = (i % 2 === 0 ? 1 : -1) * 0.012
    rod(
      gold,
      p[0],
      p[1] + wobble,
      p[2],
      p[0] + axis[0] * 0.012,
      p[1] - wobble,
      p[2] + axis[2] * 0.012,
      0.0035,
      0.0035,
      5,
    )
  }
  const up = [-0.02, 0.25, 0.35]
  glove(leather, 1, along(0.78), axis, up)
  glove(leather, -1, along(0.68), axis, up)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU
    const x = tail[0] + Math.cos(a) * 0.02
    const y = tail[1] + Math.sin(a) * 0.016
    rod(
      bristle,
      x,
      y,
      tail[2] - 0.02,
      x + Math.cos(a) * 0.08,
      y + Math.sin(a) * 0.05 - 0.02,
      tail[2] + 0.28,
      0.007,
      0.002,
      4,
    )
  }
  return [named(wood, 'Wood', 4), named(gold, 'Gold', 3), named(leather, 'Leather', 5), named(bristle, 'Bristle', 6)]
}

function hoop() {
  const gold = new Surf()
  torus(gold, 0, 0, 0, [0, 0, 1], 1, 0.045, 28, 8)
  torus(gold, 0, 0, 0, [0, 0, 1], 1.12, 0.018, 24, 6)
  return [named(gold, 'Hoop', 3)]
}

writeFileSync(join(root, 'colosseum.glb'), pack(colosseum()))
writeFileSync(join(root, 'broom.glb'), pack(broom()))
writeFileSync(join(root, 'hoop.glb'), pack(hoop()))
console.log('wrote glbs', root)
