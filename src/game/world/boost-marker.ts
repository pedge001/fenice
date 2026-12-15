import { Group, Mesh, MeshStandardMaterial, OctahedronGeometry, TorusGeometry } from 'three'

const ember = new MeshStandardMaterial({
  color: '#ffb15a',
  metalness: 0.4,
  roughness: 0.42,
  emissive: '#ff6a2c',
  emissiveIntensity: 0.7,
})

/** A small pitch marker. Same ember metal the iron balls already use. No light, no shadow. */
export function createBoostMarker(): Group {
  const group = new Group()
  group.name = 'boost-pad'
  const gem = new Mesh(new OctahedronGeometry(2.4, 0), ember)
  gem.castShadow = false
  gem.receiveShadow = false
  group.add(gem)
  const ring = new Mesh(new TorusGeometry(5.2, 0.22, 6, 20), ember)
  ring.rotation.x = Math.PI / 2
  ring.position.y = -2.4
  ring.castShadow = false
  ring.receiveShadow = false
  group.add(ring)
  return group
}
