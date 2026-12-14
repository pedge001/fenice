import { Vector3 } from 'three'

export const SUN_DIR = new Vector3(-0.42, 0.78, -0.46).normalize()
export const simTime = { value: 14 }
export const simCamera = { value: new Vector3() }

/** First-person broom and hands. Lit by a fill light, not the world sun, so they do not bloom out. */
export const VIEW_LAYER = 1
