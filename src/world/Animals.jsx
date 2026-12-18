import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ell, cyl, cone, merge } from '../characters/geoKit'
import { nodes, randomNodeId } from '../characters/npcGraph'
import { getHeight, LAKES } from './heightmap'
import { eastShore, BARN } from './landmarks'
import { FARMSTEADS } from './farmLayout'
import { animalState } from './animalState'
import { player } from '../systems/playerState'
import { sky } from '../systems/skyState'
import { QUALITY } from '../systems/quality'

const W = '#ffffff'
const PI = Math.PI
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0)
const rnd = (a, b) => a + Math.random() * (b - a)
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
const lerpAngle = (a, b, k) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a))
  return a + d * k
}
const land = (x, z, lo = 2.4, hi = 60) => {
  const h = getHeight(x, z)
  return h > lo && h < hi
}
const water = (x, z) => getHeight(x, z) < -0.4

// ---------- Animal shapes (forward = +z, feet on y = 0) ----------
const pigeonGeo = () =>
  merge([
    ell(0.1, 0.085, 0.17, 0, 0.17, 0, W),
    ell(0.05, 0.05, 0.055, 0, 0.27, 0.14, W),
    cone(0.013, 0.05, 0, 0.265, 0.2, '#e8c050', [PI / 2, 0, 0], 5),
    ell(0.045, 0.014, 0.1, 0, 0.18, -0.2, '#666666'),
    ell(0.016, 0.07, 0.14, 0.095, 0.19, -0.01, '#dddddd'),
    ell(0.016, 0.07, 0.14, -0.095, 0.19, -0.01, '#dddddd'),
    ell(0.012, 0.012, 0.012, 0.03, 0.29, 0.18, '#111111', [5, 4]),
    ell(0.012, 0.012, 0.012, -0.03, 0.29, 0.18, '#111111', [5, 4]),
    cyl(0.006, 0.006, 0.1, 0.03, 0.05, 0, '#d88899', [0, 0, 0], 4),
    cyl(0.006, 0.006, 0.1, -0.03, 0.05, 0, '#d88899', [0, 0, 0], 4),
  ])

const catGeo = () =>
  merge([
    ell(0.12, 0.12, 0.27, 0, 0.28, 0, W),
    ell(0.1, 0.09, 0.09, 0, 0.4, 0.3, W),
    cone(0.032, 0.075, 0.055, 0.5, 0.3, W, [0, 0, -0.15], 4),
    cone(0.032, 0.075, -0.055, 0.5, 0.3, W, [0, 0, 0.15], 4),
    ell(0.014, 0.014, 0.01, 0.04, 0.42, 0.38, '#222222', [5, 4]),
    ell(0.014, 0.014, 0.01, -0.04, 0.42, 0.38, '#222222', [5, 4]),
    ell(0.014, 0.01, 0.01, 0, 0.39, 0.39, '#e8a0a0', [5, 4]),
    cyl(0.02, 0.014, 0.36, 0, 0.4, -0.4, W, [-0.9, 0, 0]),
    cyl(0.032, 0.026, 0.2, 0.075, 0.1, 0.17, W),
    cyl(0.032, 0.026, 0.2, -0.075, 0.1, 0.17, W),
    cyl(0.032, 0.026, 0.2, 0.075, 0.1, -0.17, W),
    cyl(0.032, 0.026, 0.2, -0.075, 0.1, -0.17, W),
  ])

