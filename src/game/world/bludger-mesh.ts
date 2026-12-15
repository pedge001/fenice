import { Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three'
import { BLUDGER } from '../bludger'

/** Ember-iron ball. Procedural, rider-sized, not part of the scaled stadium group. */
export function createBludgerMesh(index: number): Group {
  const group = new Group()
  group.name = `ember-iron-${index}`
  const iron = new MeshStandardMaterial({
    color: '#3a332e',
    metalness: 0.88,
    roughness: 0.34,
    emissive: '#ff6a2c',
    emissiveIntensity: 0.28,
  })
  const ember = new MeshStandardMaterial({
    color: '#ffb15a',
    metalness: 0.4,
    roughness: 0.42,
    emissive: '#ff6a2c',
    emissiveIntensity: 0.85,
  })
  const ball = new Mesh(new SphereGeometry(BLUDGER.radius, 28, 18), iron)
  ball.name = 'shell'
  ball.castShadow = true
  ball.receiveShadow = true
  group.add(ball)
  const band = new Mesh(new TorusGeometry(BLUDGER.radius * 0.92, 0.02, 8, 28), ember)
  band.rotation.x = Math.PI / 2
  group.add(band)
  const seam = new Mesh(new TorusGeometry(BLUDGER.radius * 0.86, 0.01, 6, 24), ember)
  seam.rotation.y = Math.PI / 2
  group.add(seam)
  return group
}
