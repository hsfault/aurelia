import { edges, nextChoices, getTurn, turnPoint, signal } from './trafficNet'
import { traffic, peds, vehicles, drive, impacts, CAR_HALF_WID } from '../systems/roadState'
import { collide } from './cityLayout'
import { collideStatic } from './colliders'
import { getHeight } from './heightmap'
import { player } from '../systems/playerState'
import { VEHICLE_CFG } from './vehicleSim'
import { WORLD_SCALE } from './worldScale'

// ================= Calibration (tune by eye) =================
export const CAR_SPEED = 11 // cruising speed, m/s (about 40 km/h), real time
const TURN_SPEED = 6 // max speed through a turn
const ACCEL = 2.6
const BRAKE = 7
const CAR_LEN = 4.4 * WORLD_SCALE // bumper to bumper (cars are drawn WORLD_SCALE times bigger)
const MIN_GAP = 2.2 // space left to the car in front when stopped
const LOOKAHEAD = 30 // how far past the stop line cars look for the next queue
const SEE_AHEAD = 13 * WORLD_SCALE // how far ahead cars watch for people, wrecks and your vehicle
// Crashes: how fast a knocked car slides to a stop (m/s²), how quickly its spin dies away,
// how bouncy cars are when they hit each other (0-1)
const CRASH_SLIDE = 6
const CRASH_SPIN_DAMP = 2.2
const CRASH_BOUNCE = 0.3
// A wreck is towed away (reappears far from you) once it has stood still CRASH_WAIT seconds
// and you are CRASH_TOW_DIST metres away, or after CRASH_TOW_MAX seconds anyway
const CRASH_WAIT = 6
const CRASH_TOW_DIST = 70
const CRASH_TOW_MAX = 30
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

// The running simulation; the renderer reads sim.cars
export const sim = { cars: [], time: 0 }

const lists = edges.map(() => [])
const tmp = { x: 0, z: 0, h: 0 }

// count cars; weights[k] = how common model k is
export function createTraffic(count, weights) {
  const rand = mulberry32(5150)
  const total = weights.reduce((a, b) => a + b, 0) || 1
  const pickModel = () => {
    let r = rand() * total
    for (let k = 0; k < weights.length; k++) {
      r -= weights[k]
      if (r <= 0) return k
    }
    return 0
  }
  const cars = []
  let tries = 0
  while (cars.length < count && tries < count * 50) {
    tries++
    const e = Math.floor(rand() * edges.length)
    const s = rand() * (edges[e].len - 2)
    if (cars.some((c) => c.e === e && Math.abs(c.s - s) < CAR_LEN + 5)) continue
    const ch = nextChoices(e)
    cars.push({
      e,
      s,
      phase: 0, // 0 = in a lane, 1 = turning through a crossing
      next: ch[Math.floor(rand() * ch.length)],
      turn: null,
      v: rand() * CAR_SPEED,
      cruise: CAR_SPEED * (0.85 + rand() * 0.3),
      model: pickModel(),
      x: 0,
      z: 0,
      h: 0,
      pos: 0,
      idx: 0,
      rand: rand() * 1000,
      crash: null, // { vx, vz, w, rest } while knocked about
    })
  }
  for (const c of cars) place(c)
  sim.cars = cars
  return cars
}

function place(c) {
  if (c.phase === 0) {
    const E = edges[c.e]
    c.x = E.sx + E.dx * c.s
    c.z = E.sz + E.dz * c.s
    c.h = E.heading
  } else {
    turnPoint(c.turn, c.s, tmp)
    c.x = tmp.x
    c.z = tmp.z
    c.h = tmp.h
  }
}

// How far ahead along its path the car may drive before hitting something in front of it
function obstacleGap(c, gap) {
  const fx = Math.sin(c.h)
  const fz = Math.cos(c.h)
  const test = (ox, oz, r) => {
    const rx = ox - c.x
    const rz = oz - c.z
    const f = rx * fx + rz * fz
    if (f < 0 || f > SEE_AHEAD) return
    const lat = Math.abs(rx * fz - rz * fx)
    if (lat > 1.0 + r) return
    const g = f - CAR_LEN / 2 - r - 0.8
    if (g < gap) gap = g
  }
  for (let i = 0; i < peds.n; i++) {
    const dx = peds.x[i] - c.x
    const dz = peds.z[i] - c.z
    if (dx * dx + dz * dz > SEE_AHEAD * SEE_AHEAD) continue
    test(peds.x[i], peds.z[i], 0.35)
  }
  if (drive.index < 0) test(player.pos.x, player.pos.z, 0.45)
  for (const v of vehicles) test(v.x, v.z, VEHICLE_CFG[v.kind].r)
  for (const w of wrecks) if (w !== c) test(w.x, w.z, CAR_HALF_WID)
  return gap
}

// ---------- Crashes ----------
const wrecks = []
const CR = CAR_HALF_WID // radius of the two circles that make up a car's body
const CIRC = CAR_LEN / 2 - CR // their distance from the car's centre
const INERTIA = (CAR_LEN * CAR_LEN + 4 * CR * CR) / 12 // turning resistance (per unit of mass)