const dogGeo = () =>
  merge([
    ell(0.15, 0.16, 0.34, 0, 0.45, 0, W),
    ell(0.12, 0.11, 0.13, 0, 0.62, 0.4, W),
    ell(0.06, 0.055, 0.09, 0, 0.57, 0.53, '#e8dccf'),
    ell(0.02, 0.016, 0.016, 0, 0.59, 0.62, '#111111', [5, 4]),
    ell(0.04, 0.09, 0.025, 0.09, 0.64, 0.34, '#8a6a4a', [6, 5], [0, 0, -0.3]),
    ell(0.04, 0.09, 0.025, -0.09, 0.64, 0.34, '#8a6a4a', [6, 5], [0, 0, 0.3]),
    ell(0.015, 0.015, 0.012, 0.05, 0.66, 0.5, '#111111', [5, 4]),
    ell(0.015, 0.015, 0.012, -0.05, 0.66, 0.5, '#111111', [5, 4]),
    cyl(0.03, 0.02, 0.3, 0, 0.58, -0.42, W, [-0.6, 0, 0]),
    cyl(0.05, 0.04, 0.35, 0.09, 0.18, 0.22, W),
    cyl(0.05, 0.04, 0.35, -0.09, 0.18, 0.22, W),
    cyl(0.05, 0.04, 0.35, 0.09, 0.18, -0.22, W),
    cyl(0.05, 0.04, 0.35, -0.09, 0.18, -0.22, W),
  ])

const rabbitGeo = () =>
  merge([
    ell(0.1, 0.095, 0.17, 0, 0.15, 0, W),
    ell(0.065, 0.06, 0.075, 0, 0.25, 0.17, W),
    ell(0.022, 0.1, 0.012, 0.03, 0.38, 0.14, W, [8, 6], [-0.25, 0, 0.1]),
    ell(0.022, 0.1, 0.012, -0.03, 0.38, 0.14, W, [8, 6], [-0.25, 0, -0.1]),
    ell(0.04, 0.04, 0.04, 0, 0.19, -0.18, '#ffffff'),
    ell(0.035, 0.06, 0.09, 0.075, 0.08, -0.08, W),
    ell(0.035, 0.06, 0.09, -0.075, 0.08, -0.08, W),
    cyl(0.02, 0.018, 0.12, 0.045, 0.06, 0.1, W),
    cyl(0.02, 0.018, 0.12, -0.045, 0.06, 0.1, W),
    ell(0.012, 0.012, 0.01, 0.035, 0.27, 0.23, '#111111', [5, 4]),
    ell(0.012, 0.012, 0.01, -0.035, 0.27, 0.23, '#111111', [5, 4]),
  ])

const deerGeo = () =>
  merge([
    ell(0.25, 0.27, 0.55, 0, 0.98, 0, W, [12, 8]),
    cyl(0.09, 0.065, 0.5, 0, 1.27, 0.52, W, [-0.65, 0, 0], 7),
    ell(0.09, 0.1, 0.18, 0, 1.5, 0.78, W, [10, 8]),
    ell(0.04, 0.04, 0.04, 0, 1.44, 0.95, '#222222', [6, 5]),
    ell(0.05, 0.02, 0.1, 0.1, 1.6, 0.7, W, [6, 5], [0, 0, 0.5]),
    ell(0.05, 0.02, 0.1, -0.1, 1.6, 0.7, W, [6, 5], [0, 0, -0.5]),
    cyl(0.012, 0.008, 0.35, 0.06, 1.78, 0.68, '#8a7456', [0.2, 0, -0.35], 4),
    cyl(0.012, 0.008, 0.35, -0.06, 1.78, 0.68, '#8a7456', [0.2, 0, 0.35], 4),
    ell(0.04, 0.07, 0.04, 0, 1.12, -0.58, '#f0e6d8'),
    ell(0.014, 0.014, 0.012, 0.06, 1.53, 0.88, '#111111', [5, 4]),
    ell(0.014, 0.014, 0.012, -0.06, 1.53, 0.88, '#111111', [5, 4]),
    cyl(0.055, 0.032, 0.8, 0.15, 0.42, 0.4, W),
    cyl(0.055, 0.032, 0.8, -0.15, 0.42, 0.4, W),
    cyl(0.055, 0.032, 0.8, 0.15, 0.42, -0.4, W),
    cyl(0.055, 0.032, 0.8, -0.15, 0.42, -0.4, W),
  ])

