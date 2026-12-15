import { FLIGHT, resetFlightTune, type FlightTune } from './flight'
import { getWorldScale, setWorldScale, WORLD_SCALE_DEFAULT, WORLD_SCALE_MAX, WORLD_SCALE_MIN } from './scale'

type NumericTune = { [K in keyof FlightTune]: FlightTune[K] extends number ? K : never }[keyof FlightTune]

function writeTune(key: NumericTune, value: number): void {
  FLIGHT[key] = value
}

const STORE = 'fenice-flight-tune'

const ROWS: { key: NumericTune; label: string; min: number; max: number; step: number }[] = [
  { key: 'cruise', label: 'Cruise', min: 8, max: 50, step: 0.25 },
  { key: 'maxSpeed', label: 'Max speed', min: 16, max: 80, step: 1 },
  { key: 'boostMax', label: 'Boost speed', min: 24, max: 110, step: 0.25 },
  { key: 'accel', label: 'Accel', min: 8, max: 120, step: 1 },
  { key: 'brake', label: 'Brake', min: 10, max: 160, step: 1 },
  { key: 'drag', label: 'Drag', min: 0, max: 40, step: 0.5 },
  { key: 'boostAccel', label: 'Boost accel', min: 10, max: 160, step: 1 },
  { key: 'boostDrain', label: 'Boost drain', min: 0.05, max: 1.2, step: 0.01 },
  { key: 'boostRegen', label: 'Boost regen', min: 0.02, max: 1, step: 0.01 },
  { key: 'boostFloor', label: 'Boost floor', min: 0.02, max: 0.5, step: 0.01 },
  { key: 'yawRate', label: 'Turn', min: 0.4, max: 4.5, step: 0.05 },
  { key: 'pitchRate', label: 'Pitch', min: 0.4, max: 4, step: 0.05 },
  { key: 'bankGain', label: 'Bank', min: 0, max: 1.2, step: 0.01 },
  { key: 'bankMax', label: 'Bank max', min: 0, max: 1.4, step: 0.01 },
  { key: 'lookSens', label: 'Mouse sens', min: 0.0008, max: 0.012, step: 0.0001 },
  { key: 'touchScale', label: 'Touch scale', min: 0.6, max: 2.4, step: 0.05 },
  { key: 'fov', label: 'FOV', min: 50, max: 110, step: 1 },
  { key: 'fovBoost', label: 'FOV boost', min: 0, max: 28, step: 1 },
  { key: 'sway', label: 'Sway', min: 0, max: 0.08, step: 0.001 },
  { key: 'stallSpeed', label: 'Stall', min: 0, max: 30, step: 0.5 },
  { key: 'sinkAccel', label: 'Sink', min: 0, max: 40, step: 0.5 },
  { key: 'driftSlip', label: 'Drift', min: 0, max: 0.4, step: 0.005 },
  { key: 'strafeMax', label: 'Slide', min: 0, max: 30, step: 0.5 },
  { key: 'liftMax', label: 'Lift', min: 0, max: 30, step: 0.5 },
]

export interface TunePanel {
  stats(info: { speed: number; yaw: number; pitch: number; roll: number; boost: number }): void
}

function loadSaved(): void {
  try {
    const raw = localStorage.getItem(STORE)
    if (!raw) return
    const saved = JSON.parse(raw) as Partial<FlightTune>
    for (const row of ROWS) {
      const value = saved[row.key]
      if (typeof value === 'number' && Number.isFinite(value)) writeTune(row.key, value)
    }
    if (typeof saved.invertY === 'boolean') FLIGHT.invertY = saved.invertY
    const scale = (saved as { worldScale?: unknown }).worldScale
    if (typeof scale === 'number' && Number.isFinite(scale)) setWorldScale(scale)
  } catch {
    localStorage.removeItem(STORE)
  }
}

function save(): void {
  const snap: Partial<FlightTune> & { worldScale: number } = { invertY: FLIGHT.invertY, worldScale: getWorldScale() }
  for (const row of ROWS) snap[row.key] = FLIGHT[row.key]
  localStorage.setItem(STORE, JSON.stringify(snap))
}

