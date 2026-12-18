import { getHeight, HALF } from './heightmap'
import { collide, pointInBuilding } from './cityLayout'
import { collideStatic, pointInStatic } from './colliders'
import { PARK_OFF } from './trafficNet'
import { ROAD_W } from './cityLayout'
import { WORLD_SCALE as WS } from './worldScale'
import { vehicles, drive, collideCars, traffic, impacts, shake } from '../systems/roadState'
import { player } from '../systems/playerState'
import { input, getMove } from '../systems/input'
import { dev } from '../systems/devTools'
import { loadSaved } from '../systems/saveState'

// ================= Calibration (tune by eye) =================
// max/rev = top speed forward/backward (m/s), acc/brake (m/s²), drag = coasting slow-down,
// turn = steering strength, r = collision radius, len = length, enter = how close you must be for E,
// camDist/camH = chase camera distance and look height, exitSide = where you step out
// lean = how far two-wheelers lean into turns (1 = like a real bike), wheelR = wheel radius (for spinning wheels)
// mass = how hard it hits in a crash (traffic cars are 1)
// The car's sizes grow with WORLD_SCALE (worldScale.js); the bikes' with BIKE_SCALE / MOTO_SCALE (twoWheelers.js)
export const VEHICLE_CFG = {
  car: { max: 30, rev: 8, acc: 8, brake: 16, drag: 1.8, turn: 1.9, r: 1.0 * WS, len: 4.4 * WS, wid: 1.9 * WS, enter: 3.4 * WS, camDist: 9 * WS, camH: 2.0 * WS, exitSide: 2.0 * WS, lean: 0, wheelR: 0.34 * WS, mass: 1 },
  // bicycle (wheelR = 0.34 x BIKE_SCALE)
  bike: { max: 12, rev: 2, acc: 5, brake: 9, drag: 0.7, turn: 2.2, r: 0.5, len: 1.9, wid: 0.55, enter: 2.4, camDist: 6, camH: 1.8, exitSide: 1.1, lean: 1.0, wheelR: 0.34, mass: 0.12 },
  // motorbike (wheelR = 0.33 x MOTO_SCALE)
  moto: { max: 34, rev: 2.5, acc: 10, brake: 15, drag: 1.2, turn: 2.0, r: 0.6, len: 2.3, wid: 0.75, enter: 2.6, camDist: 7.5, camH: 1.8, exitSide: 1.2, lean: 1.1, wheelR: 0.36, mass: 0.25 },
}
// Crashes: bounciness (0 = dead stop, 1 = full bounce), the slowest hit that counts as a crash (m/s),
// how much a hit spins the cars around, and how much the camera shakes on a hard hit (metres; 0 = never)
const CRASH_BOUNCE = 0.3
const CRASH_MIN = 2.5
const CRASH_SPIN = 0.7
const CRASH_SHAKE = 0.25
// Two-wheelers: max lean angle (radians) and how quickly they lean over
const MAX_LEAN = 0.5
const LEAN_RATE = 5
// How high the rider's feet are above the ground on a two-wheeler (only for the simple fallback character)
export const RIDER_Y = 0.18
// Where the vehicles are parked at the start and when you press H (next to the spawn crossing)
const START = [
  { kind: 'car', x: 30, z: -PARK_OFF, h: Math.PI / 2 },
  { kind: 'bike', x: 21, z: -(ROAD_W / 2 - 0.8), h: Math.PI / 2 },
  { kind: 'moto', x: 17, z: -PARK_OFF, h: Math.PI / 2 },
]
// ==============================================================

// Restore where you left them
{
  const saved = loadSaved()?.veh
  START.forEach((s, i) => {
    const sv = Array.isArray(saved) ? saved.find((v, k) => v && v.k === s.kind && k === i) : null
    const ok = sv && Number.isFinite(sv.x) && Number.isFinite(sv.z) && Number.isFinite(sv.h)
    const x = ok ? sv.x : s.x
    const z = ok ? sv.z : s.z
    vehicles.push({ kind: s.kind, x, z, y: getHeight(x, z), h: ok ? sv.h : s.h, v: 0, steer: 0, pitch: 0, roll: 0, wheel: 0, crank: 0, brake: false, spin: 0, hitCool: 0 })
  })
}

// H: everything goes back to its parking spot (you get out first)
export function resetVehicles() {
  if (drive.index >= 0) {
    drive.index = -1
    drive.speed = 0
    player.hidden = false
  }
  START.forEach((s, i) => {
    const V = vehicles[i]
    if (!V) return
    V.x = s.x
    V.z = s.z
    V.h = s.h
    V.y = getHeight(s.x, s.z)
    V.v = 0
    V.steer = 0
    V.spin = 0
    V.pitch = 0
    V.roll = 0
  })
}

const last = { x: 0, z: 0 }

const blocked = (x, z, m) =>
  pointInBuilding(x, z, m) || pointInStatic(x, z, m) || getHeight(x, z) < -0.4