const cowGeo = () =>
  merge([
    ell(0.5, 0.46, 0.95, 0, 1.05, 0, W, [12, 8]),
    ell(0.3, 0.28, 0.32, 0.32, 1.3, 0.3, '#2a2a2a', [8, 6]),
    ell(0.32, 0.3, 0.3, -0.35, 1.2, -0.35, '#2a2a2a', [8, 6]),
    ell(0.25, 0.24, 0.28, 0.3, 1.0, -0.5, '#2a2a2a', [8, 6]),
    ell(0.22, 0.2, 0.24, -0.3, 1.35, 0.5, '#2a2a2a', [8, 6]),
    ell(0.2, 0.2, 0.27, 0, 1.15, 1.05, W),
    ell(0.14, 0.12, 0.11, 0, 1.05, 1.27, '#e9b4ac'),
    cone(0.03, 0.16, 0.14, 1.38, 1.0, '#efe8d6', [0, 0, -0.5], 5),
    cone(0.03, 0.16, -0.14, 1.38, 1.0, '#efe8d6', [0, 0, 0.5], 5),
    ell(0.07, 0.03, 0.1, 0.22, 1.28, 0.98, W, [6, 5], [0, 0, 0.3]),
    ell(0.07, 0.03, 0.1, -0.22, 1.28, 0.98, W, [6, 5], [0, 0, -0.3]),
    ell(0.02, 0.02, 0.015, 0.1, 1.22, 1.24, '#111111', [5, 4]),
    ell(0.02, 0.02, 0.015, -0.1, 1.22, 1.24, '#111111', [5, 4]),
    ell(0.12, 0.1, 0.14, 0, 0.62, -0.45, '#e9b4ac'),
    cyl(0.09, 0.07, 0.8, 0.3, 0.4, 0.6, W),
    cyl(0.09, 0.07, 0.8, -0.3, 0.4, 0.6, W),
    cyl(0.09, 0.07, 0.8, 0.3, 0.4, -0.6, W),
    cyl(0.09, 0.07, 0.8, -0.3, 0.4, -0.6, W),
    cyl(0.02, 0.015, 0.8, 0, 0.95, -1.0, W, [0.15, 0, 0], 5),
  ])

const duckGeo = () =>
  merge([
    ell(0.14, 0.1, 0.22, 0, 0.13, 0, '#8b6b4a'),
    ell(0.065, 0.065, 0.07, 0, 0.28, 0.18, '#2e7d4f'),
    ell(0.055, 0.015, 0.055, 0, 0.22, 0.14, '#f4f4f4'),
    cone(0.025, 0.07, 0, 0.27, 0.26, '#e8c050', [PI / 2, 0, 0], 5),
    ell(0.02, 0.07, 0.14, 0.12, 0.16, -0.02, '#6b563f'),
    ell(0.02, 0.07, 0.14, -0.12, 0.16, -0.02, '#6b563f'),
    ell(0.04, 0.02, 0.07, 0, 0.17, -0.22, '#4a3a2a'),
    ell(0.012, 0.012, 0.01, 0.04, 0.3, 0.23, '#111111', [5, 4]),
    ell(0.012, 0.012, 0.01, -0.04, 0.3, 0.23, '#111111', [5, 4]),
  ])

const gullGeo = () =>
  merge([
    ell(0.14, 0.1, 0.32, 0, 0, 0, '#f6f6f6'),
    ell(0.075, 0.075, 0.085, 0, 0.06, 0.32, '#f6f6f6'),
    cone(0.02, 0.08, 0, 0.05, 0.43, '#f0c030', [PI / 2, 0, 0], 5),
    ell(0.55, 0.012, 0.15, 0.55, 0.03, -0.02, '#f2f2f2', [10, 5], [0, 0, 0.12]),
    ell(0.55, 0.012, 0.15, -0.55, 0.03, -0.02, '#f2f2f2', [10, 5], [0, 0, -0.12]),
    ell(0.15, 0.012, 0.1, 1.05, 0.1, -0.03, '#2a2a2a', [8, 4], [0, 0, 0.12]),
    ell(0.15, 0.012, 0.1, -1.05, 0.1, -0.03, '#2a2a2a', [8, 4], [0, 0, -0.12]),
    ell(0.07, 0.012, 0.15, 0, 0, -0.38, '#eeeeee'),
    ell(0.014, 0.014, 0.012, 0.045, 0.09, 0.37, '#111111', [5, 4]),
    ell(0.014, 0.014, 0.012, -0.045, 0.09, 0.37, '#111111', [5, 4]),
  ])