/** Mounts the flight tuner when the URL has `?tune=1`. Otherwise leaves the defaults alone. */
export function mountTune(): TunePanel | null {
  if (!new URLSearchParams(location.search).has('tune')) return null
  loadSaved()

  const root = document.createElement('aside')
  root.id = 'tune'
  root.setAttribute('aria-label', 'Flight tune')
  const title = document.createElement('p')
  title.className = 'tune-title'
  title.textContent = 'Flight tune'
  root.append(title)
  const note = document.createElement('p')
  note.className = 'tune-note'
  note.textContent = 'Live on this visit. A link without ?tune=1 uses the built-in defaults. World scale grows the stadium. The broom stays the same size.'
  root.append(note)

  const worldLabel = document.createElement('label')
  const worldName = document.createElement('span')
  worldName.textContent = 'World scale'
  const worldValue = document.createElement('span')
  worldValue.className = 'tune-value'
  const worldSlider = document.createElement('input')
  worldSlider.type = 'range'
  worldSlider.min = String(WORLD_SCALE_MIN)
  worldSlider.max = String(WORLD_SCALE_MAX)
  worldSlider.step = '0.05'
  worldSlider.value = String(getWorldScale())
  const showWorld = () => {
    worldValue.textContent = `${getWorldScale().toFixed(2)}×`
  }
  showWorld()
  worldSlider.addEventListener('input', () => {
    const next = Number(worldSlider.value)
    if (Number.isFinite(next)) setWorldScale(next)
    worldSlider.value = String(getWorldScale())
    showWorld()
    save()
  })
  worldLabel.append(worldName, worldValue, worldSlider)
  root.append(worldLabel)

  const fields = new Map<NumericTune, HTMLInputElement>()
  const readouts = new Map<NumericTune, HTMLElement>()

  for (const row of ROWS) {
    const label = document.createElement('label')
    const name = document.createElement('span')
    name.textContent = row.label
    const value = document.createElement('span')
    value.className = 'tune-value'
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.min = String(row.min)
    slider.max = String(row.max)
    slider.step = String(row.step)
    slider.value = String(FLIGHT[row.key])
    const show = () => {
      const n = FLIGHT[row.key] as number
      value.textContent = row.step < 0.01 ? n.toFixed(4) : row.step < 1 ? n.toFixed(2) : String(Math.round(n))
    }
    show()
    slider.addEventListener('input', () => {
      const next = Number(slider.value)
      if (Number.isFinite(next)) writeTune(row.key, next)
      show()
      save()
    })
    label.append(name, value, slider)
    root.append(label)
    fields.set(row.key, slider)
    readouts.set(row.key, value)
  }

  const invert = document.createElement('label')
  invert.className = 'tune-check'
  const invertBox = document.createElement('input')
  invertBox.type = 'checkbox'
  invertBox.checked = FLIGHT.invertY
  invertBox.addEventListener('change', () => {
    FLIGHT.invertY = invertBox.checked
    save()
  })
  const invertName = document.createElement('span')
  invertName.textContent = 'Invert Y'
  invert.append(invertBox, invertName)
  root.append(invert)

  const stats = document.createElement('p')
  stats.className = 'tune-stats'
  stats.textContent = 'speed —'
  root.append(stats)

  const reset = document.createElement('button')
  reset.type = 'button'
  reset.className = 'tune-reset'
  reset.textContent = 'Reset defaults'
  reset.addEventListener('click', () => {
    resetFlightTune()
    setWorldScale(WORLD_SCALE_DEFAULT)
    worldSlider.value = String(getWorldScale())
    showWorld()
    localStorage.removeItem(STORE)
    for (const row of ROWS) {
      const slider = fields.get(row.key)
      const readout = readouts.get(row.key)
      if (!slider || !readout) continue
      slider.value = String(FLIGHT[row.key])
      const n = FLIGHT[row.key] as number
      readout.textContent = row.step < 0.01 ? n.toFixed(4) : row.step < 1 ? n.toFixed(2) : String(Math.round(n))
    }
    invertBox.checked = FLIGHT.invertY
  })
  root.append(reset)
  document.body.append(root)

  return {
    stats(info) {
      stats.textContent = `${Math.round(info.speed)} m/s  yaw ${info.yaw.toFixed(2)}  pitch ${info.pitch.toFixed(2)}  bank ${info.roll.toFixed(2)}  boost ${Math.round(info.boost * 100)}%`
    },
  }
}
