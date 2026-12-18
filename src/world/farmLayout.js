import { getHeight, LAKES } from './heightmap'
import { BARN, WINDMILL, CABIN, findSite, pathDistance } from './landmarks'

// ================= Calibration (tune by eye) =================

// Size of each model: h = height, w = widest side (metres). align = turn the long side along x.
export const FIT = {
  Barn: { w: 13 },
  BigBarn: { w: 18 },
  SmallBarn: { w: 9 },
  OpenBarn: { w: 10 },
  Silo: { h: 12 },
  Silo_House: { h: 11 },
  WaterTower: { h: 11 },
  ChickenCoop: { w: 3.2 },
  Well: { h: 1.8 },
  Windmill: { h: 14 },
  TowerWindmill: { h: 13 },
  Fence: { w: 3, align: true },
  Fence2: { w: 3, align: true },
  Sheep: { w: 1.3 },
  Pig: { w: 1.2 },
  Llama: { h: 1.9 },
}

// Extra turn per model in quarter turns (0-3). Use it if a building's doors face away from the yard.
export const MODEL_TURN = {
  Barn: 0,
  BigBarn: 0,
  SmallBarn: 0,
  OpenBarn: 0,
  Silo_House: 0,
  ChickenCoop: 0,
  WaterTower: 0,
}

// Set to 1 if the main barn's big doors face away from the city
export const BARN_FLIP = 0

// Length of one fence piece (must match FIT.Fence.w / FIT.Fence2.w)
export const FENCE_LEN = 3

// How many smaller farmsteads to scatter over the countryside (max 8)
export const SMALL_FARM_COUNT = 5

// A farmstead site must be this flat: max height difference (m) within its radius
const FLAT_TOL = 3.2

// ==============================================================

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const faceOrigin = (x, z) => Math.atan2(-x, -z)

// ---------- Farmstead templates ----------
// Coordinates are local: lx = sideways, lz = towards the front (the yard faces the city).
// parts: [model, lx, lz, quarter turns]
// pens: centre (cx, cz), nx/nz = fence pieces per side, gate = side with an opening
//       ('front' | 'back' | 'left' | 'right'), animals = [[model, count], ...]
// fields: centre (lx, lz), hw/hd = half width/depth, crop = 'wheat' | 'corn'
const MAIN = {
  r: 52,
  parts: [
    ['Barn', 0, 0, 2 * BARN_FLIP],
    ['Silo', -10, -3, 0],
    ['Silo_House', -19, -2, 0],
    ['ChickenCoop', -14, 12, 0],
    ['Well', 13, 6, 0],
    ['WaterTower', 12, -9, 0],
    ['BigBarn', 27, -3, 0],
    ['OpenBarn', -25, 17, 0],
  ],
  pens: [
    { fence: 'Fence', cx: 0, cz: 17, nx: 6, nz: 4, gate: 'back', animals: [['Sheep', 5], ['Pig', 3]] },
    { fence: 'Fence2', cx: 27, cz: 16, nx: 6, nz: 4, gate: 'left', animals: [['Llama', 3]] },
  ],
  fields: [
    { lx: -14, lz: -32, hw: 11, hd: 8, crop: 'wheat' },
    { lx: 14, lz: -32, hw: 11, hd: 8, crop: 'corn' },
  ],
}

const SMALL = [
  {
    // Homestead
    r: 30,
    parts: [
      ['SmallBarn', 0, 0, 0],
      ['Silo', -7.5, -2, 0],
      ['Well', 6, 6, 0],
      ['ChickenCoop', -6, 7, 0],
    ],
    pens: [{ fence: 'Fence', cx: 0, cz: 14, nx: 4, nz: 2, gate: 'back', animals: [['Sheep', 3]] }],
    fields: [{ lx: 0, lz: -17, hw: 10, hd: 6, crop: 'wheat' }],
  },
  {
    // Llama ranch
    r: 32,
    parts: [
      ['Barn', 0, 0, 0],
      ['Silo_House', -11, 0, 0],
      ['WaterTower', 9, -7, 0],
    ],
    pens: [{ fence: 'Fence2', cx: 14, cz: 10, nx: 4, nz: 3, gate: 'left', animals: [['Llama', 3]] }],
    fields: [{ lx: -4, lz: -18, hw: 9, hd: 6, crop: 'corn' }],
  },
  {
    // Mill farm
    r: 30,
    parts: [
      ['OpenBarn', 0, 0, 0],
      ['TowerWindmill', -11, 3, 0],
      ['Well', 5, 7, 0],
    ],
    pens: [{ fence: 'Fence', cx: -1, cz: 14, nx: 4, nz: 2, gate: 'back', animals: [['Pig', 3]] }],
    fields: [{ lx: 6, lz: -16, hw: 10, hd: 6, crop: 'wheat' }],
  },
  {
    // Big farm
    r: 34,
    parts: [
      ['BigBarn', 0, 0, 0],
      ['Silo', -10, -3, 0],
      ['Silo', -10, 3, 0],
      ['ChickenCoop', 11, 9, 0],
    ],
    pens: [
      { fence: 'Fence', cx: -2, cz: 15, nx: 5, nz: 2, gate: 'back', animals: [['Sheep', 2], ['Pig', 2]] },
    ],
    fields: [{ lx: 0, lz: -20, hw: 11, hd: 6, crop: 'corn' }],
  },
]

// Where the smaller farmsteads should roughly go (searched outward from each point)
const SMALL_TARGETS = [
  [-650, -40],
  [-430, 470],
  [-90, 560],
  [-700, 330],
  [-610, -300],
  [120, 480],
  [-250, 620],
  [-760, 120],
  [-440, -170],
  [-440, -20],
  [230, 400],
]

