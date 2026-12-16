import { BufferGeometry, TorusGeometry } from 'three'
import { ARENA, STAND, ellipsePoint, standTop } from '../arena'
import { GEO, placed } from './geom'

/** Batch the masonry with the stadium. Each bay spans an ellipse chord. */
export function gallery(stone: BufferGeometry[], gold: BufferGeometry[], fire: BufferGeometry[], tiers: number) {
  const arch = new TorusGeometry(1, 0.17, 6, 16, Math.PI)
  const rim = new TorusGeometry(1, 0.044, 5, 16, Math.PI)
  const balcony = Math.floor(tiers / 2) - 1
  const levels = [
    { offset: -0.38, count: 84, base: 0, height: ARENA.wallH },
    { offset: STAND.inset + tiers * STAND.tread, count: 80, base: standTop(tiers), height: 5.3 },
  ]
  if (tiers >= 6) {
    levels.push({
      offset: STAND.inset + (balcony + .45) * STAND.tread,
      count: 72, base: standTop(balcony + 1), height: STAND.rise * 2,
    })
  }
  for (const { offset, count, base, height } of levels) {
    const rx = ARENA.wallRx + offset
    const rz = ARENA.wallRz + offset
    const spring = base + height * 0.55
    const pillars = new Set<number>()
    for (let i = 0; i < count; i++) {
      const a = ellipsePoint(rx, rz, (i * 2 * Math.PI) / count)
      const b = ellipsePoint(rx, rz, ((i + 1) * 2 * Math.PI) / count)
      const x = (a.x + b.x) / 2,
        z = (a.z + b.z) / 2
      if (Math.abs(x) < 17.5 && Math.abs(z) > 49) continue
      const w = Math.hypot(a.x - b.x, a.z - b.z)
      const angle = Math.atan2(a.z - b.z, b.x - a.x)
      const h = height * 0.55
      for (const p of [a, b]) {
        const index = p === a ? i : (i + 1) % count
        if (pillars.has(index)) continue
        pillars.add(index)
        gold.push(placed(GEO.box, p.x, spring - 0.22, p.z, angle, 0.68, 0.12, 0.85))
        stone.push(placed(GEO.box, p.x, spring + 0.2, p.z, angle, 0.96, 0.12, 1.05))
        stone.push(placed(GEO.box, p.x, base + h / 2, p.z, angle, 0.54, h, 0.73))
        stone.push(placed(GEO.box, p.x, spring, p.z, angle, 0.78, 0.32, 0.92))
        stone.push(placed(GEO.box, p.x, base + 0.22, p.z, angle, 0.86, 0.44, 0.94))
      }
      stone.push(placed(GEO.box, x, spring + height * 0.35, z, angle, 0.46, 0.66, 1.04))
      gold.push(placed(GEO.box, x, spring + height * 0.33, z, angle, 0.23, 0.31, 1.08))
      stone.push(placed(arch, x, spring, z, angle, w * 0.47, height * 0.36, 2.2))
      gold.push(placed(rim, x, spring, z, angle, w * 0.415, height * 0.32, 6.3))
      stone.push(placed(GEO.box, x, base + height - 0.18, z, angle, w + 0.14, 0.63, 0.91))
      stone.push(placed(GEO.box, x, base + height + 0.25, z, angle, w + 0.16, 0.24, 1.18))
      gold.push(placed(GEO.box, x, base + height + 0.06, z, angle, w + 0.15, 0.105, 1.22))
      if (i % 2 === 0) {
        stone.push(placed(GEO.cyl, a.x, base + height + 0.64, a.z, 0, 0.62, 0.64, 0.62))
        gold.push(placed(GEO.cyl, a.x, base + height + 0.98, a.z, 0, 0.78, 0.14, 0.78))
        fire.push(placed(GEO.cone, a.x, base + height + 1.37, a.z, 0, 0.49, 0.73, 0.49))
      }
    }
  }
  arch.dispose()
  rim.dispose()
}
