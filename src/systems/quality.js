import { saveSnapshot } from './snapshot'

// post: 'none' = no post-processing, 'full' = bloom, AO, grading and SMAA
// msaa: the GPU's built-in edge smoothing (sharp textures; costs some GPU time). Only used with post 'none'.
// shadowEvery: redraw the sun's shadow map every N frames (2 = half the shadow cost)
// shadowRange: half size (m) of the area around the player that gets shadows
const TIERS = {
  low: {
    dpr: 0.75,
    shadows: false,
    shadowMap: 1024,
    shadowEvery: 1,
    shadowRange: 70,
    segments: 200,
    depthTex: 256,
    post: 'none',
    msaa: false,
    waves: false,
    trees: 3600,
    cars: 20,
    rocks: 220,
    clumps: 220,
    treeShadows: false,
    npcDist: 170,
    animalDist: 150,
    animals: 1,
    fireflies: 80,
  },
  medium: {
    dpr: 0.9,
    shadows: true,
    shadowMap: 1024,
    shadowEvery: 2,
    shadowRange: 55,
    segments: 260,
    depthTex: 320,
    post: 'none',
    msaa: true,
    waves: false,
    trees: 6000,
    cars: 34,
    rocks: 300,
    clumps: 320,
    treeShadows: false,
    npcDist: 240,
    animalDist: 200,
    animals: 1.5,
    fireflies: 140,
  },
  high: {
    dpr: 1.5,
    shadows: true,
    shadowMap: 2048,
    shadowEvery: 1,
    shadowRange: 70,
    segments: 400,
    depthTex: 512,
    post: 'full',
    msaa: false,
    waves: true,
    trees: 14000,
    cars: 60,
    rocks: 500,
    clumps: 700,
    treeShadows: true,
    npcDist: 400,
    animalDist: 300,
    animals: 2.5,
    fireflies: 260,
  },
}

const ORDER = ['low', 'medium', 'high']

function pickTier() {
  try {
    const q = new URLSearchParams(window.location.search).get('q')
    if (q && TIERS[q]) return q
    const saved = localStorage.getItem('aurelia-quality')
    if (saved && TIERS[saved]) return saved
  } catch {
    // ignore
  }
  return 'low'
}

export const TIER = pickTier()
export const QUALITY = TIERS[TIER]

export function cycleQuality() {
  const next = ORDER[(ORDER.indexOf(TIER) + 1) % ORDER.length]
  try {
    localStorage.setItem('aurelia-quality', next)
  } catch {
    // ignore
  }
  saveSnapshot() // remember where you are before the reload
  const url = new URL(window.location.href)
  url.searchParams.delete('q')
  window.location.replace(url.toString())
}