// ---------- Outputs ----------
// FARMSTEADS: { x, z, rotY, r } (r = keep trees and rocks out of this radius)
// FARM_ITEMS: { name, x, z, ry, farm, kind: 'building' | 'fence' | 'animal' }
// FARM_FIELDS: { x, z, rotY, hw, hd, crop }
export const FARMSTEADS = []
export const FARM_ITEMS = []
export const FARM_FIELDS = []

function flatEnough(x, z, h0, r) {
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2
    for (const f of [0.5, 1]) {
      const h = getHeight(x + Math.cos(a) * r * f, z + Math.sin(a) * r * f)
      if (h < 2.6 || Math.abs(h - h0) > FLAT_TOL) return false
    }
  }
  return true
}

function addFarm(tpl, x, z, rotY, mirror, seed) {
  const farm = FARMSTEADS.length
  FARMSTEADS.push({ x, z, rotY, r: tpl.r })
  const c = Math.cos(rotY)
  const s = Math.sin(rotY)
  const m = mirror ? -1 : 1
  const W = (lx, lz) => ({ x: x + lx * m * c + lz * s, z: z - lx * m * s + lz * c })
  const rand = mulberry32(seed)

  for (const [name, lx, lz, turn] of tpl.parts) {
    FARM_ITEMS.push({ name, ...W(lx, lz), ry: rotY + turn * (Math.PI / 2), farm, kind: 'building' })
  }

  for (const p of tpl.pens) {
    const w = p.nx * FENCE_LEN
    const d = p.nz * FENCE_LEN
    const x0 = p.cx - w / 2
    const z0 = p.cz - d / 2
    const gate = p.gate // in template coordinates; mirroring moves it along with the pen
    const gateX = Math.floor(p.nx / 2)
    const gateZ = Math.floor(p.nz / 2)
    for (let i = 0; i < p.nx; i++) {
      const lx = x0 + FENCE_LEN * (i + 0.5)
      if (!(gate === 'back' && i === gateX)) FARM_ITEMS.push({ name: p.fence, ...W(lx, z0), ry: rotY, farm, kind: 'fence' })
      if (!(gate === 'front' && i === gateX)) FARM_ITEMS.push({ name: p.fence, ...W(lx, z0 + d), ry: rotY, farm, kind: 'fence' })
    }
    for (let i = 0; i < p.nz; i++) {
      const lz = z0 + FENCE_LEN * (i + 0.5)
      const ry = rotY + Math.PI / 2
      const leftOpen = gate === 'left' && i === gateZ
      const rightOpen = gate === 'right' && i === gateZ
      if (!leftOpen) FARM_ITEMS.push({ name: p.fence, ...W(x0, lz), ry, farm, kind: 'fence' })
      if (!rightOpen) FARM_ITEMS.push({ name: p.fence, ...W(x0 + w, lz), ry, farm, kind: 'fence' })
    }
    for (const [name, count] of p.animals) {
      for (let k = 0; k < count; k++) {
        const lx = x0 + 1.2 + rand() * (w - 2.4)
        const lz = z0 + 1.2 + rand() * (d - 2.4)
        FARM_ITEMS.push({ name, ...W(lx, lz), ry: rand() * Math.PI * 2, farm, kind: 'animal' })
      }
    }
  }

  for (const f of tpl.fields) {
    FARM_FIELDS.push({ ...W(f.lx, f.lz), rotY, hw: f.hw, hd: f.hd, crop: f.crop })
  }
}

// ---- Main compound: the barn landmark plus everything around it
addFarm(MAIN, BARN.x, BARN.z, BARN.rotY, false, 7)

// ---- The windmill landmark (its own tiny site, so it is culled on its own)
FARMSTEADS.push({ x: WINDMILL.x, z: WINDMILL.z, rotY: WINDMILL.rotY, r: 12 })
FARM_ITEMS.push({ name: 'Windmill', x: WINDMILL.x, z: WINDMILL.z, ry: WINDMILL.rotY, farm: FARMSTEADS.length - 1, kind: 'building' })

// ---- Smaller farmsteads
{
  let made = 0
  for (let t = 0; t < SMALL_TARGETS.length && made < Math.min(SMALL_FARM_COUNT, 8); t++) {
    const tpl = SMALL[made % SMALL.length]
    const [tx, tz] = SMALL_TARGETS[t]
    const site = findSite(tx, tz, {
      maxSlope: 0.1,
      maxR: 160,
      orNull: true,
      accept: (x, z, h) => {
        const dc = Math.hypot(x, z)
        if (dc < 430 || dc > 720 || x > 260) return false
        if (LAKES.some(([lx, lz, lr]) => Math.hypot(x - lx, z - lz) < lr * 1.5 + tpl.r)) return false
        if (FARMSTEADS.some((f) => Math.hypot(x - f.x, z - f.z) < f.r + tpl.r + 70)) return false
        if (Math.hypot(x - CABIN.x, z - CABIN.z) < 70) return false
        if (pathDistance(x, z) < tpl.r + 8) return false
        return flatEnough(x, z, h, tpl.r)
      },
    })
    if (!site) continue
    const mirror = made >= SMALL.length // repeats of a template are mirrored for variety
    addFarm(tpl, site.x, site.z, faceOrigin(site.x, site.z), mirror, 100 + made * 17)
    made++
  }
}

// True if (x, z) is inside any farmstead (plus a margin)
export function nearFarm(x, z, margin = 0) {
  for (const f of FARMSTEADS) {
    const dx = x - f.x
    const dz = z - f.z
    const r = f.r + margin
    if (dx * dx + dz * dz < r * r) return true
  }
  return false
}

// Every model name the farms need
export const FARM_NAMES = [...new Set(FARM_ITEMS.map((it) => it.name))]
