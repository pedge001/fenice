/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface Navigator {
  deviceMemory?: number
}

interface Window {
  __fenice?: { ready: boolean; tier: string }
}
