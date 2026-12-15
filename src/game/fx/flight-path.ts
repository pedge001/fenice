import { AdditiveBlending, BufferAttribute, BufferGeometry, Line, LineBasicMaterial, Vector3 } from 'three'
import type { Vec } from '../quaffle'

/** Short, time-based afterimage. Never connect two positions across a goal reset. */
export class FlightPath {
  private readonly points = new Float32Array(18 * 3)
  private readonly position = new BufferAttribute(this.points, 3)
  private readonly last = new Vector3()
  private count = 0
  private age = 0
  private stationary = 0
  readonly line: Line<BufferGeometry, LineBasicMaterial>
  constructor() {
    const geo = new BufferGeometry()
    const colors = new Float32Array(this.points.length)
    for (let i = 0; i < 18; i++) {
      const alpha = (1 - i / 18) ** 2
      colors.set([alpha, alpha, alpha], 3 * i)
    }
    geo.setAttribute('position', this.position)
    geo.setAttribute('color', new BufferAttribute(colors, 3))
    this.line = new Line(
      geo,
      new LineBasicMaterial({
        color: 0xffb350,
        vertexColors: true,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    this.line.frustumCulled = false
    this.clear()
  }
  clear() {
    this.count = 0
    this.line.visible = false
  }
  step(dt: number, ball: Vec, pass: boolean) {
    this.age += dt
    if (this.age < 1 / 90) return
    const elapsed = this.age
    this.age = 0
    const dist = this.last.distanceToSquared(ball)
    if (dist > 100) this.clear()
    if (dist < 0.00001) {
      this.stationary += elapsed
      if (this.stationary > 0.13) this.clear()
      return
    }
    this.stationary = 0
    this.last.copy(ball)
    this.points.copyWithin(3, 0, this.points.length - 3)
    this.last.toArray(this.points)
    this.position.needsUpdate = true
    this.count = Math.min(18, this.count + 1)
    this.line.geometry.setDrawRange(0, this.count)
    this.line.material.color.set(pass ? 0xffdf84 : 0xff7629)
    this.line.visible = this.count > 1
  }
}
