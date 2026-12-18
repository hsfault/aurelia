import { CELL } from '../world/cityLayout'
import { getHeight } from '../world/heightmap'
import { BARN, LIGHTHOUSE, DOCK, TRAILS, eastShore } from '../world/landmarks'
import { nodes, LANE, nearestNodeId, randomNodeId, blockLoopIds } from './npcGraph'
import { TIER } from '../systems/quality'

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rand = mulberry32(8080)
const R = (a, b) => a + (b - a) * rand()
const pick = (arr) => arr[Math.floor(rand() * arr.length)]

const SKINS = ['#f1c9a5', '#e0ac82', '#c68863', '#8d5a3b', '#6b4430']
const SHIRTS = ['#c0504d', '#4f81bd', '#9bbb59', '#8064a2', '#f79646', '#2c4d75', '#e8e0d0', '#555a60', '#b9835a', '#3d8f84']
const PANTS = ['#2b2f3a', '#3d4a5c', '#5a4a3a', '#6b6f76', '#1e2430', '#4b5d3a']
const HAIRS = ['#1b1512', '#2e2018', '#4a3426', '#7a5a3a', '#b8863b', '#8a8a8a']

const makeLook = (over = {}) => ({
  skin: pick(SKINS),
  shirt: pick(SHIRTS),
  pants: pick(PANTS),
  hair: pick(HAIRS),
  hairOn: rand() > 0.12,
  scale: 0.94 + rand() * 0.12,
  ...over,
})

const nodePt = (id) => ({ x: nodes[id].x, z: nodes[id].z, nodeId: id })
const CITIZENS = { low: 14, medium: 34, high: 70 }[TIER] ?? 14

// A spot on a sidewalk, against a building wall, facing the street
function shopPost() {
  const bi = Math.floor(rand() * 6) - 3
  const bj = Math.floor(rand() * 6) - 3
  const side = Math.floor(rand() * 4)
  const cx0 = (bi + 0.5) * CELL
  const cz0 = (bj + 0.5) * CELL
  const t = (rand() - 0.5) * 24
  const o = LANE + 0.6
  if (side === 0) return { x: cx0 + t, z: bj * CELL + o, yaw: Math.PI }
  if (side === 1) return { x: cx0 + t, z: (bj + 1) * CELL - o, yaw: 0 }
  if (side === 2) return { x: bi * CELL + o, z: cz0 + t, yaw: -Math.PI / 2 }
  return { x: (bi + 1) * CELL - o, z: cz0 + t, yaw: Math.PI / 2 }
}

function nodeNear(id, maxD) {
  for (let k = 0; k < 40; k++) {
    const o = randomNodeId(rand)
    if (o !== id && Math.hypot(nodes[o].x - nodes[id].x, nodes[o].z - nodes[id].z) < maxD) return o
  }
  return id
}

const sample = (pts, step) => {
  const out = pts.filter((_, i) => i % step === 0)
  const last = pts[pts.length - 1]
  if (out[out.length - 1] !== last) out.push(last)
  return out.map((p) => ({ x: p.x, z: p.z }))
}

