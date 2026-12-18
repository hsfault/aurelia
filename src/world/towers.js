import * as THREE from 'three'

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const STYLES = [
  { wall: '#3f6f9f', glass: '#1d2c3d', trim: '#2b4a6b' }, // blue glass tower
  { wall: '#6f7c86', glass: '#27323b', trim: '#4a555e' }, // steel
  { wall: '#c8b496', glass: '#2e3338', trim: '#9c8a70' }, // sandstone
  { wall: '#8c4a3a', glass: '#25282c', trim: '#6a362b' }, // brick
  { wall: '#d9dde0', glass: '#3a566e', trim: '#aeb5ba' }, // white with blue glass
  { wall: '#2e3b48', glass: '#4d7aa3', trim: '#1f2a34' }, // dark with bright glass
]

// A skyscraper standing on y = 0, centred on x/z = 0. floorH should match the buildings' storey height.
export function makeTower(seed, floorH) {
  const rand = mulberry32(seed * 7919 + 13)
  const R = (a, b) => a + (b - a) * rand()
  const st = STYLES[seed % STYLES.length]
  const cWall = new THREE.Color(st.wall)
  const cGlass = new THREE.Color(st.glass)
  const cTrim = new THREE.Color(st.trim)
  const cLobby = new THREE.Color('#9fb6c8')
  const cMetal = new THREE.Color('#aab0b6')

  const floors = 14 + Math.floor(rand() * 30) // 14 to 43 floors
  const w = R(15, 26)
  const d = R(15, 26)

  const tierCount = floors > 30 ? 3 : floors > 20 ? 2 : rand() < 0.5 ? 2 : 1
  const shares = tierCount === 1 ? [1] : tierCount === 2 ? [0.62, 0.38] : [0.5, 0.3, 0.2]
  const scales = [1, 0.78, 0.58]
  const tiers = []
  let used = 0
  for (let t = 0; t < tierCount; t++) {
    const f = t === tierCount - 1 ? floors - used : Math.max(3, Math.round(floors * shares[t]))
    tiers.push({ s: scales[t], f, y0: used * floorH })
    used += f
  }

  const g = { pos: [], nor: [], col: [], win: [] }
  const quad = (a, b, c, e, n, color, win) => {
    for (const v of [a, b, c, a, c, e]) {
      g.pos.push(v[0], v[1], v[2])
      g.nor.push(n[0], n[1], n[2])
      g.col.push(color.r, color.g, color.b)
      g.win.push(win)
    }
  }

  // Each side seen from outside, left to right: [startX, startZ, endX, endZ, normalX, normalZ]
  const sides = (hx, hz) => [
    [-hx, hz, hx, hz, 0, 1],
    [hx, -hz, -hx, -hz, 0, -1],
    [hx, hz, hx, -hz, 1, 0],
    [-hx, -hz, -hx, hz, -1, 0],
  ]

  const box = (hx, hz, y0, y1, color) => {
    for (const [sx, sz, ex, ez, nx, nz] of sides(hx, hz)) {
      quad([sx, y0, sz], [ex, y0, ez], [ex, y1, ez], [sx, y1, sz], [nx, 0, nz], color, 0)
    }
    quad([-hx, y1, hz], [hx, y1, hz], [hx, y1, -hz], [-hx, y1, -hz], [0, 1, 0], color, 0)
  }

  for (const t of tiers) {
    const hx = (w * t.s) / 2
    const hz = (d * t.s) / 2
    const y0 = t.y0
    const y1 = t.y0 + t.f * floorH

    for (const [sx, sz, ex, ez, nx, nz] of sides(hx, hz)) {
      const L = Math.hypot(ex - sx, ez - sz)
      const P = (tt, y, off = 0) => [
        sx + ((ex - sx) * tt) / L + nx * off,
        y,
        sz + ((ez - sz) * tt) / L + nz * off,
      ]

      quad(P(0, y0), P(L, y0), P(L, y1), P(0, y1), [nx, 0, nz], cWall, 0)

      const bays = Math.max(2, Math.floor((L - 1.5) / 3.4))
      const sp = L / bays
      for (let fl = 0; fl < t.f; fl++) {
        const yb = y0 + fl * floorH
        if (fl === 0 && t === tiers[0]) {
          // Lobby: one wide glass band at street level
          quad(
            P(1, yb + 0.4, 0.06), P(L - 1, yb + 0.4, 0.06),
            P(L - 1, yb + floorH - 0.4, 0.06), P(1, yb + floorH - 0.4, 0.06),
            [nx, 0, nz], cLobby, 0
          )
          continue
        }
        for (let k = 0; k < bays; k++) {
          const c = sp * (k + 0.5)
          const hw = sp * 0.36
          quad(
            P(c - hw, yb + 0.7, 0.06), P(c + hw, yb + 0.7, 0.06),
            P(c + hw, yb + floorH - 0.5, 0.06), P(c - hw, yb + floorH - 0.5, 0.06),
            [nx, 0, nz], cGlass, 1
          )
        }
      }
    }
    quad([-hx, y1, hz], [hx, y1, hz], [hx, y1, -hz], [-hx, y1, -hz], [0, 1, 0], cTrim, 0)
  }

  // Roof crown and antenna
  const top = tiers[tiers.length - 1]
  const H = floors * floorH
  box((w * top.s) * 0.22, (d * top.s) * 0.22, H, H + 3.2, cTrim)
  if (rand() < 0.65) box(0.25, 0.25, H + 3.2, H + 3.2 + R(8, 22), cMetal)

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3))
  geo.setAttribute('win', new THREE.Float32BufferAttribute(g.win, 1))
  geo.computeBoundingSphere()

  return { geo, w, d, h: H + 3.2, floors, avg: [cWall.r, cWall.g, cWall.b] }
}