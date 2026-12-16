// Run once on freshly exported Blender files. No image tooling is needed on the server.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

function header(length, type) {
  const bytes = Buffer.alloc(8)
  bytes.writeUInt32LE(length, 0)
  bytes.write(type, 4)
  return bytes
}

for (const model of ['hoop', 'quaffle']) {
  const path = 'public/assets/' + model + '.glb'
  const input = readFileSync(path)
  const end = 20 + input.readUInt32LE(12)
  const doc = JSON.parse(input.subarray(20, end))
  if (doc.asset.extras?.packed) throw new Error('Export fresh models before packing')
  const data = input.subarray(end + 8)
  const images = new Map(doc.images.map(img => [img.bufferView, img]))
  const offsets = new Map()
  const parts = []
  let offset = 0
  for (const [i, view] of doc.bufferViews.entries()) {
    const start = view.byteOffset || 0
    let bytes = data.subarray(start, start + view.byteLength)
    const image = images.get(i)
    if (image) {
      const key = createHash('sha256').update(bytes).digest('hex')
      image.mimeType = 'image/jpeg'
      if (offsets.has(key)) {
        Object.assign(view, offsets.get(key))
        continue
      }
      // Keep normal and material channels at full chroma resolution.
      const dir = mkdtempSync(join(tmpdir(), 'fenice-'))
      const temp = join(dir, 'source')
      writeFileSync(temp, bytes)
      try {
        bytes = execFileSync('convert', [temp, '-resize', '512x512>', '-strip',
          '-sampling-factor', '4:4:4', '-quality', '90', 'jpeg:-'])
      } finally {
        unlinkSync(temp)
        rmdirSync(dir)
      }
      offsets.set(key, { byteOffset: offset, byteLength: bytes.length })
    }
    view.byteOffset = offset
    view.byteLength = bytes.length
    const padding = (4 - bytes.length % 4) % 4
    parts.push(bytes, Buffer.alloc(padding))
    offset += bytes.length + padding
  }
  doc.asset.extras = { ...doc.asset.extras, packed: true }
  doc.buffers[0].byteLength = offset
  const json = Buffer.from(JSON.stringify(doc))
  const payload = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)])
  const out = Buffer.concat([input.subarray(0, 12), header(payload.length, 'JSON'), payload, header(offset, 'BIN'), ...parts])
  out.writeUInt32LE(out.length, 8)
  writeFileSync(path, out)
  console.log(model, input.length, out.length)
}
