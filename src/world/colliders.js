import { CABIN, LIGHTHOUSE } from './landmarks'

// Rotated boxes (hw/hd = half width/depth) and circles.
// Landmarks are fixed; farm colliders are added at runtime once the models are loaded
// (see setFarmColliders), because their sizes come from the baked models.
const prepBox = (b) => {
  const cs = Math.cos(b.rotY)
  const sn = Math.sin(b.rotY)
  return {
    x: b.x,
    z: b.z,
    cs,
    sn,
    hw: b.hw,
    hd: b.hd,
    // half size of the box's world-axis bounds, for a quick reject
    ex: Math.abs(cs) * b.hw + Math.abs(sn) * b.hd,
    ez: Math.abs(sn) * b.hw + Math.abs(cs) * b.hd,
  }
}

const baseBoxes = [{ x: CABIN.x, z: CABIN.z, rotY: CABIN.rotY, hw: 3.2, hd: 3.2 }].map(prepBox)
const baseCircles = [{ x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, r: 3.9 }]

const boxes = [...baseBoxes]
const circles = [...baseCircles]

// Replaces the farm colliders. boxes: { x, z, rotY, hw, hd }, circles: { x, z, r }
export function setFarmColliders(farmBoxes, farmCircles) {
  boxes.length = 0
  boxes.push(...baseBoxes, ...farmBoxes.map(prepBox))
  circles.length = 0
  circles.push(...baseCircles, ...farmCircles)
}

const out = { x: 0, z: 0 }

// Pushes a circle (x, z, r) out of every landmark
export function collideStatic(x, z, r) {
  for (const b of boxes) {
    const dx = x - b.x
    const dz = z - b.z
    if (Math.abs(dx) > b.ex + r || Math.abs(dz) > b.ez + r) continue
    const lx = dx * b.cs - dz * b.sn
    const lz = dx * b.sn + dz * b.cs
    if (Math.abs(lx) > b.hw + r || Math.abs(lz) > b.hd + r) continue

    const px = Math.max(-b.hw, Math.min(lx, b.hw))
    const pz = Math.max(-b.hd, Math.min(lz, b.hd))
    const ox = lx - px
    const oz = lz - pz
    const d2 = ox * ox + oz * oz
    if (d2 > r * r) continue

    let nlx = lx
    let nlz = lz
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2)
      const k = (r - d) / d
      nlx += ox * k
      nlz += oz * k
    } else {
      const gx = b.hw - Math.abs(lx)
      const gz = b.hd - Math.abs(lz)
      if (gx < gz) nlx = Math.sign(lx || 1) * (b.hw + r)
      else nlz = Math.sign(lz || 1) * (b.hd + r)
    }
    x = b.x + nlx * b.cs + nlz * b.sn
    z = b.z - nlx * b.sn + nlz * b.cs
  }

  for (const c of circles) {
    const dx = x - c.x
    const dz = z - c.z
    const min = c.r + r
    if (Math.abs(dx) > min || Math.abs(dz) > min) continue
    const d = Math.hypot(dx, dz)
    if (d < min) {
      if (d > 1e-6) {
        x = c.x + (dx / d) * min
        z = c.z + (dz / d) * min
      } else {
        x = c.x + min
      }
    }
  }

  out.x = x
  out.z = z
  return out
}

export function pointInStatic(x, z, m = 0) {
  for (const b of boxes) {
    const dx = x - b.x
    const dz = z - b.z
    if (Math.abs(dx) > b.ex + m || Math.abs(dz) > b.ez + m) continue
    const lx = dx * b.cs - dz * b.sn
    const lz = dx * b.sn + dz * b.cs
    if (Math.abs(lx) < b.hw + m && Math.abs(lz) < b.hd + m) return true
  }
  for (const c of circles) {
    if (Math.hypot(x - c.x, z - c.z) < c.r + m) return true
  }
  return false
}