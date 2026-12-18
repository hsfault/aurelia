export const WORLD_SIZE = 2000
export const HALF = WORLD_SIZE / 2
export const CITY_Y = 4 // ground height of the flat city plateau

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

export function noise(x, y) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash(xi, yi)
  const b = hash(xi + 1, yi)
  const c = hash(xi, yi + 1)
  const d = hash(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function fbm(x, y) {
  let amp = 0.5
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < 5; i++) {
    sum += noise(x * freq, y * freq) * amp
    norm += amp
    amp *= 0.5
    freq *= 2
  }
  return sum / norm
}

// Lakes: [x, z, radius]
export const LAKES = [
  [-350, -420, 95],
  [300, 560, 80],
]

export function getHeight(x, z) {
  const r = Math.hypot(x, z) / HALF
  const base = fbm(x * 0.003 + 10, z * 0.003 + 10)
  let h = (base - 0.4) * 60

  // Sea on the east side (beach comes from this slope)
  const sea = smooth(0.3, 0.7, x / HALF)
  // Mountain ring around the border (not over the sea)
  const edge = smooth(0.6, 1.0, r) * (1 - sea)
  h += edge * 110
  h -= sea * 30

  // Lakes
  for (const [lx, lz, lr] of LAKES) {
    const d = Math.hypot(x - lx, z - lz)
    const m = 1 - smooth(lr * 0.5, lr, d)
    h = h * (1 - m) + -6 * m
  }

  // Big flat city plateau (flat out to 380 m, blends out to 600 m)
  const city = 1 - smooth(0.38, 0.6, r)
  h = h * (1 - city) + CITY_Y * city
  return h
}