// Shared, mutable road state (no React state in the frame loop)
import { WORLD_SCALE } from '../world/worldScale'

// Pedestrians (written by Npcs every frame) so cars can brake for them
export const peds = { x: new Float32Array(512), z: new Float32Array(512), n: 0 }

// AI cars (written by the traffic sim every frame), used for collisions with you and your vehicle
// (cars are drawn WORLD_SCALE times their 4.4 m model size)
export const CAR_HALF_LEN = 2.2 * WORLD_SCALE
export const CAR_HALF_WID = 0.95 * WORLD_SCALE
export const traffic = {
  x: new Float32Array(256),
  z: new Float32Array(256),
  h: new Float32Array(256), // heading
  vx: new Float32Array(256), // velocity (m/s)
  vz: new Float32Array(256),
  n: 0,
}

// Knocks from your vehicle onto AI cars ({ i, vx, vz, w }); the traffic sim applies and clears them
export const impacts = []

// Camera shake after a hard crash (set by the vehicle sim, fades out in the camera)
export const shake = { amount: 0 }

// Drivable vehicles: { kind: 'car' | 'bike', x, y, z, h, v, pitch, roll }
export const vehicles = []

// drive.index = which vehicle you are in (-1 = on foot); prompt = what E would do right now
export const drive = { index: -1, prompt: null, speed: 0 }

const out = { x: 0, z: 0, hit: false, idx: -1 }

// Pushes a circle (x, z, r) out of every AI car (cars are rotated boxes)
export function collideCars(x, z, r) {
  out.hit = false
  out.idx = -1
  const reach = CAR_HALF_LEN + r
  for (let i = 0; i < traffic.n; i++) {
    const dx = x - traffic.x[i]
    const dz = z - traffic.z[i]
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue
    const fx = Math.sin(traffic.h[i])
    const fz = Math.cos(traffic.h[i])
    // local: lw = across the car (left), ll = along the car (forward)
    const lw = dx * fz - dz * fx
    const ll = dx * fx + dz * fz
    const cw = Math.max(-CAR_HALF_WID, Math.min(lw, CAR_HALF_WID))
    const cl = Math.max(-CAR_HALF_LEN, Math.min(ll, CAR_HALF_LEN))
    const ow = lw - cw
    const ol = ll - cl
    const d2 = ow * ow + ol * ol
    if (d2 > r * r) continue
    let nw
    let nl
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2)
      nw = lw + (ow / d) * (r - d)
      nl = ll + (ol / d) * (r - d)
    } else if (CAR_HALF_WID - Math.abs(lw) < CAR_HALF_LEN - Math.abs(ll)) {
      nw = Math.sign(lw || 1) * (CAR_HALF_WID + r)
      nl = ll
    } else {
      nw = lw
      nl = Math.sign(ll || 1) * (CAR_HALF_LEN + r)
    }
    x = traffic.x[i] + nw * fz + nl * fx
    z = traffic.z[i] - nw * fx + nl * fz
    out.hit = true
    out.idx = i
  }
  out.x = x
  out.z = z
  return out
}
