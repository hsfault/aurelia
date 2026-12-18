import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { getHeight, noise, LAKES, HALF } from './heightmap'
import {
  pathDistance,
  lakeShore,
  CABIN,
  WINDMILL,
  BARN,
  LIGHTHOUSE,
  DOCK,
} from './landmarks'
import { nearFarm } from './farmLayout'
import { QUALITY } from '../systems/quality'

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// Paints a geometry with a base colour plus per-triangle variation (leafy, faceted look)
function part(geo, hex, rand, jitter = 0.06) {
  const g = geo.index ? geo.toNonIndexed() : geo
  const n = g.attributes.position.count
  const base = new THREE.Color(hex)
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i += 3) {
    const j = 1 + (rand() - 0.5) * 2 * jitter
    for (let k = 0; k < 3; k++) {
      arr[(i + k) * 3] = base.r * j
      arr[(i + k) * 3 + 1] = base.g * j
      arr[(i + k) * 3 + 2] = base.b * j
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  return g
}

export function makePineGeometry() {
  const rand = mulberry32(11)
  const trunk = part(new THREE.CylinderGeometry(0.22, 0.32, 2.4, 6).translate(0, 1.2, 0), '#5a4332', rand, 0.05)
  const c1 = part(new THREE.ConeGeometry(2.7, 4.4, 7).translate(0, 4.4, 0), '#2d5632', rand, 0.08)
  const c2 = part(new THREE.ConeGeometry(2.1, 3.8, 7).translate(0, 6.5, 0), '#34643a', rand, 0.08)
  const c3 = part(new THREE.ConeGeometry(1.4, 3.2, 7).translate(0, 8.3, 0), '#3d7343', rand, 0.08)
  return mergeGeometries([trunk, c1, c2, c3])
}

export function makeBroadleafGeometry() {
  const rand = mulberry32(12)
  const trunk = part(new THREE.CylinderGeometry(0.28, 0.42, 3.4, 6).translate(0, 1.7, 0), '#6b5139', rand, 0.05)
  const b1 = part(new THREE.IcosahedronGeometry(2.7, 1).scale(1, 0.85, 1).translate(0, 5.4, 0), '#4f7d2f', rand, 0.1)
  const b2 = part(new THREE.IcosahedronGeometry(1.9, 1).translate(1.5, 4.4, 0.6), '#5f9137', rand, 0.1)
  const b3 = part(new THREE.IcosahedronGeometry(1.7, 1).translate(-1.4, 4.8, -0.7), '#6aa03f', rand, 0.1)
  return mergeGeometries([trunk, b1, b2, b3])
}

export function makeRockGeometry() {
  const rand = mulberry32(5)
  const g = new THREE.IcosahedronGeometry(1, 1)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const d = 0.72 + 0.55 * noise(x * 2.1 + y * 1.7 + 8, z * 2.3 - y * 1.1 + 3)
    p.setXYZ(i, x * d, y * d, z * d)
  }
  const geo = part(g, '#8a867e', rand, 0.1)
  geo.computeVertexNormals()
  return geo
}

// Small clump of grass blades (also used, scaled up, as reeds)
export function makeTuftGeometry() {
  const rand = mulberry32(21)
  const pos = []
  const col = []
  const nor = []
  const base = new THREE.Color('#3b5a21')
  const tip = new THREE.Color('#9bbd54')
  for (let b = 0; b < 6; b++) {
    const a = rand() * Math.PI * 2
    const r = rand() * 0.22
    const cx = Math.cos(a) * r
    const cz = Math.sin(a) * r
    const h = 0.55 + rand() * 0.5
    const w = 0.07 + rand() * 0.04
    const dir = rand() * Math.PI * 2
    const lean = 0.12 + rand() * 0.25
    const sx = Math.cos(dir) * w
    const sz = Math.sin(dir) * w
    const tx = cx + Math.cos(dir + Math.PI / 2) * lean
    const tz = cz + Math.sin(dir + Math.PI / 2) * lean
    pos.push(cx - sx, 0, cz - sz, cx + sx, 0, cz + sz, tx, h, tz)
    col.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b)
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return geo
}

function slopeAt(x, z, h) {
  return Math.hypot(getHeight(x + 3, z) - h, getHeight(x, z + 3) - h) / 3
}

// Groups items into spatial chunks so the GPU can skip chunks that are off-screen
function chunk(items, size) {
  const map = new Map()
  for (const it of items) {
    const k = Math.floor(it.x / size) + ',' + Math.floor(it.z / size)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(it)
  }
  return [...map.values()]
}

