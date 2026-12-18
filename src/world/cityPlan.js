import { CELL, BLOCK_HALF } from './cityLayout'

const HALF = BLOCK_HALF // buildable half-size of a block (inside the sidewalks)
const GAP = 0.3

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// mods: [{ idx, fw (frontage width), fd (depth), h, storeys, tower?, wt? (pick weight) }]
// Returns every building (position, facing, size) plus its footprint for collisions.
export function planCity(mods) {
  const rand = mulberry32(2026)
  const buildings = []
  const rects = []
  const normal = mods.filter((m) => !m.tower)
  const towers = mods.filter((m) => m.tower)

  const pick = (zone, maxW) => {
    const lo = zone === 'core' ? 4 : zone === 'mid' ? 2 : 1
    const hi = zone === 'core' ? 6 : zone === 'mid' ? 5 : 3
    let c = normal.filter((m) => m.storeys >= lo && m.storeys <= hi && m.fw <= maxW)
    if (!c.length) c = normal.filter((m) => m.fw <= maxW)
    if (!c.length) return null
    // Shop buildings count more than once, so they show up often
    const pool = []
    for (const m of c) for (let k = 0; k < (m.wt || 1); k++) pool.push(m)
    return pool[Math.floor(rand() * pool.length)]
  }

  for (let bi = -3; bi <= 2; bi++) {
    for (let bj = -3; bj <= 2; bj++) {
      const cx = (bi + 0.5) * CELL
      const cz = (bj + 0.5) * CELL
      const dist = Math.hypot(cx, cz)
      const zone = dist < 125 ? 'core' : dist < 200 ? 'mid' : 'outer'
      const local = []

      const put = (m, x, z, facing) => {
        const swap = Math.abs(Math.sin(facing)) > 0.5
        const ex = swap ? m.fd : m.fw
        const ez = swap ? m.fw : m.fd
        const r = { x0: x - ex / 2, x1: x + ex / 2, z0: z - ez / 2, z1: z + ez / 2 }
        buildings.push({ mi: m.idx, x, z, facing, ex, ez, h: m.h })
        rects.push(r)
        local.push(r)
      }

      let dS = 0
      let dN = 0
      let dW = 0
      let dE = 0

      // South row, facing -z
      let cur = cx - HALF
      for (;;) {
        const m = pick(zone, cx + HALF - cur)
        if (!m) break
        put(m, cur + m.fw / 2, cz - HALF + m.fd / 2, Math.PI)
        dS = Math.max(dS, m.fd)
        cur += m.fw + GAP
      }

      // North row, facing +z
      cur = cx - HALF
      for (;;) {
        const m = pick(zone, cx + HALF - cur)
        if (!m) break
        put(m, cur + m.fw / 2, cz + HALF - m.fd / 2, 0)
        dN = Math.max(dN, m.fd)
        cur += m.fw + GAP
      }

      // West column, facing -x
      cur = cz - HALF + dS
      for (;;) {
        const m = pick(zone, cz + HALF - dN - cur)
        if (!m) break
        put(m, cx - HALF + m.fd / 2, cur + m.fw / 2, -Math.PI / 2)
        dW = Math.max(dW, m.fd)
        cur += m.fw + GAP
      }

      // East column, facing +x
      cur = cz - HALF + dS
      for (;;) {
        const m = pick(zone, cz + HALF - dN - cur)
        if (!m) break
        put(m, cx + HALF - m.fd / 2, cur + m.fw / 2, Math.PI / 2)
        dE = Math.max(dE, m.fd)
        cur += m.fw + GAP
      }

      // Courtyard
      const x0 = cx - HALF + dW + 1.5
      const x1 = cx + HALF - dE - 1.5
      const z0 = cz - HALF + dS + 1.5
      const z1 = cz + HALF - dN - 1.5
      const innerW = x1 - x0
      const innerD = z1 - z0

      // A skyscraper in downtown blocks, and in about half of the middle ring
      let tower = false
      if (towers.length && innerW > 12 && innerD > 12 && (zone === 'core' || (zone === 'mid' && rand() < 0.5))) {
        const fits = (t) =>
          (t.fw <= innerW && t.fd <= innerD) || (t.fd <= innerW && t.fw <= innerD)
        const cand = towers.filter(
          (t) => (zone === 'core' ? t.storeys >= 16 : t.storeys <= 26) && fits(t)
        )
        if (cand.length) {
          const t = cand[Math.floor(rand() * cand.length)]
          const straightOk = t.fw <= innerW && t.fd <= innerD
          const turnedOk = t.fd <= innerW && t.fw <= innerD
          const turned = turnedOk && (!straightOk || rand() < 0.5)
          const facing = turned ? Math.PI / 2 : 0
          const ex = turned ? t.fd : t.fw
          const ez = turned ? t.fw : t.fd
          const x = x0 + ex / 2 + rand() * (innerW - ex)
          const z = z0 + ez / 2 + rand() * (innerD - ez)
          put(t, x, z, facing)
          tower = true
        }
      }

      // Otherwise a few small buildings in the courtyard
      if (!tower && innerW > 8 && innerD > 8) {
        const want = zone === 'outer' ? 2 : 3
        let got = 0
        for (let t = 0; t < 14 && got < want; t++) {
          const m = pick(zone, 999)
          if (!m) break
          const facing = [0, Math.PI / 2, Math.PI, -Math.PI / 2][Math.floor(rand() * 4)]
          const swap = Math.abs(Math.sin(facing)) > 0.5
          const ex = swap ? m.fd : m.fw
          const ez = swap ? m.fw : m.fd
          if (ex > innerW || ez > innerD) continue
          const x = x0 + ex / 2 + rand() * (innerW - ex)
          const z = z0 + ez / 2 + rand() * (innerD - ez)
          const r = { x0: x - ex / 2, x1: x + ex / 2, z0: z - ez / 2, z1: z + ez / 2 }
          const clash = local.some(
            (o) => r.x0 < o.x1 + 1.2 && r.x1 > o.x0 - 1.2 && r.z0 < o.z1 + 1.2 && r.z1 > o.z0 - 1.2
          )
          if (clash) continue
          put(m, x, z, facing)
          got++
        }
      }
    }
  }

  return { buildings, rects }
}