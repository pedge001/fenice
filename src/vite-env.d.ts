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
    seat?: number
    carrier?: number
    blend?: number
    mateX?: number
    mateY?: number
    mateZ?: number
    swing?: number
    warn?: number
    flash?: number
    ballSpeed?: number
    ballX?: number
    ballY?: number
    ballZ?: number
    offscreen?: string[]
    role?: 'field' | 'seeker'
    matchOver?: boolean
    snitchX?: number
    snitchY?: number
    snitchZ?: number
    snitchLive?: boolean
  }
  __fenicePlace?: (pose: {
    x?: number
    y?: number
    z?: number
    yaw?: number
    pitch?: number
    speed?: number
    carried?: boolean
    reset?: boolean
    hold?: boolean
    seat?: number
    ball?: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number }
    role?: 'field' | 'seeker'
    snitch?: { x: number; y: number; z: number; yaw?: number; speed?: number; caught?: boolean }
    mate?: { x: number; y: number; z: number }
    tackle?: number
    mateCarried?: boolean
  }) => void
  __fenicePlayPass?: () => { seat: number; carrier: number; carried: boolean }
  __fenicePlayBat?: () => { swing: number; speed: number; struck: boolean }
  __fenicePlayKnock?: () => { speed: number; hit: boolean; flash: number }
}
