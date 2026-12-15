import { createHash } from 'node:crypto'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64')
}

function encodeFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  const len = body.length
  let header
  if (len < 126) {
    header = Buffer.alloc(2)
    header[0] = 0x80 | opcode
    header[1] = len
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, body])
}

/**
 * Text WebSocket on an existing HTTP server. One path, no extra service.
 * Browser frames are masked. Server frames are not.
 */
export function attachWebSocket(server, path, onConnection) {
  server.on('upgrade', (req, socket) => {
    let pathname = '/'
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname
    } catch {
      socket.destroy()
      return
    }
    if (pathname !== path) {
      socket.destroy()
      return
    }
    const key = req.headers['sec-websocket-key']
    const upgrade = String(req.headers.upgrade ?? '')
    if (typeof key !== 'string' || !upgrade.toLowerCase().includes('websocket')) {
      socket.destroy()
      return
    }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n` +
        '\r\n',
    )
    socket.setNoDelay(true)
    const conn = new Conn(socket)
    onConnection(conn)
  })
}

class Conn {
  constructor(socket) {
    this.socket = socket
    this.buf = Buffer.alloc(0)
    this.frags = []
    this.closed = false
    this.onMessage = () => {}
    this.onClose = () => {}
    socket.on('data', (chunk) => {
      this.buf = Buffer.concat([this.buf, chunk])
      this.drain()
    })
    socket.on('close', () => this.finish())
    socket.on('error', () => {
      socket.destroy()
      this.finish()
    })
  }

  send(text) {
    if (this.closed || this.socket.destroyed) return
    this.socket.write(encodeFrame(0x1, text))
  }

  close() {
    if (this.closed) return
    this.closed = true
    if (!this.socket.destroyed) {
      try {
        this.socket.write(Buffer.from([0x88, 0x00]))
      } catch {
        /* already gone */
      }
      this.socket.end()
    }
    this.finish()
  }

  finish() {
    if (this.done) return
    this.done = true
    this.closed = true
    this.onClose()
  }

  pong(payload) {
    if (this.closed || this.socket.destroyed) return
    this.socket.write(encodeFrame(0x0a, payload))
  }

  drain() {
    for (;;) {
      if (this.buf.length < 2) return
      const b0 = this.buf[0]
      const b1 = this.buf[1]
      if ((b0 & 0x70) !== 0) {
        this.socket.destroy()
        this.finish()
        return
      }
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let len = b1 & 0x7f
      let offset = 2
      if (len === 126) {
        if (this.buf.length < 4) return
        len = this.buf.readUInt16BE(2)
        offset = 4
      } else if (len === 127) {
        if (this.buf.length < 10) return
        const big = this.buf.readBigUInt64BE(2)
        if (big > 1_048_576n) {
          this.socket.destroy()
          this.finish()
          return
        }
        len = Number(big)
        offset = 10
      }
      if (len > 65536) {
        this.socket.destroy()
        this.finish()
        return
      }
      const maskLen = masked ? 4 : 0
      if (this.buf.length < offset + maskLen + len) return
      const payload = Buffer.from(this.buf.subarray(offset + maskLen, offset + maskLen + len))
      if (masked) {
        const mask = this.buf.subarray(offset, offset + 4)
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      }
      this.buf = this.buf.subarray(offset + maskLen + len)
      if (!this.take(fin, opcode, payload)) return
    }
  }

  take(fin, opcode, payload) {
    if (opcode === 0x8) {
      this.close()
      return false
    }
    if (opcode === 0x9) {
      this.pong(payload)
      return true
    }
    if (opcode === 0xa) return true
    if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
      if (opcode !== 0x0) this.frags = [payload]
      else this.frags.push(payload)
      if (!fin) return true
      const text = Buffer.concat(this.frags).toString('utf8')
      this.frags = []
      this.onMessage(text)
      return true
    }
    return true
  }
}
