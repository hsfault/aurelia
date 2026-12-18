import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { sky } from '../systems/skyState'
import { CAR_LENGTH } from './carModels'

// ================= Calibration (tune by eye) =================
// Lamp positions on the car models (x = sideways from the centre, y = height). Front is +z.
export const HEAD_X = 0.62
export const HEAD_Y = 0.72
export const TAIL_X = 0.66
export const TAIL_Y = 0.82
// Light cone in front of each headlight: length, end radius, downward tilt (radians), brightness
export const BEAM_LEN = 11
export const BEAM_END_R = 2.0
export const BEAM_TILT = 0.1
export const BEAM_ALPHA = 0.16
// Pool of light on the road ahead: distance in front of the car, size, brightness
export const POOL_AHEAD = 7.5
export const POOL_W = 2.6
export const POOL_L = 5.5
export const POOL_ALPHA = 0.3
// Colours
const HEAD_COL = new THREE.Color('#fff1cf')
const TAIL_COL = new THREE.Color('#ff1a12')
const BEAM_COL = new THREE.Color('#ffe7b0')
// ==============================================================

// How dark it is: 0 = day, 1 = night (same rule as the street lamps)
export function nightAmount() {
  const t = Math.min(1, Math.max(0, (sky.sunDir.y + 0.04) / 0.18))
  return 1 - t * t * (3 - 2 * t)
}

function paint(geo, col, alpha = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo
  const n = g.attributes.position.count
  const a = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b, alpha], i * 4)
  g.setAttribute('color', new THREE.BufferAttribute(a, 4))
  if (g.attributes.uv) g.deleteAttribute('uv')
  return g
}

// Two lamp discs (front) for a vehicle of the given half length; x = lamp offsets
export function makeHeadLamps(xs = [HEAD_X, -HEAD_X], y = HEAD_Y, z = CAR_LENGTH / 2 + 0.02, r = 0.13) {
  return mergeGeometries(xs.map((x) => paint(new THREE.CircleGeometry(r, 12).translate(x, y, z), HEAD_COL)))
}

export function makeTailLamps(xs = [TAIL_X, -TAIL_X], y = TAIL_Y, z = -CAR_LENGTH / 2 - 0.02, w = 0.34, h = 0.14) {
  return mergeGeometries(
    xs.map((x) => paint(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(x, y, z), TAIL_COL))
  )
}

// Fading cone from a lamp, pointing forward (+z) and slightly down
function cone(x, y, z, len, r0, r1) {
  const g = new THREE.CylinderGeometry(r1, r0, len, 12, 1, true)
  // cylinder axis is y: top (y = +len/2) gets r1 (far end), bottom gets r0 (lamp)
  const pos = g.attributes.position
  const n = pos.count
  const col = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const t = (pos.getY(i) + len / 2) / len // 0 at the lamp, 1 at the far end
    const a = BEAM_ALPHA * (1 - t) * (1 - t)
    col.set([BEAM_COL.r, BEAM_COL.g, BEAM_COL.b, a], i * 4)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4))
  g.deleteAttribute('uv')
  g.translate(0, len / 2, 0)
  g.rotateX(Math.PI / 2 + BEAM_TILT) // +y axis -> forward (+z), tipped down
  g.translate(x, y, z)
  return g.toNonIndexed()
}

function pool(z, w, l, y = 0.06) {
  const seg = 18
  const pos = [0, y, z]
  const col = [BEAM_COL.r, BEAM_COL.g, BEAM_COL.b, POOL_ALPHA]
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2
    pos.push(Math.cos(a) * w, y, z + Math.sin(a) * l)
    col.push(BEAM_COL.r, BEAM_COL.g, BEAM_COL.b, 0)
  }
  const idx = []
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g.toNonIndexed()
}

// Light beams + road pool for one vehicle. scale < 1 for bikes.
export function makeBeams(xs = [HEAD_X, -HEAD_X], y = HEAD_Y, z = CAR_LENGTH / 2, scale = 1) {
  const parts = xs.map((x) => cone(x, y, z, BEAM_LEN * scale, 0.1, BEAM_END_R * scale))
  parts.push(pool(z + POOL_AHEAD * scale, POOL_W * scale, POOL_L * scale))
  for (const p of parts) if (!p.attributes.normal) p.computeVertexNormals()
  return mergeGeometries(parts)
}

// Materials: lamps glow (not affected by light); beams add light on top of the scene
export function makeLampMaterial() {
  return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
}

export function makeBeamMaterial() {
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  })
}

// Instance brightness for lamps (multiplies the lamp colour)
export const LAMP_DAY = 0.35 // headlights by day (unlit glass look)
export const TAIL_DAY = 0.35
export const TAIL_NIGHT = 0.9
export const TAIL_BRAKE = 1.8
