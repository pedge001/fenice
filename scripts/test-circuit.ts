import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createFeniceServer } from '../server/index.mjs'
import { Run, courses, encode, maxFrames, replay } from '../src/game/circuit.ts'
import { AdaptiveQuality } from '../src/game/render/adaptive.ts'

const idle = { yaw: 0, pitch: 0, lookYaw: 0, lookPitch: 0, thrust: 0, brake: 0, boost: false, strafe: 0, lift: 0 }
const cruise = new Run(courses[0])
const sprint = new Run(courses[0])
for (let i = 0; i < 305; i++) {
  cruise.step(encode(idle))
  sprint.step(encode({ ...idle, boost: true }))
}
assert.deepEqual(cruise.splits, [1667, 3333, 5000, 6667, 8333, 10000])
assert.ok(sprint.finished && sprint.time < cruise.time)
assert.deepEqual(replay(courses[0], sprint.tape)?.poses.at(-1), sprint.state)
assert.equal(replay(courses[1], cruise.tape), null)
assert.equal(replay(courses[0], cruise.tape.slice(1)), null)
assert.equal(replay(courses[0], [...cruise.tape, encode(idle)]), null)
assert.equal(replay(courses[0], Array(maxFrames + 1).fill(encode(idle))), null)
for (const bad of [
  null,
  [],
  {},
  [0, 0, 0, 0, -1, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 2],
  [0, 0, 2000, 0, 0, 0, 0, 0, 0],
]) {
  assert.equal(replay(courses[0], [bad, ...cruise.tape.slice(1)]), null)
}
const climb = new Run(courses[1])
for (let i = 0; i < 310 && !climb.finished; i++) {
  const { x, y, z } = climb.state
  const [gx, gy, gz] = climb.course.gates[climb.splits.length]
  const dt = Math.max(0.15, (z - gz) / 27)
  climb.step(encode({ ...idle, strafe: (gx - x) / dt / 16, lift: (gy - y) / dt / 15 }))
}
assert.equal(replay(courses[1], climb.tape)?.time, 10000)
console.log('ok  flight routes, ordered gates, replay validation and ghost poses')

const adaptive = new AdaptiveQuality()
const levels = []
for (const dt of [...Array(180).fill(0.04), ...Array(1300).fill(0.016)]) {
  const level = adaptive.sample(dt)
  if (level !== undefined) levels.push(level)
}
assert.deepEqual(levels, [1, 2, 3, 2, 1, 0])
console.log('ok  adaptive resolution degrades and recovers within bounds')

const folder = mkdtempSync(join(tmpdir(), 'fenice-'))
process.env.FENICE_BOARD_FILE = join(folder, 'test.local')
try {
  for (let pass = 0; pass < 2; pass++) {
    const server = createFeniceServer()
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const base = 'http://127.0.0.1:' + server.address().port + '/api/trials/'
      const post = (name: string, tape: unknown) =>
        fetch(base + 'meadow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, tape, time: 1 }),
        })
      if (!pass) {
        assert.equal((await post('<script>', cruise.tape)).status, 400)
        assert.equal((await post('Pilot', [])).status, 422)
        assert.equal((await post('Pilot', 'a'.repeat(150001))).status, 413)
        for (let i = 0; i < 11; i++) assert.equal((await post('Pilot' + i, cruise.tape)).status, 200)
        for (let i = 0; i < 2; i++) assert.equal((await post('Swift', sprint.tape)).status, 200)
      }
      const data = await (await fetch(base + 'meadow')).json()
      assert.equal(data.leaders.length, 10)
      assert.deepEqual(data.leaders[0], { name: 'Swift', time: sprint.time })
      assert.equal(data.leaders[1].time, 10000)
      assert.deepEqual(data.tape, sprint.tape)
      assert.deepEqual((await (await fetch(base + 'spire')).json()).leaders, [])
      assert.equal((await fetch(base + 'unknown')).status, 404)
    } finally {
      server.close()
    }
  }
} finally {
  rmSync(folder, { recursive: true, force: true })
}
console.log('ok  verified top ten, per-course persistence, invalid runs and duplicate submissions')
