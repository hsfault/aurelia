import * as THREE from 'three'
import { getHeight, LAKES } from './heightmap'

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function slopeAt(x, z) {
  const h = getHeight(x, z)
  return Math.hypot(getHeight(x + 3, z) - h, getHeight(x, z + 3) - h) / 3
}

// Finds a flat, dry spot near (px, pz) by searching outward in rings.
// opts.accept(x, z, h) can add extra rules; opts.orNull returns null instead of a fallback spot.
export function findSite(px, pz, opts = {}) {
  const { minH = 3, maxH = 30, maxSlope = 0.12, maxR = 300, accept = null, orNull = false } = opts
  for (let r = 0; r <= maxR; r += 10) {
    const steps = r === 0 ? 1 : Math.max(6, Math.round(r / 5))
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2
      const x = px + Math.cos(a) * r
      const z = pz + Math.sin(a) * r
      const h = getHeight(x, z)
      if (h < minH || h > maxH || slopeAt(x, z) > maxSlope) continue
      if (accept && !accept(x, z, h)) continue
      return { x, z, y: h }
    }
  }
  return orNull ? null : { x: px, z: pz, y: Math.max(getHeight(px, pz), 3) }
}

// Where a ray from the lake centre at `angle` first reaches dry land
export function lakeShore(lakeIndex, angle) {
  const [cx, cz, R] = LAKES[lakeIndex]
  for (let r = R * 0.25; r < R * 1.6; r += 1.5) {
    const x = cx + Math.cos(angle) * r
    const z = cz + Math.sin(angle) * r
    if (getHeight(x, z) > 0.1) return { x, z, r, cx, cz }
  }
  return null
}

// X position of the east coastline at a given z (null if there is no beach there)
export function eastShore(z) {
  if (getHeight(380, z) < 1) return null
  for (let x = 380; x < 1000; x += 2) {
    if (getHeight(x, z) < 0.6) return x
  }
  return null
}

// rotY that makes a building's local +z face the city centre
const faceOrigin = (s) => {
  const l = Math.hypot(s.x, s.z) || 1
  return Math.atan2(-s.x / l, -s.z / l)
}

export const CABIN = (() => {
  const s = findSite(-120, -560, { maxSlope: 0.1 })
  return { ...s, rotY: faceOrigin(s) }
})()

export const WINDMILL = (() => {
  const s = findSite(-560, 160, { maxSlope: 0.1 })
  return { ...s, rotY: faceOrigin(s) }
})()

export const BARN = (() => {
  const s = findSite(WINDMILL.x + 45, WINDMILL.z - 30, { maxSlope: 0.1 })
  return { ...s, rotY: faceOrigin(s) }
})()

export const LIGHTHOUSE = (() => {
  const z = -230
  const sx = eastShore(z) ?? 520
  const x = sx - 16
  return { x, z, y: Math.max(getHeight(x, z), 0.8) }
})()

// Dock on the city-facing side of lake 1
export const DOCK = (() => {
  const a = Math.atan2(420, 350)
  const s = lakeShore(0, a)
  if (!s) return null
  const dx = -Math.cos(a)
  const dz = -Math.sin(a)
  return { x: s.x - dx * 3, z: s.z - dz * 3, rotY: Math.atan2(dx, dz), angle: a }
})()

function curveBetween(ax, az, bx, bz, wig, seed) {
  const dx = bx - ax
  const dz = bz - az
  const len = Math.hypot(dx, dz) || 1
  const px = -dz / len
  const pz = dx / len
  const pts = []
  const N = 10
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const w = Math.sin(t * Math.PI * 3 + seed) * wig * Math.sin(t * Math.PI)
    pts.push(new THREE.Vector3(ax + dx * t + px * w, 0, az + dz * t + pz * w))
  }
  const curve = new THREE.CatmullRomCurve3(pts)
  return curve.getSpacedPoints(Math.max(12, Math.round(len / 4)))
}

const cabinFront = {
  x: CABIN.x + Math.sin(CABIN.rotY) * 5.5,
  z: CABIN.z + Math.cos(CABIN.rotY) * 5.5,
}

// Trail 1: city north edge to the cabin. Trail 2: cabin to the lake dock.
export const TRAILS = [curveBetween(0, -292, cabinFront.x, cabinFront.z, 18, 0)]
if (DOCK) TRAILS.push(curveBetween(cabinFront.x, cabinFront.z, DOCK.x, DOCK.z, 12, 2))

export function pathDistance(x, z) {
  let best = 1e12
  for (const t of TRAILS) {
    for (const p of t) {
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)
      if (d < best) best = d
    }
  }
  return Math.sqrt(best)
}

export function makeTrailGeometry() {
  const rand = mulberry32(31)
  const pos = []
  const col = []
  const nor = []
  const idx = []
  const base = new THREE.Color('#8a6e4b')
  let offset = 0

  for (const t of TRAILS) {
    for (let i = 0; i < t.length; i++) {
      const p = t[i]
      const q = t[Math.min(i + 1, t.length - 1)]
      const o = t[Math.max(i - 1, 0)]
      let tx = q.x - o.x
      let tz = q.z - o.z
      const l = Math.hypot(tx, tz) || 1
      tx /= l
      tz /= l
      const px = -tz
      const pz = tx
      const lx = p.x + px * 1.4
      const lz = p.z + pz * 1.4
      const rx = p.x - px * 1.4
      const rz = p.z - pz * 1.4
      pos.push(lx, getHeight(lx, lz) + 0.22, lz, rx, getHeight(rx, rz) + 0.22, rz)
      const j = 0.88 + rand() * 0.22
      col.push(base.r * j, base.g * j, base.b * j, base.r * j, base.g * j, base.b * j)
      nor.push(0, 1, 0, 0, 1, 0)
    }
    for (let i = 0; i < t.length - 1; i++) {
      const a = offset + i * 2
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    offset += t.length * 2
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  geo.computeBoundingSphere()
  return geo
}

export function getBeachProps() {
  const rand = mulberry32(909)
  const R = (a, b) => a + (b - a) * rand()
  const umbrellas = []
  const driftwood = []
  const colors = ['#d9453b', '#f2c14e', '#3b82c4', '#f4f1ea', '#e07b39']

  for (let i = 0; i < 9; i++) {
    const z = -90 + i * 22 + R(-5, 5)
    const sx = eastShore(z)
    if (sx == null) continue
    const x = sx - R(6, 12)
    const y = getHeight(x, z)
    if (y < 0.5) continue
    umbrellas.push({ x, y, z, color: colors[i % colors.length], tilt: R(-0.15, 0.15) })
  }

  for (let i = 0; i < 40; i++) {
    const z = R(-420, 420)
    const sx = eastShore(z)
    if (sx == null) continue
    const x = sx - R(0.5, 9)
    const y = getHeight(x, z)
    if (y < 0.3) continue
    driftwood.push({ x, y: y + 0.1, z, ry: R(0, Math.PI * 2), len: R(1.6, 3.8) })
  }
  return { umbrellas, driftwood }
}