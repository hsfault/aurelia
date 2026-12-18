import * as THREE from 'three'
import { WORLD_SCALE } from './worldScale'

export const CELL = 72 // road centre to road centre
export const ROAD_W = 12 * WORLD_SCALE
export const SIDEWALK_W = 3 * WORLD_SCALE
// buildable half-size of a block (inside the sidewalks)
export const BLOCK_HALF = CELL / 2 - ROAD_W / 2 - SIDEWALK_W
export const GRID = 7 // textured area = GRID x GRID cells
export const CITY_HALF = (GRID * CELL) / 2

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

function splitSpan(a, b, n, rand) {
  const w = []
  let sum = 0
  for (let i = 0; i < n; i++) {
    const v = 0.7 + rand() * 0.6
    w.push(v)
    sum += v
  }
  const out = []
  let cur = a
  for (let i = 0; i < n; i++) {
    const next = i === n - 1 ? b : cur + ((b - a) * w[i]) / sum
    out.push([cur, next])
    cur = next
  }
  return out
}

const PALETTES = {
  core: ['#9bb0c4', '#b7c4cf', '#8196ab', '#c9cdd2'],
  mid: ['#d8cfc0', '#c8b9a6', '#bfc5c9', '#e0d6c8'],
  outer: ['#d9b79a', '#e2d9c8', '#c7a88e', '#cfd6cf'],
}

function generate() {
  const rand = mulberry32(2026)
  const R = (a, b) => a + (b - a) * rand()
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  const lots = []
  const footprints = []

  // Blocks sit between the road centre lines (roads at i * CELL)
  for (let bi = -3; bi <= 2; bi++) {
    for (let bj = -3; bj <= 2; bj++) {
      const cx = (bi + 0.5) * CELL
      const cz = (bj + 0.5) * CELL
      const dist = Math.hypot(cx, cz)
      const zone = dist < 120 ? 'core' : dist < 220 ? 'mid' : 'outer'
      const half = BLOCK_HALF

      const nxs = zone === 'core' ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 2)
      const nzs = zone === 'core' ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 2)
      const xs = splitSpan(cx - half, cx + half, nxs, rand)
      const zs = splitSpan(cz - half, cz + half, nzs, rand)

      for (const [ax, bx] of xs) {
        for (const [az, bz] of zs) {
          const x0 = ax + R(0.4, 1.6)
          const x1 = bx - R(0.4, 1.6)
          const z0 = az + R(0.4, 1.6)
          const z1 = bz - R(0.4, 1.6)
          if (x1 - x0 < 8 || z1 - z0 < 8) continue

          let h = zone === 'core' ? R(48, 115) : zone === 'mid' ? R(22, 58) : R(9, 30)
          const cellH = R(3.3, 3.7)
          h = Math.max(2, Math.round(h / cellH)) * cellH

          const boxes = [{ x0, x1, z0, z1, y0: 0, y1: h }]

          // Stepped tiers on tall buildings for a real skyline
          if (h > 38) {
            let cur = { x0, x1, z0, z1 }
            let top = h
            for (let t = 0; t < 2; t++) {
              if (rand() > (t === 0 ? 0.65 : 0.4)) break
              const s = R(0.6, 0.8)
              const w = (cur.x1 - cur.x0) * s
              const d = (cur.z1 - cur.z0) * s
              if (w < 7 || d < 7) break
              const nx0 = R(cur.x0, cur.x1 - w)
              const nz0 = R(cur.z0, cur.z1 - d)
              cur = { x0: nx0, x1: nx0 + w, z0: nz0, z1: nz0 + d }
              const th = Math.max(2, Math.round((h * R(0.2, 0.4)) / cellH)) * cellH
              boxes.push({ ...cur, y0: top, y1: top + th })
              top += th
            }
          }

          lots.push({
            boxes,
            tint: new THREE.Color(pick(PALETTES[zone])),
            cellW: R(2.8, 3.8),
            cellH,
            offU: Math.floor(rand() * 8),
            offV: Math.floor(rand() * 8),
          })
          footprints.push({ x0, x1, z0, z1 })
        }
      }
    }
  }
  return { lots, footprints }
}

const CITY = generate()
export const footprints = CITY.footprints

