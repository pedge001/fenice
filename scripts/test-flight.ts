import { createFlightState, FLIGHT, stepFlight, type FlightCmd } from '../src/game/flight.ts'

const still: FlightCmd = {
  stickX: 0,
  stickY: 0,
  lookYaw: 0,
  lookPitch: 0,
  lever: null,
  throttleNudge: 0,
  boost: false,
}

function run(seconds: number, mutate: (s: ReturnType<typeof createFlightState>) => void, cmd: FlightCmd = still): ReturnType<typeof createFlightState> {
  const state = createFlightState()
  mutate(state)
  const steps = Math.round(seconds / 0.016)
  for (let i = 0; i < steps; i++) stepFlight(state, cmd, 0.016)
  return state
}

let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL ${name} ${detail}`)
}

const cruise = run(1.5, (s) => {
  s.x = 0
  s.z = 0
  s.pitch = 0
  s.throttle = 0.8
  s.speed = 28
  s.y = 10
  s.vy = 0
})
check('cruise holds altitude', cruise.y > 8 && cruise.speed > 20, `y=${cruise.y.toFixed(2)} speed=${cruise.speed.toFixed(2)}`)

const sink = run(1.2, (s) => {
  s.pitch = 0
  s.throttle = 0
  s.speed = 20
  s.y = 12
  s.vy = 0
})
check('low throttle sinks', sink.y < 11.5, `y=${sink.y.toFixed(2)} speed=${sink.speed.toFixed(2)}`)

const walled = run(0.4, (s) => {
  s.x = 90
  s.z = 0
  s.speed = 10
  s.pitch = 0
})
check('ellipse bound holds', Math.abs(walled.x) <= FLIGHT.boundX + 0.01, `x=${walled.x.toFixed(2)}`)

const ceiling = run(0.2, (s) => {
  s.y = 90
  s.pitch = 0.4
  s.speed = 20
})
check('ceiling holds', ceiling.y <= FLIGHT.maxY + 0.01, `y=${ceiling.y.toFixed(2)}`)

const ground = run(0.05, (s) => {
  s.y = 0
  s.speed = 8
})
check('ground floor', ground.y >= FLIGHT.minY - 0.001, `y=${ground.y.toFixed(2)}`)

const stall = run(2.4, (s) => {
  s.y = FLIGHT.minY
  s.speed = 0
  s.throttle = 0
  s.pitch = 0
  s.vy = 0
})
check('stall soft-resets', stall.reset > 0 || stall.y > FLIGHT.minY + 2, `y=${stall.y.toFixed(2)} reset=${stall.reset.toFixed(2)}`)

const boosted = run(
  0.9,
  (s) => {
    s.x = 0
    s.z = 0
    s.throttle = 1
    s.speed = 30
    s.pitch = 0
    s.boost = 1
    s.y = 12
  },
  { ...still, boost: true },
)
check('boost exceeds cruise cap', boosted.speed > 40, `speed=${boosted.speed.toFixed(2)}`)

const pitched = run(3, (s) => {
  s.pitch = 0
}, { ...still, stickY: 1 })
check('pitch limit', pitched.pitch <= FLIGHT.pitchLimit + 0.001, `pitch=${pitched.pitch.toFixed(3)}`)

if (failed) {
  console.error(`${failed} flight checks failed`)
  process.exit(1)
}
console.log('flight checks passed')