// E: get in the nearest vehicle, or get out of the one you are in
export function toggleVehicle() {
  if (drive.index >= 0) {
    const V = vehicles[drive.index]
    const cfg = VEHICLE_CFG[V.kind]
    const fx = Math.sin(V.h)
    const fz = Math.cos(V.h)
    const lx = fz // left of the vehicle
    const lz = -fx
    const spots = [
      [lx * cfg.exitSide, lz * cfg.exitSide],
      [-lx * cfg.exitSide, -lz * cfg.exitSide],
      [-fx * (cfg.len / 2 + 1), -fz * (cfg.len / 2 + 1)],
      [fx * (cfg.len / 2 + 1), fz * (cfg.len / 2 + 1)],
    ]
    let px = V.x + spots[0][0]
    let pz = V.z + spots[0][1]
    for (const [ox, oz] of spots) {
      if (!blocked(V.x + ox, V.z + oz, 0.5)) {
        px = V.x + ox
        pz = V.z + oz
        break
      }
    }
    V.v = 0
    V.brake = false
    drive.index = -1
    drive.speed = 0
    player.hidden = false
    player.riding = null
    player.pos.set(px, getHeight(px, pz), pz)
    player.speed = 0
    return
  }
  const i = nearestVehicle()
  if (i < 0) return
  drive.index = i
  player.hidden = vehicles[i].kind === 'car'
  player.riding = vehicles[i].kind
  writePlayer(vehicles[i])
}

function nearestVehicle() {
  let best = -1
  let bd = 1e9
  vehicles.forEach((V, i) => {
    const d = Math.hypot(V.x - player.pos.x, V.z - player.pos.z)
    if (d < VEHICLE_CFG[V.kind].enter && d < bd) {
      bd = d
      best = i
    }
  })
  return best
}

function writePlayer(V) {
  player.pos.set(V.x, V.y + (V.kind !== 'car' ? RIDER_Y : 0), V.z)
  player.facing = V.h
  player.speed = Math.abs(V.v)
  player.grounded = true
  last.x = V.x
  last.z = V.z
}

// Moves the circle (x, z) out of everything solid; returns how far it was pushed
// (car = which AI car it hit, -1 = none)
const push = { x: 0, z: 0, d: 0, car: -1 }
function solve(x, z, r) {
  let c = collide(x, z, r)
  let nx = c.x
  let nz = c.z
  c = collideStatic(nx, nz, r)
  nx = c.x
  nz = c.z
  const cc = collideCars(nx, nz, r)
  push.car = cc.hit ? cc.idx : -1
  nx = cc.x
  nz = cc.z
  push.x = nx - x
  push.z = nz - z
  push.d = Math.hypot(push.x, push.z)
  return push
}

// A hit: bounce off walls, and trade a shove with an AI car (heavier vehicles shove harder).
// o = where along the vehicle it was hit (metres in front of the centre). Returns true if it was a crash.
function impact(V, cfg, p, o) {
  const nx = p.x / p.d // points away from what was hit
  const nz = p.z / p.d
  const fx = Math.sin(V.h)
  const fz = Math.cos(V.h)
  const vx = V.v * fx
  const vz = V.v * fz
  const car = p.car
  const ox = car >= 0 ? traffic.vx[car] : 0
  const oz = car >= 0 ? traffic.vz[car] : 0
  const vrel = (vx - ox) * nx + (vz - oz) * nz
  if (vrel > -CRASH_MIN) return false
  const mp = cfg.mass
  const J = (-(1 + CRASH_BOUNCE) * vrel) / (1 / mp + (car >= 0 ? 1 : 0))
  // you
  const wx = vx + (J / mp) * nx
  const wz = vz + (J / mp) * nz
  V.v = wx * fx + wz * fz
  const inertia = (cfg.len * cfg.len + cfg.wid * cfg.wid) / 12
  const rx = fx * o
  const rz = fz * o
  V.spin += (CRASH_SPIN * (rz * J * nx - rx * J * nz)) / (mp * inertia)
  V.spin = Math.max(-4, Math.min(4, V.spin))
  // the AI car
  if (car >= 0) {
    const cx = V.x + rx - traffic.x[car]
    const cz = V.z + rz - traffic.z[car]
    impacts.push({ i: car, vx: -J * nx, vz: -J * nz, w: CRASH_SPIN * ((cz * -J * nx - cx * -J * nz) / 3) })
  }
  shake.amount = Math.max(shake.amount, Math.min(1, -vrel / 15) * CRASH_SHAKE)
  V.hitCool = 0.25
  return true
}

