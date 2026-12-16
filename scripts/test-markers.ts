import { goalBearing, BALL_BOX, BALL_GAP, CUE_BOX, offscreenBallCues, passTarget, placeScreenCue, type BallSpot } from '../src/game/markers.ts'
import { teammateSeat } from '../src/game/match-plan.ts'

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

check('Ember attacks north', goalBearing({ x: 0, z: 0, yaw: 0 }, -1, 266) === 'Rings ahead')
check('Indigo attacks south', goalBearing({ x: 0, z: 0, yaw: Math.PI }, 1, 266) === 'Rings ahead')
check('overshooting prompts re-entry', goalBearing({ x: 0, z: -280, yaw: 0 }, -1, 266).startsWith('Re-enter'))
const desktop = CUE_BOX.desktop
const phone = CUE_BOX.phone

check('phone cue stays above the touch deck', phone.maxY <= 0.5 && phone.maxY > phone.minY)
check('desktop cue leaves room for the score', desktop.minY > 0.08 && desktop.maxX < 0.96)

const center = placeScreenCue(0, 0, true, desktop)
check('a flyer at the center stays on screen', center.inView && Math.abs(center.x - 0.5) < 1e-9 && Math.abs(center.y - 0.5) < 1e-9)
check('an on-screen ring does not rotate', center.angle === 0)

const right = placeScreenCue(3, 0, true, desktop)
check('a flyer off the right edge clamps to the box', !right.inView && Math.abs(right.x - desktop.maxX) < 1e-6 && Math.abs(right.y - 0.5) < 1e-6, `x=${right.x} y=${right.y}`)
check('the right-edge arrow points right', Math.abs(right.angle - Math.PI / 2) < 1e-6, `angle=${right.angle}`)

const above = placeScreenCue(0, 4, true, desktop)
check('a flyer above the view clamps to the top', !above.inView && Math.abs(above.y - desktop.minY) < 1e-6 && Math.abs(above.x - 0.5) < 1e-6, `x=${above.x} y=${above.y}`)
check('the top-edge arrow points up', Math.abs(above.angle) < 1e-6, `angle=${above.angle}`)

const behind = placeScreenCue(0.8, 0, false, desktop)
check('a flyer behind the camera is an edge arrow', !behind.inView)
check('behind and to the right flips to the left edge', Math.abs(behind.x - desktop.minX) < 1e-6, `x=${behind.x}`)
check('that arrow points left', Math.abs(behind.angle + Math.PI / 2) < 1e-6, `angle=${behind.angle}`)

const low = placeScreenCue(0, -0.2, true, phone)
check(
  'a flyer low on a phone stays a ring, above the deck',
  low.inView && low.angle === 0 && Math.abs(low.y - phone.maxY) < 1e-6 && Math.abs(low.x - 0.5) < 1e-6,
  `x=${low.x} y=${low.y} inView=${low.inView}`,
)

const lost = placeScreenCue(Number.NaN, 0, true, phone)
check('a bad projection stays on the phone box', !lost.inView && lost.y === phone.maxY && lost.x >= phone.minX && lost.x <= phone.maxX)

for (const seat of [0, 1, 2, 3]) {
  const mate = passTarget(seat, seat)
  check(`seat ${seat} passes to its teammate`, mate === teammateSeat(seat) && mate !== seat && mate >= 0 && mate <= 3, `mate=${mate}`)
  check(`seat ${seat} does not pass a loose quaffle`, passTarget(seat, -1) === -1)
  check(`seat ${seat} does not pass someone else's quaffle`, passTarget(seat, teammateSeat(seat)) === -1)
}

check('there is no fifth seat to pass to', passTarget(4, 4) === -1 && passTarget(-1, -1) === -1)
check('ember teammates are seats 0 and 1', teammateSeat(0) === 1 && teammateSeat(1) === 0)
check('indigo teammates are seats 2 and 3', teammateSeat(2) === 3 && teammateSeat(3) === 2)

const ballDesktop = BALL_BOX.desktop
const ballPhone = BALL_BOX.phone
check('ball chips sit inside the teammate box', ballDesktop.minX > desktop.minX && ballDesktop.maxX < desktop.maxX && ballDesktop.minY > desktop.minY && ballDesktop.maxY < desktop.maxY)
check('phone ball chips stay above the touch deck', ballPhone.maxY <= 0.46 && ballPhone.maxY < phone.maxY)

function spot(id: string, kind: BallSpot['kind'], ndcX: number, ndcY: number, ahead: boolean): BallSpot {
  return { id, kind, ndcX, ndcY, ahead }
}

const visible = offscreenBallCues([spot('quaffle', 'quaffle', 0, 0, true)], ballDesktop, BALL_GAP.desktop, null)
check('a quaffle already on screen gets no chip', visible.length === 0)

