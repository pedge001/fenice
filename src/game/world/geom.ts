import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const unitBox = new BoxGeometry(1, 1, 1)
const unitCyl = new CylinderGeometry(0.5, 0.5, 1, 12, 1)
const unitCone = new ConeGeometry(0.5, 1, 8)

export function placed(
  source: BufferGeometry,
  x: number,
  y: number,
  z: number,
  rotY = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  extra?: Quaternion,
): BufferGeometry {
  const g = source.clone()
  const q = extra ?? new Quaternion().setFromEuler(new Euler(0, rotY, 0))
  g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(sx, sy, sz)))
  return g
}

export function span(
  source: BufferGeometry,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  thickness: number,
): BufferGeometry {
  const dir = new Vector3(x1 - x0, y1 - y0, z1 - z0)
  const len = dir.length() || 0.001
  dir.multiplyScalar(1 / len)
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir)
  return placed(source, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, thickness, len, thickness, q)
}

export function unite(parts: BufferGeometry[]): BufferGeometry | null {
  if (parts.length === 0) return null
  const merged = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  return merged
}

export const GEO = {
  box: unitBox,
  cyl: unitCyl,
  cone: unitCone,
  torus: (r: number, tube: number, arc = Math.PI * 2) => new TorusGeometry(r, tube, 10, 28, arc),
}