// ---------- Species ----------
const SPECIES = {
  pigeon: {
    n: 10, geo: pigeonGeo, mode: 'graph', speed: 0.9, run: 3.5, flee: 5, scale: [1, 1.3],
    tints: ['#9aa0aa', '#c9c9c9', '#7d828c', '#b7a99a'], hop: 0.05, step: 7, pauseChance: 0.5,
  },
  cat: {
    n: 4, geo: catGeo, mode: 'graph', speed: 0.9, run: 4.5, flee: 6, scale: [0.9, 1.1],
    tints: ['#c98a4b', '#3a3a3a', '#d8d8d8', '#8a8a8a', '#e8c9a0'], hop: 0.02, step: 6, pauseChance: 0.6,
  },
  dog: {
    n: 3, geo: dogGeo, mode: 'graph', speed: 1.3, run: 5.5, flee: 5, scale: [0.9, 1.15],
    tints: ['#b98a5a', '#2d2d2d', '#e0d2b8', '#8a6a4a'], hop: 0.02, step: 6, pauseChance: 0.4,
  },
  rabbit: {
    n: 8, geo: rabbitGeo, mode: 'roam', radius: 40, speed: 0.7, run: 6, flee: 9, scale: [0.9, 1.1],
    tints: ['#b8a58f', '#d8d0c4', '#8f7a64'], hop: 0.2, step: 5,
    home: () => randomLand(-700, -420, -300, 300, 3, 35),
  },
  deer: {
    n: 6, geo: deerGeo, mode: 'roam', radius: 80, speed: 1.1, run: 9, flee: 22, scale: [0.95, 1.1],
    tints: ['#b08a5a', '#a07c50', '#c09a68'], hop: 0.02, step: 3,
    home: () => randomLand(-450, 250, -800, -350, 3, 45),
  },
  horse: {
    n: 4, geo: deerGeo, mode: 'roam', radius: 30, speed: 0.9, run: 6, flee: 6, scale: [1.3, 1.4],
    tints: ['#7a5232', '#4a3020', '#c9b69a', '#2a2420'], hop: 0.01, step: 2.2,
    home: () => randomLand(BARN.x - 25, BARN.x + 25, BARN.z - 25, BARN.z + 25, 2.4, 40),
  },
  donkey: {
    n: 3, geo: deerGeo, mode: 'roam', radius: 25, speed: 0.7, run: 4, flee: 5, scale: [1.1, 1.2],
    tints: ['#8d8578', '#6e655a', '#a39a8c'], hop: 0.01, step: 2.4,
    home: () => {
      const f = FARMSTEADS.length > 1 ? pick(FARMSTEADS.slice(1)) : BARN
      return randomLand(f.x - 12, f.x + 12, f.z - 12, f.z + 12, 2.4, 45)
    },
  },
  fox: {
    n: 3, geo: dogGeo, mode: 'roam', radius: 70, speed: 1.0, run: 7, flee: 14, scale: [0.8, 0.9],
    tints: ['#c8642a', '#b85a24', '#d47a3a'], hop: 0.02, step: 5,
    home: () => randomLand(-650, 250, -800, -350, 3, 45),
  },
  cow: {
    n: 6, geo: cowGeo, mode: 'roam', radius: 35, speed: 0.5, run: 2.5, flee: 5, scale: [0.95, 1.05],
    tints: ['#ffffff', '#f2eadc', '#eadfce'], hop: 0.01, step: 2.2,
    home: () => randomLand(BARN.x - 15, BARN.x + 15, BARN.z - 15, BARN.z + 15, 2.4, 40),
  },
  duck: {
    n: 8, geo: duckGeo, mode: 'swim', speed: 0.5, run: 3, flee: 10, scale: [0.9, 1.1],
    tints: ['#ffffff', '#eeeeee', '#f6efe6'], hop: 0, step: 4,
  },
  gull: {
    n: 8, geo: gullGeo, mode: 'orbit', speed: 7, flee: 0, scale: [1.2, 1.5],
    tints: ['#ffffff', '#f4f1ea'], hop: 0, step: 0,
  },
}