const mixed = offscreenBallCues(
  [spot('quaffle', 'quaffle', 0, 0, true), spot('snitch', 'snitch', 3, 0, true)],
  ballDesktop,
  BALL_GAP.desktop,
  null,
)
check('only the off-screen ball is chipped', mixed.length === 1 && mixed[0].id === 'snitch' && mixed[0].label === 'Spark' && !Number.isNaN(mixed[0].angle), `n=${mixed.length} label=${mixed[0]?.label}`)

const quaffle = offscreenBallCues([spot('quaffle', 'quaffle', 3, 0, true)], ballDesktop, BALL_GAP.desktop, null)
check(
  'an off-screen quaffle sits on the right edge',
  quaffle.length === 1 && quaffle[0].label === 'Ball' && Math.abs(quaffle[0].x - ballDesktop.maxX) < 1e-6 && Math.abs(quaffle[0].angle - Math.PI / 2) < 1e-6,
  `x=${quaffle[0]?.x} angle=${quaffle[0]?.angle}`,
)

const snitchBehind = offscreenBallCues([spot('snitch', 'snitch', 0, 0, false)], ballDesktop, BALL_GAP.desktop, null)
check('a snitch behind the camera still gets a chip', snitchBehind.length === 1 && snitchBehind[0].label === 'Spark' && snitchBehind[0].y <= ballDesktop.maxY)

const lowPhone = offscreenBallCues([spot('quaffle', 'quaffle', 0, -0.2, true)], ballPhone, BALL_GAP.phone, null)
check('a quaffle low on a phone screen is not given a second mark', lowPhone.length === 0)

const reserved = { x: ballDesktop.maxX, y: 0.5 }
const aside = offscreenBallCues([spot('quaffle', 'quaffle', 3, 0, true)], ballDesktop, BALL_GAP.desktop, reserved)
const asideGapY = Math.abs((aside[0]?.y ?? 0) - reserved.y)
check(
  'a ball chip steps off the teammate cue',
  aside.length === 1 && (asideGapY >= BALL_GAP.desktop.y - 1e-6 || Math.abs((aside[0]?.x ?? 0) - reserved.x) >= BALL_GAP.desktop.x - 1e-6),
  `x=${aside[0]?.x} y=${aside[0]?.y}`,
)
check('stepping aside keeps the quaffle aim', aside[0]?.label === 'Ball' && Math.abs((aside[0]?.angle ?? 0) - Math.PI / 2) < 1e-6)

const irons = offscreenBallCues(
  [spot('iron-0', 'iron', 3, 0, true), spot('iron-1', 'iron', 3, 0, true)],
  ballDesktop,
  BALL_GAP.desktop,
  null,
)
const ironSep = irons.length === 2 ? Math.hypot(irons[0].x - irons[1].x, irons[0].y - irons[1].y) : 0
check(
  'each off-screen iron ball gets its own chip',
  irons.length === 2 && irons[0].id === 'iron-0' && irons[1].id === 'iron-1' && irons[0].label === 'Iron' && irons[1].label === 'Iron' && ironSep >= BALL_GAP.desktop.y - 1e-6,
  `n=${irons.length} sep=${ironSep}`,
)

const phoneIrons = offscreenBallCues(
  [
    spot('quaffle', 'quaffle', -3, 0, true),
    spot('snitch', 'snitch', 3, 0, true),
    spot('iron-0', 'iron', 0, 4, true),
    spot('iron-1', 'iron', 0, -4, true),
  ],
  ballPhone,
  BALL_GAP.phone,
  null,
)
const phoneInside = phoneIrons.every((cue) => cue.x >= ballPhone.minX - 1e-6 && cue.x <= ballPhone.maxX + 1e-6 && cue.y >= ballPhone.minY - 1e-6 && cue.y <= ballPhone.maxY + 1e-6)
const phoneIds = phoneIrons.map((cue) => cue.id).join(',')
check(
  'phone shows quaffle, snitch, and both iron balls inside the deck inset',
  phoneIrons.length === 4 && phoneInside && phoneIds === 'quaffle,snitch,iron-0,iron-1',
  `ids=${phoneIds} inside=${phoneInside}`,
)

const phonePair = offscreenBallCues(
  [spot('iron-0', 'iron', 3, 0, true), spot('iron-1', 'iron', 3, 0, true)],
  ballPhone,
  BALL_GAP.phone,
  null,
)
const phoneNx = phonePair.length === 2 ? Math.abs(phonePair[0].x - phonePair[1].x) / BALL_GAP.phone.x : 0
const phoneNy = phonePair.length === 2 ? Math.abs(phonePair[0].y - phonePair[1].y) / BALL_GAP.phone.y : 0
check(
  'phone iron chips keep a label-width gap',
  phonePair.length === 2 && phoneNx * phoneNx + phoneNy * phoneNy >= 1 - 1e-6,
  `sep=${phoneNx.toFixed(2)},${phoneNy.toFixed(2)}`,
)

if (failed) {
  console.error(`${failed} marker checks failed`)
  process.exit(1)
}
console.log('marker checks passed')
