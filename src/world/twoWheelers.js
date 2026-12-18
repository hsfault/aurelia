import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { colored, tube } from './carModels'

// Built from simple shapes (no model exists for them in the packs). Front = +z.
// Each vehicle is split into parts so wheels can spin and the handlebars can steer:
//   frame (fixed), rear wheel (at rearAxle), front (steers, pivot at head), front wheel (at frontAxle,
//   relative to the pivot), crank (bicycle only, at crankAt)

// ================= Calibration (tune by eye) =================
// Overall size of the two-wheelers (also change wheelR in VEHICLE_CFG, vehicleSim.js, to match)
export const BIKE_SCALE = 1.0
export const MOTO_SCALE = 1.1
export const VEHICLE_SCALE = { bike: BIKE_SCALE, moto: MOTO_SCALE }
// How far the rider's hip joint is above the saddle surface
const HIP_ABOVE_SADDLE = 0.06
// Where the rider's hips sit (vehicle space, already scaled)
export const SEAT = {
  bike: [0, (0.995 + HIP_ABOVE_SADDLE) * BIKE_SCALE, -0.22 * BIKE_SCALE],
  moto: [0, (0.95 + HIP_ABOVE_SADDLE) * MOTO_SCALE, -0.3 * MOTO_SCALE],
}
// How far the handlebars turn when steering (visual only, radians)
export const STEER_VIS = 0.45
export const BIKE_COLOR = '#c0392b'
export const MOTO_COLOR = '#1f5fbf'
// ==============================================================

const DARK = '#1e1e1e'
const METAL = '#9aa0a6'

function wheel(r, tubeR, spokes, rimHex = METAL, hubR = 0.04) {
  const parts = [colored(new THREE.TorusGeometry(r, tubeR, 6, 20).rotateY(Math.PI / 2), DARK)]
  for (let k = 0; k < spokes; k++) {
    const a = (k / spokes) * Math.PI
    parts.push(colored(new THREE.BoxGeometry(0.012, r * 2 - tubeR, 0.012).rotateX(a), rimHex))
  }
  parts.push(colored(new THREE.CylinderGeometry(hubR, hubR, 0.1, 8).rotateZ(Math.PI / 2), METAL))
  return mergeGeometries(parts)
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

// ---------- Bicycle ----------
export function makeBicycle(frame = BIKE_COLOR) {
  const W = 0.34
  const rear = [0, W, -0.55]
  const front = [0, W, 0.55]
  const crank = [0, 0.36, -0.05]
  const seatTop = [0, 0.88, -0.2]
  const head = [0, 0.86, 0.4] // steering pivot
  const parts = [
    tube(rear, crank, 0.025, frame),
    tube([0.06, W, -0.55], seatTop, 0.018, frame),
    tube([-0.06, W, -0.55], seatTop, 0.018, frame),
    tube(crank, seatTop, 0.028, frame),
    tube(crank, head, 0.032, frame),
    tube(seatTop, head, 0.028, frame),
    tube(seatTop, [0, 0.95, -0.22], 0.016, METAL),
    colored(new THREE.BoxGeometry(0.15, 0.05, 0.27).translate(0, 0.97, -0.24), '#2a2a2a'),
    colored(new THREE.BoxGeometry(0.03, 0.06, 0.03).translate(0, 0.8, -0.56), '#ff2a1a'), // rear reflector
  ]
  // front assembly relative to the head pivot
  const fa = sub(front, head)
  const frontParts = [
    tube([0.045, 0, 0], [0.045, fa[1], fa[2]], 0.016, METAL),
    tube([-0.045, 0, 0], [-0.045, fa[1], fa[2]], 0.016, METAL),
    tube([0, -0.02, 0], [0, 0.13, -0.04], 0.02, METAL),
    tube([-0.28, 0.13, -0.05], [0.28, 0.13, -0.05], 0.018, '#2a2a2a'),
    colored(new THREE.CylinderGeometry(0.045, 0.04, 0.08, 10).rotateX(Math.PI / 2).translate(0, 0.02, 0.07), '#dddddd'),
  ]
  const crankParts = [
    colored(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 12).rotateZ(Math.PI / 2).translate(0.06, 0, 0), '#444444'),
    tube([0.08, 0, 0], [0.08, -0.16, 0], 0.014, METAL),
    tube([-0.08, 0, 0], [-0.08, 0.16, 0], 0.014, METAL),
    colored(new THREE.BoxGeometry(0.09, 0.02, 0.06).translate(0.13, -0.16, 0), '#222222'),
    colored(new THREE.BoxGeometry(0.09, 0.02, 0.06).translate(-0.13, 0.16, 0), '#222222'),
  ]
  return {
    frame: mergeGeometries(parts),
    rearWheel: wheel(W, 0.032, 6),
    front: mergeGeometries(frontParts),
    frontWheel: wheel(W, 0.032, 6),
    crank: mergeGeometries(crankParts),
    rearAxle: rear,
    frontAxle: fa,
    head,
    crankAt: crank,
    // lamps (front lamp is on the steering part, relative to the pivot)
    headLamp: [0, 0.02, 0.115],
    tailLamp: [0, 0.8, -0.585],
    beamScale: 0.55,
  }
}