function randomLand(x0, x1, z0, z1, lo, hi) {
  for (let k = 0; k < 40; k++) {
    const x = rnd(x0, x1)
    const z = rnd(z0, z1)
    if (land(x, z, lo, hi)) return { x, z }
  }
  return null
}

function spawn(sp) {
  const a = {
    x: 0, y: 0, z: 0, yaw: rnd(0, 6.28), phase: rnd(0, 6), pause: rnd(0, 4), fleeT: 0,
    cleared: false, tx: null, tz: null, node: 0, next: 0, prev: -1,
    ox: rnd(-1.2, 1.2), oz: rnd(-1.2, 1.2), s: rnd(sp.scale[0], sp.scale[1]), tint: pick(sp.tints),
    // for the animated models: size variation, which model, moving now and how fast
    skinned: false, mi: Math.floor(Math.random() * 1000), moved: false, spd: 0,
  }
  a.var = a.s / ((sp.scale[0] + sp.scale[1]) / 2)
  if (sp.mode === 'graph') {
    const id = randomNodeId(Math.random)
    a.node = id
    a.next = id
    a.x = nodes[id].x + a.ox
    a.z = nodes[id].z + a.oz
  } else if (sp.mode === 'roam') {
    const h = sp.home()
    if (!h) return null
    a.hx = h.x
    a.hz = h.z
    a.x = h.x
    a.z = h.z
  } else if (sp.mode === 'swim') {
    const [cx, cz, R] = pick(LAKES)
    let ok = false
    for (let k = 0; k < 30 && !ok; k++) {
      const ang = rnd(0, 6.28)
      const r = Math.sqrt(Math.random()) * R * 0.6
      a.x = cx + Math.cos(ang) * r
      a.z = cz + Math.sin(ang) * r
      ok = water(a.x, a.z)
    }
    if (!ok) return null
    a.hx = cx
    a.hz = cz
    a.hr = R * 0.65
  } else {
    let z = rnd(-350, 350)
    let sx = eastShore(z)
    for (let k = 0; sx == null && k < 30; k++) {
      z = rnd(-350, 350)
      sx = eastShore(z)
    }
    if (sx == null) return null
    a.cx = sx - 4
    a.cz = z
    a.r = rnd(15, 50)
    a.ang = rnd(0, 6.28)
    a.dir = Math.random() < 0.5 ? 1 : -1
    a.alt = rnd(14, 32)
    a.roll = a.dir * 0.35
  }
  return a
}

function makeAnimals() {
  return Object.entries(SPECIES).map(([key, sp]) => {
    const items = []
    const count = Math.round(sp.n * QUALITY.animals)
    for (let i = 0; i < count; i++) {
      const a = spawn(sp)
      if (a) items.push(a)
    }
    return { key, sp, items }
  })
}

// ---------- Behaviour ----------
function fleeStart(a, sp, ux, uz) {
  if (sp.mode === 'graph') {
    let best = a.next
    let bs = -Infinity
    for (const id of nodes[a.node].adj) {
      const s = (nodes[id].x - a.x) * ux + (nodes[id].z - a.z) * uz
      if (s > bs) {
        bs = s
        best = id
      }
    }
    a.next = best
    a.pause = 0
    return
  }
  for (let k = 0; k < 6; k++) {
    const d = rnd(15, 25)
    const tx = a.x + ux * d + rnd(-6, 6)
    const tz = a.z + uz * d + rnd(-6, 6)
    if (sp.mode === 'swim' ? water(tx, tz) : land(tx, tz)) {
      a.tx = tx
      a.tz = tz
      a.pause = 0
      return
    }
  }
}

