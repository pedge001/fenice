import { createFlightState, stepFlight, type FlightCmd } from './flight.ts'
import { TICK_DT } from '../net/types.ts'

export interface Course {
  id: string
  name: string
  radius: number
  gates: [number, number, number][]
}
export const courses: Course[] = [
  {
    id: 'meadow',
    name: 'Meadow Run',
    radius: 6,
    gates: [
      [0, 7, 95],
      [3, 8, 50],
      [-4, 7, 5],
      [2, 9, -40],
      [-3, 7, -85],
      [0, 7, -130],
    ],
  },
  {
    id: 'spire',
    name: 'Spire Ascent',
    radius: 7,
    gates: [
      [0, 9, 95],
      [12, 15, 50],
      [-5, 28, 5],
      [-20, 38, -40],
      [0, 30, -85],
      [18, 20, -130],
    ],
  },
]
const limits = [5000, 5000, 1000, 1000, 1000, 1000, 1000, 1000, 1]
export function encode(c: FlightCmd) {
  return [
    c.lookYaw * 10000,
    c.lookPitch * 10000,
    c.yaw * 1000,
    c.pitch * 1000,
    c.thrust * 1000,
    c.brake * 1000,
    c.strafe * 1000,
    c.lift * 1000,
    +c.boost,
  ].map((n, i) => Math.max(-limits[i], Math.min(limits[i], Math.round(n))))
}
export const maxFrames = Math.round(90 / TICK_DT)
export class Run {
  readonly course: Course
  readonly state = { ...createFlightState(), x: 0, y: 7, z: 140, yaw: 0, pitch: 0 }
  readonly tape: number[][] = []
  readonly splits: number[] = []
  constructor(course: Course) {
    this.course = course
  }
  get finished() {
    return this.splits.length === this.course.gates.length
  }
  get time() {
    return this.finished ? this.splits[this.splits.length - 1] : Math.round(this.tape.length * TICK_DT * 1000)
  }
  step(frame: number[]) {
    if (this.finished || this.tape.length >= maxFrames) return false
    const [a, b, c, d, e, f, g, h, i] = frame
    const { x, y, z } = this.state
    stepFlight(
      this.state,
      {
        lookYaw: a / 10000,
        lookPitch: b / 10000,
        yaw: c / 1000,
        pitch: d / 1000,
        thrust: e / 1000,
        brake: f / 1000,
        strafe: g / 1000,
        lift: h / 1000,
        boost: !!i,
      },
      TICK_DT,
    )
    const [gx, gy, gz] = this.course.gates[this.splits.length]
    const t = (gz - z) / (this.state.z - z)
    if (
      t > 0 &&
      t <= 1 &&
      Math.hypot(x + (this.state.x - x) * t - gx, y + (this.state.y - y) * t - gy) <= this.course.radius
    ) {
      this.splits.push(Math.round((this.tape.length + t) * TICK_DT * 1000))
    }
    this.tape.push(frame)
    return true
  }
}
export function replay(course: Course, tape: unknown) {
  if (!Array.isArray(tape) || tape.length > maxFrames) return null
  const run = new Run(course)
  const poses = [{ ...run.state }]
  for (const frame of tape) {
    if (
      !Array.isArray(frame) ||
      frame.length !== limits.length ||
      frame.some((n, i) => !Number.isInteger(n) || Math.abs(n) > limits[i] || ([4, 5, 8].includes(i) && n < 0)) ||
      !run.step(frame)
    )
      return null
    poses.push({ ...run.state })
  }
  return run.finished ? { time: run.time, splits: run.splits, poses } : null
}
