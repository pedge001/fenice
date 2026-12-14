/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface Navigator {
  deviceMemory?: number
}

interface Window {
  __fenice?: {
    ready: boolean
    tier: string
    score?: number
    carried?: boolean
    x?: number
    y?: number
    z?: number
    yaw?: number
    speed?: number
  }
  __fenicePlace?: (pose: {
    x: number
    y: number
    z: number
    yaw: number
    pitch?: number
    speed?: number
    carried?: boolean
    ball?: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number }
  }) => void
}
