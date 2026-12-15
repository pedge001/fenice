import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three'
import { BLUDGER } from '../bludger'
import { SHAFT_ROTATION_X } from '../broom-axis'
import { clamp } from '../math'

/**
 * First-person bat. The head sits on local −Z so a swing crosses the nose.
 * Rest is cocked to the rider's right. The 0.20 s swing sweeps the 70° arc.
 */
export function createBat(): Group {
  const group = new Group()
  group.name = 'bat'
  const leather = new MeshStandardMaterial({
    color: '#6a341c',
    roughness: 0.62,
    metalness: 0.08,
  })
  const iron = new MeshStandardMaterial({
    color: '#2c2826',
    metalness: 0.9,
    roughness: 0.28,
    emissive: '#c2410c',
    emissiveIntensity: 0.22,
  })
  const ember = new MeshStandardMaterial({
    color: '#ffd7a1',
    emissive: '#ff6a2c',
    emissiveIntensity: 1.1,
    metalness: 0.35,
    roughness: 0.4,
  })
  const handle = new Mesh(new CylinderGeometry(0.016, 0.022, 0.62, 10), leather)
  handle.rotation.x = SHAFT_ROTATION_X
  handle.position.set(0, 0, -0.31)
  handle.castShadow = true
  group.add(handle)
  const grip = new Mesh(new TorusGeometry(0.028, 0.008, 6, 12), ember)
  grip.position.set(0, 0, -0.08)
  group.add(grip)
  const head = new Mesh(new CylinderGeometry(0.05, 0.062, 0.42, 12), iron)
  head.rotation.x = SHAFT_ROTATION_X
  head.position.set(0, -0.02, -0.86)
  head.castShadow = true
  group.add(head)
  const cap = new Mesh(new SphereGeometry(0.058, 12, 8), ember)
  cap.position.set(0, -0.03, -1.08)
  cap.castShadow = true
  group.add(cap)
  return group
}

export function batPose(swingTime: number): { x: number; y: number; z: number; rx: number; ry: number; rz: number } {
  const swinging = swingTime >= 0
  const u = swinging ? clamp(swingTime / BLUDGER.swingSeconds, 0, 1) : 0
  // The active window is the middle of the swing, so the head crosses the nose there.
  const arc = swinging ? (u - 0.45) * BLUDGER.arcRad : 0.62
  return {
    x: 0.18,
    y: 0.04,
    z: -0.12,
    rx: swinging ? 0.22 - Math.sin(Math.PI * u) * 0.18 : 0.48,
    ry: arc,
    rz: swinging ? -0.15 : 0.42,
  }
}
