import { CELL, ROAD_W } from './cityLayout'
import { WORLD_SCALE } from './worldScale'

// ================= Calibration (tune by eye) =================
// (sizes grow with WORLD_SCALE in worldScale.js)
export const LANE_OFF = 2.8 * WORLD_SCALE // lane centre from the road centre (cars drive on the LEFT)
export const PARK_OFF = 5.0 * WORLD_SCALE // parked cars from the road centre (next to the kerb)
export const STOP = ROAD_W / 2 + 5 * WORLD_SCALE // stop line distance from the crossing centre (just before the crosswalk)
export const GREEN = 10 // seconds (real time)
export const YELLOW = 2.5
export const ALL_RED = 1.5
// Traffic-light poles: distance back from the crossing centre and out from the road centre
export const POLE_BACK = STOP + 1 * WORLD_SCALE
export const POLE_SIDE = ROAD_W / 2 + 0.9 * WORLD_SCALE
// ==============================================================

const R = 3 // roads at -3..3 * CELL
const SIZE = R * 2 + 1
const CYCLE = 2 * (GREEN + YELLOW + ALL_RED)

// Directions: 0 = +x, 1 = -x, 2 = +z, 3 = -z
export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
const OPP = [1, 0, 3, 2]
// Left of heading (dx, dz) is (dz, -dx) (left-hand traffic keeps to this side)
const leftOf = (d) => [DIRS[d][1], -DIRS[d][0]]
const LEFT_DIR = [3, 2, 0, 1] // which DIRS index is the left turn from each heading

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------- Crossings (nodes) ----------
export const nodes = []
const nodeAt = (i, j) => (Math.abs(i) > R || Math.abs(j) > R ? -1 : (i + R) * SIZE + (j + R))
{
  const rand = mulberry32(77)
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      nodes.push({ x: i * CELL, z: j * CELL, i, j, offset: rand() * CYCLE, out: [-1, -1, -1, -1] })
    }
  }
}

// ---------- Lanes (one directed edge per road segment and direction) ----------
// a lane runs from just after crossing a's stop area to the stop line of crossing b
export const edges = []
for (let n = 0; n < nodes.length; n++) {
  const a = nodes[n]
  for (let d = 0; d < 4; d++) {
    const b = nodeAt(a.i + DIRS[d][0], a.j + DIRS[d][1])
    if (b < 0) continue
    const [lx, lz] = leftOf(d)
    const [dx, dz] = DIRS[d]
    const B = nodes[b]
    a.out[d] = edges.length
    edges.push({
      a: n,
      b,
      d,
      axis: d < 2 ? 0 : 1,
      dx,
      dz,
      sx: a.x + dx * STOP + lx * LANE_OFF,
      sz: a.z + dz * STOP + lz * LANE_OFF,
      ex: B.x - dx * STOP + lx * LANE_OFF,
      ez: B.z - dz * STOP + lz * LANE_OFF,
      len: CELL - 2 * STOP,
      heading: Math.atan2(dx, dz),
    })
  }
}

// Where a car may go after lane e: straight or left; a right turn only where there is no
// oncoming traffic (no road straight ahead); a U-turn only as a last resort
export function nextChoices(e) {
  const E = edges[e]
  const B = nodes[E.b]
  const straight = B.out[E.d]
  const left = B.out[LEFT_DIR[E.d]]
  const out = []
  if (straight >= 0) out.push(straight, straight) // straight is twice as likely
  if (left >= 0) out.push(left)
  if (!out.length) {
    const right = B.out[OPP[LEFT_DIR[E.d]]]
    if (right >= 0) out.push(right)
  }
  if (!out.length) out.push(B.out[OPP[E.d]])
  return out
}

// ---------- Turns through a crossing: quadratic curves, cached ----------
const turnCache = new Map()
export function getTurn(e1, e2) {
  const key = e1 * 1024 + e2
  let t = turnCache.get(key)
  if (t) return t
  const A = edges[e1]
  const C = edges[e2]
  const x0 = A.ex
  const z0 = A.ez
  const x2 = C.sx
  const z2 = C.sz
  let x1
  let z1
  if (A.d === C.d) {
    x1 = (x0 + x2) / 2
    z1 = (z0 + z2) / 2
  } else if (A.axis !== C.axis) {
    // corner of the two lane lines
    if (A.axis === 0) {
      x1 = x2
      z1 = z0
    } else {
      x1 = x0
      z1 = z2
    }
  } else {
    // U-turn: swing out past the crossing centre
    const B = nodes[A.b]
    x1 = B.x + A.dx * 4
    z1 = B.z + A.dz * 4
  }
  let len = 0
  let px = x0
  let pz = z0
  for (let k = 1; k <= 12; k++) {
    const s = k / 12
    const u = 1 - s
    const qx = u * u * x0 + 2 * u * s * x1 + s * s * x2
    const qz = u * u * z0 + 2 * u * s * z1 + s * s * z2
    len += Math.hypot(qx - px, qz - pz)
    px = qx
    pz = qz
  }
  t = { x0, z0, x1, z1, x2, z2, len }
  turnCache.set(key, t)
  return t
}

// Point and heading on a turn curve at distance s (written into out)
export function turnPoint(t, s, out) {
  const k = Math.min(1, Math.max(0, s / t.len))
  const u = 1 - k
  out.x = u * u * t.x0 + 2 * u * k * t.x1 + k * k * t.x2
  out.z = u * u * t.z0 + 2 * u * k * t.z1 + k * k * t.z2
  const tx = 2 * u * (t.x1 - t.x0) + 2 * k * (t.x2 - t.x1)
  const tz = 2 * u * (t.z1 - t.z0) + 2 * k * (t.z2 - t.z1)
  out.h = Math.atan2(tx, tz)
  return out
}

// ---------- Traffic lights: 0 = green, 1 = yellow, 2 = red ----------
export function signal(node, axis, time) {
  const half = GREEN + YELLOW + ALL_RED
  let t = (time + nodes[node].offset) % CYCLE
  if (axis === 1) t = (t + half) % CYCLE
  if (t < GREEN) return 0
  if (t < GREEN + YELLOW) return 1
  return 2
}

// Signal heads: one per lane, standing on the kerb to the left of the stop line, facing the cars
export const heads = edges.map((E, e) => {
  const B = nodes[E.b]
  const [lx, lz] = leftOf(E.d)
  return {
    edge: e,
    node: E.b,
    axis: E.axis,
    x: B.x - E.dx * POLE_BACK + lx * POLE_SIDE,
    z: B.z - E.dz * POLE_BACK + lz * POLE_SIDE,
    ry: Math.atan2(-E.dx, -E.dz),
  }
})
