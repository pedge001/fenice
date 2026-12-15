import assert from 'node:assert/strict'
import { BallTrack, contactStrength, PossessionCues } from '../src/game/feedback.ts'

function check(label: string, value: boolean) {
  assert.ok(value, label)
  console.log('ok ', label)
}

const events = new PossessionCues()
const observe = (t: number, carrier: number, seat: number, releases: number) =>
  events.observe(t, carrier, seat, releases, 'pass', true)
check('opponent possession is quiet', observe(0, 2, 0, 0) === null)
check('opponent release is quiet', observe(0.1, -1, 0, 1) === null)
check('cross-team catch is an interception', observe(0.3, 0, 0, 1) === 'intercept')
check('no repeat event for a held ball', observe(0.4, 0, 0, 1) === null)
check('pass cue on actual launch', observe(0.6, -1, 0, 2) === 'pass')
check('intercepted pass reported to passer', observe(1.1, 3, 0, 2) === 'lost')
events.reset()
check('fresh catch after reset', observe(2, 0, 0, 0) === 'catch')
check('hit drop is not a throw', observe(2.1, -1, 0, 0) === null)
observe(3, 0, 0, 0)
check('shot release is distinct', events.observe(3.2, -1, 0, 1, 'shot', true) === 'shot')
check('teammate catch', observe(3.6, 1, 1, 1) === 'catch')
const p = (z: number, x = 0) => ({ x, y: 0, z })
check('swept rider contact at high speed', contactStrength(p(-2), p(2), 0.04) > 0)
check('near miss stays quiet', contactStrength(p(-2, 1.4), p(2, 1.4), 0.04) === 0)
check('no reaction to a teleport', contactStrength(p(-50), p(50), 0.04) === 0)
check('separating riders stay quiet', contactStrength(p(0.3), p(0.6), 0.04) === 0)
const track = new BallTrack()
for (let i = 0; i < 600; i++) track.record(p(i * 0.1), i / 100)
track.score(p(60), 6)
check('recording bounded', track.clip.length <= 120 && track.clip.length >= 2)
track.record(p(0), 6)
check('respawn excluded from replay', track.clip.at(-1)?.z === 60)
track.record(p(91), 6.01)
track.score(p(92), 6.05)
check('teleport clears stale samples', track.clip.length === 2)
track.reset()
check('new match clears replay', track.clip.length === 0)
