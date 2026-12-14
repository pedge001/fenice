import { ARENA, smoothstep } from '../arena'
import { fbm2 } from '../math'

/** World height of the hills outside the bowl. Flat inside the stadium, dug out at the lake. */
export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x / 1.12, z)
  let h = (fbm2(x * 0.006, z * 0.006) - 0.28) * 42
  h += (fbm2(x * 0.018, z * 0.018) - 0.5) * 10
  h += Math.abs(fbm2(x * 0.0035, z * 0.0035) - 0.45) * 55 * smoothstep(150, 320, r)
  h *= smoothstep(72, 150, r)
  const ld = Math.hypot((x - ARENA.lakeX) / ARENA.lakeRx, (z - ARENA.lakeZ) / ARENA.lakeRz)
  const lake = smoothstep(1.02, 0.4, ld)
  h = h * (1 - lake) + -2.4 * lake
  const approach = smoothstep(34, 8, Math.abs(x)) * smoothstep(-60, -120, z)
  h = h * (1 - approach) + -1.7 * approach
  h *= smoothstep(48, 88, r)
  return h
}
