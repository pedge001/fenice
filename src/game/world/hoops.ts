import { Group, Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HOOP_LAYOUT, HOOP_MESH, hoopPostTop } from '../hoop-marks.ts'

function dress(root: Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) tune(mat)
  })
}

function tune(mat: Material): void {
  if (!(mat instanceof MeshStandardMaterial)) return
  if (mat.name === 'Sandstone') {
    mat.color.set('#ffca73')
    mat.metalness = 0.53
    mat.envMapIntensity = 1.45
    mat.roughness = 0.32
  } else if (mat.name === 'FireGold') {
    mat.emissive.set('#ff981c')
    mat.emissiveIntensity = 0.18
    mat.roughness = 0.58
    mat.metalness = 0.8
    mat.envMapIntensity = 2.1
  }
}

function take(root: Object3D, name: string): Object3D {
  const found = root.getObjectByName(name)
  if (!found) throw new Error(`Hoop model is missing ${name}`)
  return found
}

/** Six hoop posts. The meshes are the Blender glTF, placed on the scoring marks. */
export async function createHoops(): Promise<Group> {
  const gltf = await new GLTFLoader().loadAsync('/assets/hoop.glb')
  dress(gltf.scene)
  const ring = take(gltf.scene, 'Ring')
  const base = take(gltf.scene, 'Base')
  const shaft = take(gltf.scene, 'Shaft')
  const capital = take(gltf.scene, 'Capital')
  const group = new Group()
  group.name = 'hoops'
  for (const hoop of HOOP_LAYOUT) {
    const top = hoopPostTop(hoop) + 0.05
    const shaftH = Math.max(0.8, top - HOOP_MESH.baseH - HOOP_MESH.capitalH)
    const pieces: Array<[Object3D, number, number, number, number]> = [
      [ring, hoop.x, hoop.y, hoop.z, hoop.r],
      [base, hoop.x, 0, hoop.z, 1],
      [shaft, hoop.x, HOOP_MESH.baseH, hoop.z, 1],
      [capital, hoop.x, HOOP_MESH.baseH + shaftH, hoop.z, 1],
    ]
    for (const [source, x, y, z, scale] of pieces) {
      const mesh = source.clone(true)
      mesh.position.set(x, y, z)
      if (source === ring) mesh.scale.setScalar(scale)
      if (source === shaft) mesh.scale.set(1, shaftH / HOOP_MESH.shaftUnit, 1)
      group.add(mesh)
    }
  }
  return group
}