function pickTarget(a, sp) {
  for (let k = 0; k < 12; k++) {
    const ang = rnd(0, 6.28)
    if (sp.mode === 'swim') {
      const r = Math.sqrt(Math.random()) * a.hr
      const tx = a.hx + Math.cos(ang) * r
      const tz = a.hz + Math.sin(ang) * r
      if (water(tx, tz)) {
        a.tx = tx
        a.tz = tz
        return
      }
    } else {
      const r = Math.sqrt(Math.random()) * sp.radius
      const tx = a.hx + Math.cos(ang) * r
      const tz = a.hz + Math.sin(ang) * r
      if (land(tx, tz)) {
        a.tx = tx
        a.tz = tz
        return
      }
    }
  }
  a.pause = 2
}

function stepGraph(a, sp, dt, speed) {
  if (a.pause > 0 && a.fleeT <= 0) {
    a.pause -= dt
    return false
  }
  const n = nodes[a.next]
  const dx = n.x + a.ox - a.x
  const dz = n.z + a.oz - a.z
  const d = Math.hypot(dx, dz)
  if (d < 0.35) {
    a.prev = a.node
    a.node = a.next
    const adj = nodes[a.node].adj
    let nx = adj[Math.floor(Math.random() * adj.length)]
    if (nx === a.prev && adj.length > 1) nx = adj[(adj.indexOf(nx) + 1) % adj.length]
    a.next = nx
    if (a.fleeT <= 0 && Math.random() < sp.pauseChance) a.pause = rnd(1.5, 6)
    return false
  }
  const st = Math.min(d, speed * dt)
  a.x += (dx / d) * st
  a.z += (dz / d) * st
  a.yaw = lerpAngle(a.yaw, Math.atan2(dx, dz), 1 - Math.exp(-8 * dt))
  return true
}

function stepFree(a, sp, dt, speed) {
  if (a.tx == null) {
    if (a.pause > 0) {
      a.pause -= dt
      return false
    }
    pickTarget(a, sp)
    if (a.tx == null) return false
  }
  const dx = a.tx - a.x
  const dz = a.tz - a.z
  const d = Math.hypot(dx, dz)
  if (d < 0.5) {
    a.tx = null
    a.pause = rnd(3, 9)
    return false
  }
  const st = Math.min(d, speed * dt)
  const nx = a.x + (dx / d) * st
  const nz = a.z + (dz / d) * st
  if (sp.mode === 'swim' ? !water(nx, nz) : !land(nx, nz, 2.1)) {
    a.tx = null
    a.pause = 0.5
    return false
  }
  a.x = nx
  a.z = nz
  a.yaw = lerpAngle(a.yaw, Math.atan2(dx, dz), 1 - Math.exp(-6 * dt))
  return true
}

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()

function step(a, sp, dt, pl, t) {
  let roll = 0
  let bob = 0

  if (sp.mode === 'orbit') {
    a.ang += a.dir * (sp.speed / a.r) * dt
    a.x = a.cx + Math.cos(a.ang) * a.r
    a.z = a.cz + Math.sin(a.ang) * a.r
    a.yaw = Math.atan2(-Math.sin(a.ang) * a.dir, Math.cos(a.ang) * a.dir)
    a.y = a.alt + Math.sin(t * 0.4 + a.phase) * 2.5
    roll = a.roll
  } else {
    const dx = a.x - pl.x
    const dz = a.z - pl.z
    const dist = Math.hypot(dx, dz) || 0.001
    if (dist < sp.flee && a.fleeT <= 0) {
      a.fleeT = rnd(2, 4)
      fleeStart(a, sp, dx / dist, dz / dist)
    }
    let speed = sp.speed
    if (a.fleeT > 0) {
      a.fleeT -= dt
      speed = sp.run
    }
    const moved = sp.mode === 'graph' ? stepGraph(a, sp, dt, speed) : stepFree(a, sp, dt, speed)
    a.moved = moved
    a.spd = moved ? speed : 0
    if (moved) a.phase += speed * dt * sp.step
    if (sp.mode === 'swim') {
      a.y = -0.03 + Math.sin(t * 1.5 + a.phase) * 0.012
    } else {
      a.y = getHeight(a.x, a.z)
      if (moved) bob = Math.abs(Math.sin(a.phase)) * sp.hop * (a.fleeT > 0 ? 1.5 : 1)
    }
  }

  _q.setFromEuler(_e.set(0, a.yaw, roll, 'YXZ'))
  _p.set(a.x, a.y + bob, a.z)
  _s.setScalar(a.s)
  return _m.compose(_p, _q, _s)
}

