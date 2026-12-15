export type Tier = 'low' | 'medium' | 'high'

export interface Quality {
  tier: Tier
  pixelRatioCap: number
  antialias: boolean
  shadows: boolean
  shadowMapSize: number
  shadowSoft: boolean
  post: boolean
  ssao: boolean
  bloom: boolean
  cloudOctaves: number
  tiers: number
  segments: number
  seatSpacing: number
  crowd: boolean
  trees: number
  terrainSeg: number
  bristles: number
  embers: number
  feathers: number
  streaks: boolean
  beams: boolean
  bannerRows: number
  /** Phone and low tiers sample Basis KTX2 maps. High uses the JPEG set. */
  compressed: boolean
}

export function profileFor(tier: Tier): Quality {
  if (tier === 'high') {
    return {
      tier,
      pixelRatioCap: 1.75,
      antialias: false,
      shadows: true,
      shadowMapSize: 2048,
      shadowSoft: true,
      post: true,
      ssao: true,
      bloom: true,
      cloudOctaves: 5,
      tiers: 8,
      segments: 64,
      seatSpacing: 0.86,
      crowd: true,
      trees: 130,
      terrainSeg: 88,
      bristles: 52,
      embers: 72,
      feathers: 56,
      streaks: true,
      beams: true,
      bannerRows: 8,
      compressed: false,
    }
  }
  if (tier === 'medium') {
    return {
      tier,
      pixelRatioCap: 1.35,
      antialias: true,
      shadows: true,
      shadowMapSize: 1024,
      shadowSoft: false,
      post: false,
      ssao: false,
      bloom: false,
      cloudOctaves: 3,
      tiers: 6,
      segments: 48,
      seatSpacing: 1.08,
      crowd: true,
      trees: 64,
      terrainSeg: 56,
      bristles: 34,
      embers: 36,
      feathers: 24,
      streaks: true,
      beams: true,
      bannerRows: 5,
      compressed: true,
    }
  }
  return {
    tier,
    pixelRatioCap: 1,
    antialias: false,
    shadows: false,
    shadowMapSize: 512,
    shadowSoft: false,
    post: false,
    ssao: false,
    bloom: false,
    cloudOctaves: 2,
    tiers: 5,
    segments: 32,
    seatSpacing: 1.5,
    crowd: true,
    trees: 26,
    terrainSeg: 36,
    bristles: 20,
    embers: 16,
    feathers: 0,
    streaks: true,
    beams: false,
      bannerRows: 3,
      compressed: true,
    }
}

export function detectTier(search = typeof location === 'undefined' ? '' : location.search): Tier {
  const q = new URLSearchParams(search).get('quality')
  if (q === 'low' || q === 'medium' || q === 'high') return q
  const phone = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  const cores = typeof navigator === 'undefined' ? 8 : (navigator.hardwareConcurrency ?? 8)
  const mem = typeof navigator === 'undefined' ? 8 : (navigator.deviceMemory ?? 8)
  if (phone && cores <= 4 && mem <= 3) return 'low'
  if (phone) return 'medium'
  return 'high'
}

export function shotMode(search = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).has('shot')
}