export function generateNature() {
  const rand = mulberry32(4242)
  const R = (a, b) => a + (b - a) * rand()
  const inCity = (x, z) => Math.abs(x) < 280 && Math.abs(z) < 280
  const landmarks = [CABIN, WINDMILL, BARN, LIGHTHOUSE]
  const nearLandmark = (x, z) => landmarks.some((s) => Math.hypot(x - s.x, z - s.z) < 18) || nearFarm(x, z, 6)
  const tint = () => {
    const l = R(0.78, 1.08)
    return { r: l * R(0.95, 1.08), g: l, b: l * R(0.9, 1.0) }
  }

  const pines = []
  const broad = []
  const rocks = []
  const tufts = []

  // ---- Trees: forest patches in the north, sparse elsewhere
  let attempts = 0
  while (pines.length + broad.length < QUALITY.trees && attempts < 90000) {
    attempts++
    const x = R(-HALF + 40, HALF - 40)
    const z = R(-HALF + 40, HALF - 40)
    if (inCity(x, z)) continue

    const north = smooth(-250, -600, z)
    const blob = noise(x * 0.008 + 50, z * 0.008 + 50)
    const forest = north * smooth(0.42, 0.62, blob)
    const west = smooth(-300, -600, x) * (1 - north) // open farmland in the west
    const density = forest + 0.05 * (1 - west * 0.9)
    if (rand() > density) continue

    const h = getHeight(x, z)
    if (h < 2.4 || h > 58) continue
    if (slopeAt(x, z, h) > 0.75) continue
    if (pathDistance(x, z) < 4 || nearLandmark(x, z)) continue

    const t = tint()
    const isPine = rand() < 0.3 + 0.6 * north + (h > 22 ? 0.3 : 0)
    const s = isPine ? R(0.8, 1.5) : R(0.8, 1.35)
    const item = {
      x,
      y: h - 0.25,
      z,
      ry: R(0, Math.PI * 2),
      sx: s * R(0.85, 1.15),
      sy: s,
      sz: s * R(0.85, 1.15),
      ...t,
    }
    ;(isPine ? pines : broad).push(item)
  }

  // ---- Rocks: shorelines, steep slopes, a few in the open
  attempts = 0
  while (rocks.length < QUALITY.rocks && attempts < 80000) {
    attempts++
    const x = R(-HALF + 40, HALF - 40)
    const z = R(-HALF + 40, HALF - 40)
    if (inCity(x, z)) continue
    const h = getHeight(x, z)
    if (h < -0.3 || h > 70) continue
    const sl = slopeAt(x, z, h)
    const shore = h < 1.8
    const steep = sl > 0.35
    if (!((shore && rand() < 0.35) || (steep && rand() < 0.6) || rand() < 0.015)) continue

    const s = steep && h > 15 ? R(1.5, 4.5) : R(0.7, 2.4)
    const l = R(0.8, 1.05)
    rocks.push({
      x,
      y: h - 0.15 * s,
      z,
      ry: R(0, Math.PI * 2),
      rx: R(-0.2, 0.2),
      rz: R(-0.2, 0.2),
      sx: s * R(0.9, 1.5),
      sy: s * R(0.5, 0.9),
      sz: s * R(0.9, 1.5),
      r: l,
      g: l,
      b: l * 0.97,
    })
  }

  // ---- Grass: clumps of tufts, mostly west meadows and the forest floor
  let clumps = 0
  attempts = 0
  while (clumps < QUALITY.clumps && attempts < 60000) {
    attempts++
    const x = R(-HALF + 40, HALF - 40)
    const z = R(-HALF + 40, HALF - 40)
    if (inCity(x, z)) continue
    const h = getHeight(x, z)
    if (h < 2.6 || h > 45) continue
    if (slopeAt(x, z, h) > 0.6) continue
    const meadow = smooth(-250, -650, x)
    const floor = smooth(-250, -600, z)
    if (rand() > 0.25 + 0.5 * meadow + 0.3 * floor) continue
    if (pathDistance(x, z) < 2.5) continue

    clumps++
    const n = 14 + Math.floor(rand() * 8)
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2
      const rr = Math.sqrt(rand()) * 5.5
      const tx = x + Math.cos(a) * rr
      const tz = z + Math.sin(a) * rr
      const th = getHeight(tx, tz)
      if (th < 2.4) continue
      const s = R(0.7, 1.5)
      tufts.push({
        x: tx,
        y: th - 0.02,
        z: tz,
        ry: R(0, Math.PI * 2),
        sx: s,
        sy: s * R(0.8, 1.3),
        sz: s,
        r: R(0.9, 1.2),
        g: R(0.9, 1.1),
        b: R(0.8, 1.0),
      })
    }
  }

  // ---- Reeds along the lake shores (skip the dock)
  const angleDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
  LAKES.forEach((lk, li) => {
    const samples = 56
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2 + R(-0.03, 0.03)
      const s = lakeShore(li, a)
      if (!s) continue
      if (DOCK && li === 0 && angleDiff(a, DOCK.angle) < 0.14) continue
      for (let c = 0; c < 2; c++) {
        const r = s.r + R(-3.2, 1.2)
        const x = s.cx + Math.cos(a) * r
        const z = s.cz + Math.sin(a) * r
        const h = getHeight(x, z)
        if (h < -0.7 || h > 0.7) continue
        const n = 5 + Math.floor(rand() * 4)
        for (let k = 0; k < n; k++) {
          const rx = x + R(-1, 1)
          const rz = z + R(-1, 1)
          const rh = getHeight(rx, rz)
          if (rh < -0.9 || rh > 0.8) continue
          tufts.push({
            x: rx,
            y: rh - 0.1,
            z: rz,
            ry: R(0, Math.PI * 2),
            sx: R(0.8, 1.2),
            sy: R(1.8, 3.2),
            sz: R(0.8, 1.2),
            r: R(1.05, 1.25),
            g: R(0.95, 1.1),
            b: R(0.55, 0.7),
          })
        }
      }
    }
  })

  return {
    pines: chunk(pines, 200),
    broad: chunk(broad, 200),
    rocks: chunk(rocks, 250),
    tufts: chunk(tufts, 120),
  }
}