// ---------- Fireflies ----------
function Fireflies() {
  const ref = useRef()
  const mat = useRef()
  const data = useMemo(() => {
    const count = QUALITY.fireflies
    const pos = new Float32Array(count * 3)
    const base = []
    for (let i = 0; i < count; i++) {
      const p = randomLand(-450, 300, -800, -330, 2.5, 45) || { x: 0, z: -400 }
      const b = { x: p.x, z: p.z, y: getHeight(p.x, p.z) + rnd(0.8, 3.2), ph: rnd(0, 6.28) }
      base.push(b)
      pos[i * 3] = b.x
      pos[i * 3 + 1] = b.y
      pos[i * 3 + 2] = b.z
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return { geo, base, pos, count }
  }, [])

  useFrame(({ clock }) => {
    const night = sky.night
    ref.current.visible = night > 0.1
    if (!ref.current.visible) return
    mat.current.opacity = night * 0.9
    const t = clock.elapsedTime
    for (let i = 0; i < data.count; i++) {
      const b = data.base[i]
      data.pos[i * 3] = b.x + Math.sin(t * 0.5 + b.ph) * 1.8
      data.pos[i * 3 + 1] = b.y + Math.sin(t * 0.9 + b.ph * 2) * 0.5
      data.pos[i * 3 + 2] = b.z + Math.cos(t * 0.4 + b.ph) * 1.8
    }
    data.geo.attributes.position.needsUpdate = true
  })

  return (
    <points ref={ref} geometry={data.geo} frustumCulled={false} visible={false}>
      <pointsMaterial
        ref={mat}
        color="#d8ff7a"
        size={0.35}
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  )
}

export default function Animals() {
  const groups = useMemo(makeAnimals, [])
  useLayoutEffect(() => {
    animalState.groups = groups
    return () => {
      animalState.groups = []
    }
  }, [groups])
  const geos = useMemo(() => Object.fromEntries(groups.map((g) => [g.key, g.sp.geo()])), [groups])
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true }), [])
  const refs = useRef({})

  useLayoutEffect(() => {
    const c = new THREE.Color()
    for (const g of groups) {
      const mesh = refs.current[g.key]
      if (!mesh) continue
      g.items.forEach((a, i) => {
        mesh.setMatrixAt(i, ZERO)
        mesh.setColorAt(i, c.set(a.tint))
      })
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }, [groups])

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.1)
    const pl = player.pos
    const t = clock.elapsedTime
    for (const g of groups) {
      const mesh = refs.current[g.key]
      if (!mesh) continue
      for (let i = 0; i < g.items.length; i++) {
        const a = g.items[i]
        const dist = Math.hypot(a.x - pl.x, a.z - pl.z)
        if (dist > QUALITY.animalDist) {
          if (!a.cleared) {
            mesh.setMatrixAt(i, ZERO)
            a.cleared = true
          }
          continue
        }
        a.cleared = false
        const m = step(a, g.sp, dt, pl, t)
        mesh.setMatrixAt(i, a.skinned ? ZERO : m) // animated model drawn instead
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <>
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <instancedMesh
              key={g.key}
              ref={(el) => {
                refs.current[g.key] = el
              }}
              args={[geos[g.key], mat, g.items.length]}
              frustumCulled={false}
            />
          )
      )}
      <Fireflies />
    </>
  )
}