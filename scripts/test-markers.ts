import { CUE_BOX, passTarget, placeScreenCue } from '../src/game/markers.ts'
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

if (failed) {
  console.error(`${failed} marker checks failed`)
  process.exit(1)
}
console.log('marker checks passed')