function startCrash(c) {
  if (c.crash) return
  c.crash = { vx: c.v * Math.sin(c.h), vz: c.v * Math.cos(c.h), w: 0, rest: 0 }
  c.v = 0
}

// A knocked car slides and spins freely, stopped by buildings, walls and water
function stepCrashed(c, dt) {
  const K = c.crash
  const sp = Math.hypot(K.vx, K.vz)
  if (sp > 0) {
    const k = Math.max(0, sp - CRASH_SLIDE * dt) / sp
    K.vx *= k
    K.vz *= k
  }
  K.w *= Math.exp(-CRASH_SPIN_DAMP * dt)
  let nx = c.x + K.vx * dt
  let nz = c.z + K.vz * dt
  const fx = Math.sin(c.h)
  const fz = Math.cos(c.h)
  for (const o of [CIRC, -CIRC]) {
    const px = nx + fx * o
    const pz = nz + fz * o
    let p = collide(px, pz, CR)
    p = collideStatic(p.x, p.z, CR)
    const dx = p.x - px
    const dz = p.z - pz
    const d = Math.hypot(dx, dz)
    if (d > 1e-4) {
      nx += dx
      nz += dz
      const vn = (K.vx * dx + K.vz * dz) / d
      if (vn < 0) {
        K.vx -= (1 + CRASH_BOUNCE) * vn * (dx / d)
        K.vz -= (1 + CRASH_BOUNCE) * vn * (dz / d)
        K.w *= 0.6
      }
    }
  }
  if (getHeight(nx, nz) < -0.4) {
    K.vx = 0
    K.vz = 0
  } else {
    c.x = nx
    c.z = nz
  }
  c.h += K.w * dt
  c.v = 0
  if (sp < 0.2 && Math.abs(K.w) < 0.1) K.rest += dt
  else K.rest = 0
}

// Wrecks shove into other cars (which then crash too)
function bumpWrecks(cars) {
  for (const a of wrecks) {
    const afx = Math.sin(a.h)
    const afz = Math.cos(a.h)
    for (const b of cars) {
      if (b === a) continue
      const dx = b.x - a.x
      const dz = b.z - a.z
      if (dx * dx + dz * dz > (CAR_LEN + 1) * (CAR_LEN + 1)) continue
      const bfx = Math.sin(b.h)
      const bfz = Math.cos(b.h)
      // closest pair of body circles
      let best = 1e9
      let ax = 0
      let az = 0
      let bx = 0
      let bz = 0
      for (const oa of [CIRC, -CIRC]) {
        for (const ob of [CIRC, -CIRC]) {
          const x1 = a.x + afx * oa
          const z1 = a.z + afz * oa
          const x2 = b.x + bfx * ob
          const z2 = b.z + bfz * ob
          const d2 = (x2 - x1) * (x2 - x1) + (z2 - z1) * (z2 - z1)
          if (d2 < best) {
            best = d2
            ax = x1
            az = z1
            bx = x2
            bz = z2
          }
        }
      }
      const d = Math.sqrt(best)
      if (d >= 2 * CR || d < 1e-4) continue
      const nx = (bx - ax) / d
      const nz = (bz - az) / d
      const over = 2 * CR - d
      // separate (a moving car stays on its lane; the wreck gives way)
      if (b.crash) {
        a.x -= nx * over * 0.5
        a.z -= nz * over * 0.5
        b.x += nx * over * 0.5
        b.z += nz * over * 0.5
      } else {
        a.x -= nx * over
        a.z -= nz * over
      }
      const A = a.crash
      const bvx = b.crash ? b.crash.vx : b.v * bfx
      const bvz = b.crash ? b.crash.vz : b.v * bfz
      const vrel = (bvx - A.vx) * nx + (bvz - A.vz) * nz
      if (vrel >= -0.5) continue
      const J = (-(1 + CRASH_BOUNCE) * vrel) / 2
      A.vx -= J * nx
      A.vz -= J * nz
      if (J > 0.8) {
        startCrash(b)
        b.crash.vx += J * nx
        b.crash.vz += J * nz
        // spin from where it was hit
        const rx = (ax + bx) / 2 - b.x
        const rz = (az + bz) / 2 - b.z
        b.crash.w += (rz * J * nx - rx * J * nz) / INERTIA
        if (!wrecks.includes(b)) wrecks.push(b)
      }
    }
  }
}

// Puts a wreck back into traffic on a quiet lane far from you
function tow(c, cars) {
  for (let t = 0; t < 40; t++) {
    const e = Math.floor(Math.random() * edges.length)
    const E = edges[e]
    if (Math.hypot(E.sx - player.pos.x, E.sz - player.pos.z) < 150) continue
    if (cars.some((o) => o !== c && o.e === e && o.phase === 0 && o.s < CAR_LEN + 5)) continue
    c.crash = null
    c.e = e
    c.s = 0
    c.phase = 0
    c.turn = null
    c.v = 0
    const ch = nextChoices(e)
    c.next = ch[Math.floor(Math.random() * ch.length)]
    place(c)
    return
  }
}