// ---------- Motorbike ----------
export function makeMotorbike(body = MOTO_COLOR) {
  const W = 0.33
  const rear = [0, W, -0.72]
  const front = [0, W, 0.74]
  const head = [0, 1.0, 0.5]
  const box = (w, h, l, x, y, z, hex) => colored(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex)
  const parts = [
    box(0.34, 0.34, 0.5, 0, 0.48, 0.02, '#3a3d42'), // engine
    box(0.28, 0.12, 0.3, 0, 0.38, 0.32, '#2c2f33'),
    box(0.42, 0.26, 0.56, 0, 0.86, 0.2, body), // tank
    box(0.34, 0.1, 0.62, 0, 0.9, -0.3, '#1b1b1b'), // seat
    box(0.3, 0.14, 0.36, 0, 0.86, -0.66, body), // tail
    box(0.24, 0.04, 0.42, 0, 0.72, -0.82, '#1b1b1b'), // rear mudguard
    box(0.44, 0.3, 0.12, 0, 0.6, 0.38, body), // side covers / radiator
    tube(rear, [0.1, 0.48, -0.15], 0.035, '#2c2f33'), // swing arm
    tube(rear, [-0.1, 0.48, -0.15], 0.035, '#2c2f33'),
    tube([0, 0.72, 0.42], head, 0.045, '#2c2f33'), // frame to head
    tube([0.2, 0.36, -0.05], [0.2, 0.46, -0.92], 0.055, '#c9ccd1'), // exhaust
    tube([0.15, 0.48, -0.3], [0.15, 0.34, -0.48], 0.03, '#2c2f33'), // shock
  ]
  const fa = sub(front, head)
  const frontParts = [
    tube([0.1, 0, 0], [0.1, fa[1], fa[2]], 0.035, '#c9ccd1'),
    tube([-0.1, 0, 0], [-0.1, fa[1], fa[2]], 0.035, '#c9ccd1'),
    tube([-0.36, 0.12, -0.1], [0.36, 0.12, -0.1], 0.022, '#2a2a2a'), // handlebar
    tube([0, 0, 0], [0, 0.12, -0.08], 0.03, '#2a2a2a'),
    colored(new THREE.CylinderGeometry(0.12, 0.1, 0.12, 14).rotateX(Math.PI / 2).translate(0, -0.08, 0.14), '#2a2a2a'), // lamp housing
    colored(new THREE.BoxGeometry(0.2, 0.04, 0.4).translate(0, fa[1] + W + 0.06, fa[2]), body), // front mudguard
    colored(new THREE.BoxGeometry(0.26, 0.2, 0.06).translate(0, 0.12, 0.08), '#88a0b8'), // little screen
  ]
  return {
    frame: mergeGeometries(parts),
    rearWheel: wheel(W, 0.09, 5, '#55595f', 0.08),
    front: mergeGeometries(frontParts),
    frontWheel: wheel(W, 0.09, 5, '#55595f', 0.08),
    crank: null,
    rearAxle: rear,
    frontAxle: fa,
    head,
    crankAt: null,
    headLamp: [0, -0.08, 0.205],
    tailLamp: [0, 0.86, -0.85],
    beamScale: 0.85,
  }
}