export function buildRoster() {
  const defs = []

  // ---------- City ----------
  const copHome = nodePt(nearestNodeId(3, 3))
  defs.push({
    role: 'cop', behaviour: 'post', graph: true, shift: [6, 21], speed: 1.3,
    home: copHome, post: { x: 3, z: 3, yaw: 0 }, pose: 'signal', tool: null,
    look: makeLook({ shirt: '#1f3a6b', pants: '#14213d', hairOn: true, hair: '#1b1512' }),
  })

  for (let i = 0; i < 6; i++) {
    const post = shopPost()
    defs.push({
      role: 'shopkeeper', behaviour: 'post', graph: true, shift: [8.5, 19], speed: 1.3,
      home: nodePt(nearestNodeId(post.x, post.z)), post, pose: 'idle', tool: null,
      look: makeLook({ shirt: pick(['#8c2f28', '#2f6f6a', '#c9a227', '#4a5a8a']) }),
    })
  }

  for (let i = 0; i < 3; i++) {
    const id = randomNodeId(rand)
    const n = nodes[id]
    defs.push({
      role: 'roadcrew', behaviour: 'post', graph: true, shift: [8, 17], speed: 1.3,
      home: nodePt(id), post: { x: n.x + (i - 1) * 1.4, z: n.z, yaw: R(0, Math.PI * 2) },
      pose: 'hammer', tool: null,
      look: makeLook({ shirt: '#f2a900', pants: '#3a3f48' }),
    })
  }

  for (let i = 0; i < 3; i++) {
    const loop = blockLoopIds(Math.floor(rand() * 6) - 3, Math.floor(rand() * 6) - 3).map(nodePt)
    defs.push({
      role: 'sweeper', behaviour: 'loop', graph: false, shift: [6, 16], speed: 0.7,
      home: loop[0], loop, pingpong: false, pose: 'sweep', tool: 'broom',
      look: makeLook({ shirt: '#e07b00', pants: '#3a3f48' }),
    })
  }

  const jogShifts = [[6, 10], [16, 20], [17, 21]]
  for (let i = 0; i < 3; i++) {
    const loop = blockLoopIds(Math.floor(rand() * 6) - 3, Math.floor(rand() * 6) - 3).map(nodePt)
    defs.push({
      role: 'jogger', behaviour: 'loop', graph: false, shift: jogShifts[i], speed: 3.2,
      home: loop[0], loop, pingpong: false, pose: 'walk', tool: null,
      look: makeLook({ shirt: pick(['#e84a5f', '#2a9d8f', '#4f81bd']), pants: '#1e2430' }),
    })
  }

  for (let i = 0; i < 3; i++) {
    defs.push({
      role: 'tourist', behaviour: 'wander', graph: true, shift: [9, 20], speed: 1.2,
      home: nodePt(randomNodeId(rand)), pauseAnim: 'photo', pose: 'walk', tool: null,
      look: makeLook(),
    })
  }

  for (let i = 0; i < CITIZENS; i++) {
    const homeId = randomNodeId(rand)
    if (i % 2 === 0) {
      // Commuter: home -> work (goes inside) -> home
      const workId = nodeNear(homeId, 160)
      defs.push({
        role: 'commuter', behaviour: 'post', graph: true, hideAtPost: true,
        shift: [R(7, 9), R(16.5, 18.5)], speed: R(1.3, 1.7),
        home: nodePt(homeId), post: { ...nodePt(workId), yaw: 0 }, pose: 'idle', tool: null,
        look: makeLook(),
      })
    } else {
      defs.push({
        role: 'citizen', behaviour: 'wander', graph: true,
        shift: [R(6.5, 9), R(19, 23)], speed: R(1.1, 1.5),
        home: nodePt(homeId), pauseAnim: 'idle', pose: 'walk', tool: null,
        look: makeLook(),
      })
    }
  }

  // ---------- Countryside ----------
  const cabinTrail = sample([...TRAILS[0]].reverse(), 3) // starts at the cabin
  defs.push({
    role: 'ranger', behaviour: 'loop', graph: false, shift: [7, 18], speed: 1.5,
    home: cabinTrail[0], loop: cabinTrail, pingpong: true, pose: 'walk', tool: null,
    look: makeLook({ shirt: '#4b6b3a', pants: '#3d3a2e', hairOn: true }),
  })

  if (TRAILS[1]) {
    const lakeTrail = sample(TRAILS[1], 3) // cabin -> dock
    ;[[8, 17], [10, 19]].forEach((shift) => {
      defs.push({
        role: 'hiker', behaviour: 'loop', graph: false, shift, speed: 1.2,
        home: lakeTrail[0], loop: lakeTrail, pingpong: true, pose: 'walk', tool: null,
        look: makeLook(),
      })
    })
  }

  const barnDoor = {
    x: BARN.x + Math.sin(BARN.rotY) * 5.2,
    z: BARN.z + Math.cos(BARN.rotY) * 5.2,
  }
  ;[[16, 4], [20, 9]].forEach(([ox, oz]) => {
    defs.push({
      role: 'farmer', behaviour: 'post', graph: false, shift: [7, 17], speed: 1.2,
      home: barnDoor, post: { x: BARN.x + ox, z: BARN.z + oz, yaw: R(0, Math.PI * 2) },
      pose: 'dig', tool: null,
      look: makeLook({ shirt: '#b08a4a', pants: '#4a3f30', hairOn: true }),
    })
  })

  if (DOCK) {
    const c = Math.cos(DOCK.rotY)
    const s = Math.sin(DOCK.rotY)
    const dockPt = (lx, lz) => ({
      x: DOCK.x + lx * c + lz * s,
      z: DOCK.z - lx * s + lz * c,
    })
    defs.push({
      role: 'fisherman', behaviour: 'post', graph: false, shift: [6, 19], speed: 1.1,
      home: dockPt(0.5, 1.5), post: { ...dockPt(0.7, 14.2), yaw: DOCK.rotY },
      pose: 'sit', tool: 'rod', fixedY: 0.7,
      look: makeLook({ shirt: '#3d6b8c', pants: '#4a3f30', hairOn: true }),
    })
  }

  const gz = 0
  const gShore = eastShore(gz) ?? 520
  defs.push({
    role: 'lifeguard', behaviour: 'post', graph: false, shift: [9, 18], speed: 1.2,
    home: { x: gShore - 22, z: gz }, post: { x: gShore - 9, z: gz, yaw: Math.PI / 2 },
    pose: 'idle', tool: null,
    look: makeLook({ shirt: '#d9453b', pants: '#e8e0d0' }),
  })

  const ring = []
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2
    ring.push({ x: LIGHTHOUSE.x + Math.cos(a) * 6.5, z: LIGHTHOUSE.z + Math.sin(a) * 6.5 })
  }
  defs.push({
    role: 'keeper', behaviour: 'loop', graph: false, shift: [14, 24], speed: 0.9,
    home: ring[0], loop: ring, pingpong: false, pose: 'walk', tool: null,
    look: makeLook({ shirt: '#2e3f5c', pants: '#1e2430', hairOn: true, hair: '#8a8a8a' }),
  })

  for (let k = 0; k < 3; k++) {
    let z = R(-300, 300)
    let sx = eastShore(z)
    for (let tries = 0; sx == null && tries < 30; tries++) {
      z = R(-300, 300)
      sx = eastShore(z)
    }
    sx = sx ?? 520
    const region = { x: sx - 7, z, r: 22 }
    defs.push({
      role: 'beachgoer', behaviour: 'region', graph: false, shift: [10, 19], speed: 1.1,
      home: { x: sx - 12, z }, region, pauseAnim: 'idle', pose: 'walk', tool: null,
      look: makeLook(),
    })
  }

  return defs
}

export function createNpcs() {
  return buildRoster().map((def, id) => ({
    id,
    def,
    state: 'hidden',
    hiddenAt: 'home',
    x: def.home.x,
    z: def.home.z,
    y: 0,
    yaw: rand() * Math.PI * 2,
    path: [],
    nodeId: def.graph ? def.home.nodeId ?? nearestNodeId(def.home.x, def.home.z) : 0,
    moving: false,
    pose: 'idle',
    phase: rand() * 6,
    timer: 0,
    li: 0,
    dir: 1,
    cleared: false,
  }))
}

export { getHeight }