export function stepTraffic(dt) {
  const cars = sim.cars
  sim.time += dt
  const time = sim.time

  // 0. Knocks from your vehicle
  for (const k of impacts) {
    const c = cars[k.i]
    if (!c) continue
    startCrash(c)
    c.crash.vx += k.vx
    c.crash.vz += k.vz
    c.crash.w += k.w
    c.crash.rest = 0
  }
  impacts.length = 0
  wrecks.length = 0
  for (const c of cars) if (c.crash) wrecks.push(c)

  // 1. Who is in which lane (turning cars already count for the lane they turn into; wrecks are out)
  for (const l of lists) l.length = 0
  for (const c of cars) {
    if (c.crash) continue
    if (c.phase === 0) {
      c.pos = c.s
      lists[c.e].push(c)
    } else {
      c.pos = c.s - c.turn.len
      lists[c.next].push(c)
    }
  }
  for (const l of lists) {
    if (l.length > 1) l.sort((a, b) => a.pos - b.pos)
    for (let k = 0; k < l.length; k++) l[k].idx = k
  }

  // 2. Each car: gap to whatever is ahead, then speed and position
  for (const c of cars) {
    if (c.crash) {
      stepCrashed(c, dt)
      c.braking = Math.floor(time * 1.6) % 2 === 0 // hazard lights
      const far = Math.hypot(c.x - player.pos.x, c.z - player.pos.z) > CRASH_TOW_DIST
      if (c.crash.rest > CRASH_WAIT && (far || c.crash.rest > CRASH_TOW_MAX)) tow(c, cars)
      continue
    }
    let gap = 1e9
    const own = c.phase === 0 ? lists[c.e] : lists[c.next]
    const lead = own[c.idx + 1]
    if (lead) gap = lead.pos - c.pos - CAR_LEN

    let vMax = c.cruise
    if (c.phase === 0) {
      const E = edges[c.e]
      const toStop = E.len - c.s
      const turn = getTurn(c.e, c.next)
      // the queue in the next lane
      if (!lead && toStop < LOOKAHEAD) {
        const nl = lists[c.next]
        if (nl.length) {
          const g = nl[0].pos - (c.s - E.len - turn.len) - CAR_LEN
          if (g < gap) gap = g
          // don't block the crossing: wait at the line if the next lane is backed up
          if (g < CAR_LEN && toStop > 0.5) gap = Math.min(gap, toStop - 0.5 + MIN_GAP)
        }
      }
      // traffic light (on yellow, stop only if there is room to stop)
      const sig = signal(E.b, E.axis, time)
      const canStop = toStop > (c.v * c.v) / (2 * BRAKE) + 1
      if (sig === 2 || (sig === 1 && canStop)) gap = Math.min(gap, toStop - 0.5 + MIN_GAP)
      // slow down before turning
      if (edges[c.next].d !== E.d) vMax = Math.min(vMax, Math.sqrt(TURN_SPEED * TURN_SPEED + BRAKE * toStop))
    } else if (edges[c.next].d !== edges[c.e].d) {
      vMax = Math.min(vMax, TURN_SPEED)
    }

    gap = obstacleGap(c, gap)

    const usable = gap - MIN_GAP
    const vGap = usable <= 0 ? 0 : Math.sqrt(2 * BRAKE * 0.6 * usable)
    const want = Math.min(vMax, vGap)
    const dv = want - c.v
    c.v += Math.max(-BRAKE * 1.5 * dt, Math.min(ACCEL * dt, dv))
    c.braking = dv < -0.3 || c.v < 0.3 // brake lights
    if (c.v < 0 || usable <= 0) c.v = Math.max(0, Math.min(c.v, 0))

    // advance
    c.s += c.v * dt
    if (c.phase === 0 && c.s >= edges[c.e].len) {
      c.s -= edges[c.e].len
      c.turn = getTurn(c.e, c.next)
      c.phase = 1
    }
    if (c.phase === 1 && c.s >= c.turn.len) {
      c.s -= c.turn.len
      c.e = c.next
      c.phase = 0
      c.turn = null
      const ch = nextChoices(c.e)
      c.rand = (c.rand * 9301 + 49297) % 233280
      c.next = ch[Math.floor((c.rand / 233280) * ch.length)]
    }
    place(c)
  }

  if (wrecks.length) bumpWrecks(cars)

  // 3. Publish positions and speeds for collisions
  traffic.n = Math.min(cars.length, traffic.x.length)
  for (let i = 0; i < traffic.n; i++) {
    const c = cars[i]
    traffic.x[i] = c.x
    traffic.z[i] = c.z
    traffic.h[i] = c.h
    traffic.vx[i] = c.crash ? c.crash.vx : c.v * Math.sin(c.h)
    traffic.vz[i] = c.crash ? c.crash.vz : c.v * Math.cos(c.h)
  }
}
