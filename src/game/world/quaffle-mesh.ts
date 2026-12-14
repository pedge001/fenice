import { Group, Mesh, type Material, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

function dress(root: Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) {
      if ('envMapIntensity' in mat && (mat as Material).name === 'FireGold') {
        ;(mat as Material & { envMapIntensity: number }).envMapIntensity = 1.35
      }
    }
  })
}

/** The carried ball. Authored at the gameplay radius in `public/assets/quaffle.glb`. */
export async function createQuaffleMesh(): Promise<Group> {
  const gltf = await new GLTFLoader().loadAsync('/assets/quaffle.glb')
  dress(gltf.scene)
  const ball = gltf.scene
  ball.name = 'quaffle'
  return ball
}