function pushQuad(g, v, n, uv, c) {
  for (const i of [0, 1, 2, 0, 2, 3]) {
    g.pos.push(v[i][0], v[i][1], v[i][2])
    g.nor.push(n[0], n[1], n[2])
    g.uv.push(uv[i][0], uv[i][1])
    g.col.push(c[i][0], c[i][1], c[i][2])
  }
}

// All buildings merged into ONE geometry (one draw call)
export function buildCityGeometry() {
  const g = { pos: [], nor: [], uv: [], col: [] }
  const shade = (y) => 0.78 + 0.22 * smooth(0, 10, y) // darker at street level

  for (const lot of CITY.lots) {
    const t = lot.tint
    const col = (s) => [t.r * s, t.g * s, t.b * s]

    for (const b of lot.boxes) {
      // [startX, startZ, endX, endZ, normalX, normalZ], seen from outside, left to right
      const sides = [
        [b.x0, b.z1, b.x1, b.z1, 0, 1],
        [b.x1, b.z0, b.x0, b.z0, 0, -1],
        [b.x1, b.z1, b.x1, b.z0, 1, 0],
        [b.x0, b.z0, b.x0, b.z1, -1, 0],
      ]
      sides.forEach(([sx, sz, ex, ez, nx, nz], f) => {
        const L = Math.hypot(ex - sx, ez - sz)
        const off = lot.offU + f * 3
        const u0 = off / 8
        const u1 = (L / lot.cellW + off) / 8
        const v0 = (b.y0 / lot.cellH + lot.offV) / 8
        const v1 = (b.y1 / lot.cellH + lot.offV) / 8
        const s0 = shade(b.y0)
        const s1 = shade(b.y1)
        pushQuad(
          g,
          [
            [sx, b.y0, sz],
            [ex, b.y0, ez],
            [ex, b.y1, ez],
            [sx, b.y1, sz],
          ],
          [nx, 0, nz],
          [
            [u0, v0],
            [u1, v0],
            [u1, v1],
            [u0, v1],
          ],
          [col(s0), col(s0), col(s1), col(s1)]
        )
      })

      // Roof (samples a plain wall pixel of the facade texture)
      const rc = col(0.55)
      pushQuad(
        g,
        [
          [b.x0, b.y1, b.z1],
          [b.x1, b.y1, b.z1],
          [b.x1, b.y1, b.z0],
          [b.x0, b.y1, b.z0],
        ],
        [0, 1, 0],
        [
          [0.01, 0.01],
          [0.01, 0.01],
          [0.01, 0.01],
          [0.01, 0.01],
        ],
        [rc, rc, rc, rc]
      )
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3))
  geo.computeBoundingSphere()
  return geo
}

const out = { x: 0, z: 0 }

// Pushes a circle (x, z, r) out of every building footprint
export function collide(x, z, r) {
  for (const b of footprints) {
    if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) continue
    const cx = Math.max(b.x0, Math.min(x, b.x1))
    const cz = Math.max(b.z0, Math.min(z, b.z1))
    const dx = x - cx
    const dz = z - cz
    const d2 = dx * dx + dz * dz
    if (d2 > r * r) continue
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2)
      const k = (r - d) / d
      x += dx * k
      z += dz * k
    } else {
      const l = x - b.x0
      const rr = b.x1 - x
      const t = z - b.z0
      const bt = b.z1 - z
      const m = Math.min(l, rr, t, bt)
      if (m === l) x = b.x0 - r
      else if (m === rr) x = b.x1 + r
      else if (m === t) z = b.z0 - r
      else z = b.z1 + r
    }
  }
  out.x = x
  out.z = z
  return out
}

export function pointInBuilding(x, z, m = 0) {
  for (const b of footprints) {
    if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) return true
  }
  return false
}

// Streetlight positions along every road, on alternating sides
export function getLampPositions() {
  const lamps = []
  const lim = CITY_HALF - 6
  for (let i = -3; i <= 3; i++) {
    const c = i * CELL
    for (let t = -lim; t <= lim; t += 24) {
      const m = ((t % CELL) + CELL) % CELL
      if (Math.min(m, CELL - m) < ROAD_W / 2 + 4 * WORLD_SCALE) continue // keep intersections clear
      const side = (Math.round(t / 24) + i) & 1 ? 1 : -1
      const o = side * (ROAD_W / 2 + 1.2 * WORLD_SCALE)
      lamps.push({ x: c + o, z: t })
      lamps.push({ x: t, z: c + o })
    }
  }
  return lamps
}