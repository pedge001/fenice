import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist')
const port = Number(process.env.PORT) || 3000

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}

function send(res, filePath, cache) {
  const ext = extname(filePath)
  res.writeHead(200, {
    'content-type': types[ext] ?? 'application/octet-stream',
    'cache-control': cache,
  })
  createReadStream(filePath).pipe(res)
}

// Slice 6 attaches a WebSocket upgrade to this same HTTP server.
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/health') {
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    })
    res.end(JSON.stringify({ ok: true, service: 'fenice' }))
    return
  }

  let pathname = decodeURIComponent(url.pathname)
  if (pathname.endsWith('/')) pathname += 'index.html'
  const file = normalize(join(root, pathname))
  if (!file.startsWith(root + sep) && file !== root) {
    res.writeHead(403).end('Forbidden')
    return
  }

  if (existsSync(file) && statSync(file).isFile()) {
    const hashed = file.includes(`${sep}assets${sep}`)
    const cache = extname(file) === '.html' || !hashed ? 'no-cache' : 'public, max-age=31536000, immutable'
    send(res, file, cache)
    return
  }

  const index = join(root, 'index.html')
  if (existsSync(index)) {
    send(res, index, 'no-cache')
    return
  }
  res.writeHead(404).end('Not found')
})

server.listen(port, () => {
  console.log(`Fenice listening on ${port}`)
})
