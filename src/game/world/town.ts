import { Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, BufferGeometry, CylinderGeometry } from 'three'
import { hash2 } from '../math'
import { terrainHeight } from './height'
import { GEO, placed, unite } from './geom'
import type { Quality } from '../quality'

/** Broken rooflines follow the far lake shore, outside the playable volume. */
export function createTown(quality: Quality) {
  const town = new Group()
  town.name = 'lake-district'
  const walls: BufferGeometry[] = [],
    roofs: BufferGeometry[] = [],
    lights: BufferGeometry[] = []
  const rows = quality.tier === 'low' ? 2 : 4
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < 44; i++) {
      const n = 44 * j + i
      const x = (i - 21.5) * 5.7 + hash2(n, 16) * 4
      const z = -228 - j * 9 + Math.abs(x) * 0.28 + hash2(n, 5) * 5
      const y = Math.max(0, terrainHeight(x, z)) + j * 1.35
      const w = 3 + hash2(n, 1) * 3
      const bell = hash2(n, 40) > 0.928
      const h = 2 + hash2(n, 2) * 4 + j * .85 + (bell ? 7 : 0)
      const angle = (hash2(n, 3) - 0.5) * 0.4
      walls.push(placed(GEO.box, x, (h + y - 5) * 0.5, z, angle, w, h + y + 5, w))
      const roofH = bell ? 5 : .8 + hash2(n, 9) * 1.3
      roofs.push(
        new CylinderGeometry(0.05, w * 0.81, roofH, 4).rotateY(angle + Math.PI / 4).translate(x, y + h + roofH / 2, z),
      )
      if (bell) roofs.push(placed(GEO.box, x, y + h + roofH, z, 0, 0.13, 3, 0.13))
      for (let k = -1; k < 2; k++) {
        if (hash2(n + 6, k + 1) > 0.67) continue
        const dx = k * w * 0.27,
          dz = w * 0.51
        lights.push(
          placed(
            GEO.box,
            x + dx * Math.cos(angle) + dz * Math.sin(angle),
            y + h - 1.65,
            z + dz * Math.cos(angle) - dx * Math.sin(angle),
            angle,
            0.52,
            1.05,
            0.14,
          ),
        )
      }
    }
  }
  town.add(
    new Mesh(unite(walls)!, new MeshStandardMaterial({ color: '#60443c' })),
    new Mesh(unite(roofs)!, new MeshStandardMaterial({ color: '#241f2a' })),
    new Mesh(unite(lights)!, new MeshBasicMaterial({ color: '#ffcf87' })),
  )
  return town
}