export function stepVehicles(dt) {
  // Prompt for the HUD
  drive.prompt = drive.index >= 0 ? 'exit' : (vehicles[nearestVehicle()]?.kind ?? null)

  // Parked vehicles settle on the ground
  for (let i = 0; i < vehicles.length; i++) {
    if (i === drive.index) continue
    const V = vehicles[i]
    V.y = getHeight(V.x, V.z)
    V.roll = V.kind === 'car' ? 0 : 0.12 // two-wheelers lean on their stand
    V.brake = false
  }
  if (drive.index < 0) return

  const V = vehicles[drive.index]
  const cfg = VEHICLE_CFG[V.kind]

  // Teleported (N): leave the vehicle where it is
  if (Math.hypot(player.pos.x - last.x, player.pos.z - last.z) > 3) {
    V.v = 0
    drive.index = -1
    drive.speed = 0
    player.hidden = false
    player.riding = null
    return
  }

  const mul = dev.speedMul
  const m = getMove()
  const throttle = m.y
  const handbrake = input.keys.Space || input.jump
  const max = cfg.max * mul

  if (throttle > 0.1) {
    if (V.v < -0.3) V.v += cfg.brake * dt * mul
    else V.v = Math.min(max, V.v + cfg.acc * mul * dt * (1 - 0.5 * (V.v / max)))
  } else if (throttle < -0.1) {
    if (V.v > 0.3) V.v -= cfg.brake * dt * mul
    else V.v = Math.max(-cfg.rev * mul, V.v - cfg.acc * 0.6 * mul * dt)
  } else {
    const d = (cfg.drag + 0.004 * V.v * V.v) * dt * mul
    V.v -= Math.sign(V.v) * Math.min(Math.abs(V.v), d)
  }
  if (handbrake) V.v -= Math.sign(V.v) * Math.min(Math.abs(V.v), cfg.brake * 1.2 * dt * mul)
  V.brake = handbrake || (throttle < -0.1 && V.v > 0.3) || (throttle > 0.1 && V.v < -0.3)

  // Steering: smoothed, needs movement, gets gentler at high speed
  V.steer += (-m.x - V.steer) * (1 - Math.exp(-8 * dt))
  const sp = V.v / mul
  const yawRate = (V.steer * cfg.turn * Math.max(-1, Math.min(1, sp / 4))) / (1 + Math.abs(sp) / (cfg.max * 0.7))
  V.h += (yawRate + V.spin) * dt
  V.spin *= Math.exp(-3 * dt) // a crash spin dies away
  V.hitCool = Math.max(0, V.hitCool - dt)

  // Move in small steps so fast speeds can't go through walls
  const fx = Math.sin(V.h)
  const fz = Math.cos(V.h)
  const steps = Math.max(1, Math.ceil((Math.abs(V.v) * dt) / 0.35))
  const sdt = dt / steps
  const half = cfg.len / 2 - cfg.r
  let hit = false
  let crashed = V.hitCool > 0
  for (let k = 0; k < steps; k++) {
    let nx = V.x + fx * V.v * sdt
    let nz = V.z + fz * V.v * sdt
    nx = Math.max(-HALF + 20, Math.min(HALF - 20, nx))
    nz = Math.max(-HALF + 20, Math.min(HALF - 20, nz))
    // front and back circles (a single one for the bike)
    for (const o of half > 0.05 ? [half, -half] : [0]) {
      const p = solve(nx + fx * o, nz + fz * o, cfg.r)
      if (p.d > 0.001) {
        nx += p.x
        nz += p.z
        hit = true
        if (!crashed) crashed = impact(V, cfg, p, o)
      }
    }
    if (getHeight(nx + fx * Math.sign(V.v || 1) * cfg.len * 0.5, nz + fz * Math.sign(V.v || 1) * cfg.len * 0.5) < -0.6) {
      V.v = 0 // don't drive into deep water
      break
    }
    V.x = nx
    V.z = nz
  }
  if (hit) V.v *= Math.exp(-6 * dt)

  // Follow the ground: height, nose up/down, side tilt
  const hl = cfg.len / 2
  const hw = cfg.wid / 2
  const hf = getHeight(V.x + fx * hl, V.z + fz * hl)
  const hb = getHeight(V.x - fx * hl, V.z - fz * hl)
  const hL = getHeight(V.x + fz * hw, V.z - fx * hw)
  const hR = getHeight(V.x - fz * hw, V.z + fx * hw)
  V.y = Math.max((hf + hb) / 2, getHeight(V.x, V.z))
  V.pitch = Math.atan2(hb - hf, cfg.len)
  if (V.kind !== 'car') {
    // lean into the turn (more lean at speed), upright when stopped
    const lean = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, -Math.atan((yawRate * Math.abs(sp)) / 9.8) * cfg.lean))
    V.roll += (lean - V.roll) * (1 - Math.exp(-LEAN_RATE * dt))
  } else {
    V.roll = Math.atan2(hL - hR, cfg.wid)
  }
  // wheels spin with the distance travelled; the bicycle crank turns with the rear wheel
  V.wheel += (V.v * dt) / cfg.wheelR
  if (V.kind === 'bike') V.crank += (V.v * dt) / 2.1

  drive.speed = V.v
  writePlayer(V)
}
