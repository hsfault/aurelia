import { CELL, ROAD_W } from '../world/cityLayout'
import { WORLD_SCALE } from '../world/worldScale'

export const LANE = ROAD_W / 2 + 2.2 * WORLD_SCALE // distance of the sidewalk walking line from the road centre

const idOf = (i, j, cx, cz) =>
  ((i + 3) * 7 + (j + 3)) * 4 + (cx > 0 ? 2 : 0) + (cz > 0 ? 1 : 0)

// 4 sidewalk corner nodes at each of the 7 x 7 intersections
export const nodes = []
for (let i = -3; i <= 3; i++) {
  for (let j = -3; j <= 3; j++) {
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const id = idOf(i, j, cx, cz)
        nodes[id] = { id, x: i * CELL + cx * LANE, z: j * CELL + cz * LANE, adj: [] }
      }
    }
  }
}

const link = (a, b) => {
  if (!nodes[a].adj.includes(b)) nodes[a].adj.push(b)
  if (!nodes[b].adj.includes(a)) nodes[b].adj.push(a)
}

for (let i = -3; i <= 3; i++) {
  for (let j = -3; j <= 3; j++) {
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const a = idOf(i, j, cx, cz)
        link(a, idOf(i, j, -cx, cz)) // cross the road (crosswalk)
        link(a, idOf(i, j, cx, -cz)) // cross the other road
        if (cx === 1 && i < 3) link(a, idOf(i + 1, j, -1, cz)) // along the sidewalk
        if (cz === 1 && j < 3) link(a, idOf(i, j + 1, cx, -1))
      }
    }
  }
}

export function nearestNodeId(x, z) {
  let best = 0
  let bd = Infinity
  for (const n of nodes) {
    const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z)
    if (d < bd) {
      bd = d
      best = n.id
    }
  }
  return best
}

export const randomNodeId = (rand) => Math.floor(rand() * nodes.length)

// The 4 sidewalk corners around block (bi, bj), bi and bj from -3 to 2
export function blockLoopIds(bi, bj) {
  return [
    idOf(bi, bj, 1, 1),
    idOf(bi + 1, bj, -1, 1),
    idOf(bi + 1, bj + 1, -1, -1),
    idOf(bi, bj + 1, 1, -1),
  ]
}

export function findPath(a, b) {
  if (a === b) return [a]
  const g = new Map([[a, 0]])
  const came = new Map()
  const open = [a]
  const closed = new Set()
  const h = (id) => Math.hypot(nodes[id].x - nodes[b].x, nodes[id].z - nodes[b].z)

  while (open.length) {
    let bi = 0
    let bf = Infinity
    for (let k = 0; k < open.length; k++) {
      const f = g.get(open[k]) + h(open[k])
      if (f < bf) {
        bf = f
        bi = k
      }
    }
    const cur = open.splice(bi, 1)[0]
    if (cur === b) {
      const out = [b]
      let c = b
      while (came.has(c)) {
        c = came.get(c)
        out.push(c)
      }
      return out.reverse()
    }
    closed.add(cur)
    for (const nb of nodes[cur].adj) {
      if (closed.has(nb)) continue
      const ng = g.get(cur) + Math.hypot(nodes[cur].x - nodes[nb].x, nodes[cur].z - nodes[nb].z)
      if (!g.has(nb) || ng < g.get(nb)) {
        g.set(nb, ng)
        came.set(nb, cur)
        if (!open.includes(nb)) open.push(nb)
      }
    }
  }
  return [a]
}