import { getHeight } from '../world/heightmap'
import { nodes, findPath, nearestNodeId, randomNodeId } from './npcGraph'

const lerpAngle = (a, b, k) => {
  let d = b - a
  d = Math.atan2(Math.sin(d), Math.cos(d))
  return a + d * k
}
const rnd = (a, b) => a + Math.random() * (b - a)
const away = (pt, pl) => Math.hypot(pt.x - pl.x, pt.z - pl.z) > 15 // nobody pops in or out near the player

function planGraph(n, gx, gz) {
  const head = n.path.length && n.path[0].nodeId != null ? n.path[0] : null
  const start = head ? head.nodeId : nearestNodeId(n.x, n.z)
  const goal = nearestNodeId(gx, gz)
  const pts = findPath(start, goal).map((id) => ({ x: nodes[id].x, z: nodes[id].z, nodeId: id }))
  pts.push({ x: gx, z: gz, nodeId: null })
  n.path = pts
}

function routeTo(n, x, z) {
  if (n.def.graph) planGraph(n, x, z)
  else n.path = [{ x, z, nodeId: null }]
}

// Walks along n.path. Returns true when the path is finished.
function follow(n, dt, pl) {
  const p = n.path[0]
  if (!p) return true
  const dx = p.x - n.x
  const dz = p.z - n.z
  const d = Math.hypot(dx, dz)

  // Wait if the player is standing right in front
  const px = pl.x - n.x
  const pz = pl.z - n.z
  const pd = Math.hypot(px, pz)
  if (pd < 1.3 && d > 0.01 && (px * dx + pz * dz) / (pd * d) > 0.5) return false

  const step = n.def.speed * dt
  if (d <= step + 0.05) {
    n.x = p.x
    n.z = p.z
    if (p.nodeId != null) n.nodeId = p.nodeId
    n.path.shift()
    return n.path.length === 0
  }
  n.x += (dx / d) * step
  n.z += (dz / d) * step
  n.yaw = lerpAngle(n.yaw, Math.atan2(dx, dz), 1 - Math.exp(-8 * dt))
  n.phase += n.def.speed * dt * 4.2
  n.moving = true
  return false
}

function spawnAt(n, pt) {
  n.x = pt.x
  n.z = pt.z
  if (n.def.graph) n.nodeId = nearestNodeId(pt.x, pt.z)
  n.hiddenAt = null
  n.path = []
}

function hide(n, where) {
  n.state = 'hidden'
  n.hiddenAt = where
  n.moving = false
}

function pickWander(n) {
  const here = nearestNodeId(n.x, n.z)
  let goal = here
  for (let k = 0; k < 20; k++) {
    const id = randomNodeId(Math.random)
    if (id !== here && Math.hypot(nodes[id].x - n.x, nodes[id].z - n.z) < 140) {
      goal = id
      break
    }
  }
  planGraph(n, nodes[goal].x, nodes[goal].z)
}

function pickRegion(n) {
  const r = n.def.region
  for (let k = 0; k < 20; k++) {
    const a = Math.random() * Math.PI * 2
    const d = Math.sqrt(Math.random()) * r.r
    const x = r.x + Math.cos(a) * d
    const z = r.z + Math.sin(a) * d
    const h = getHeight(x, z)
    if (h > 0.5 && h < 6) {
      n.path = [{ x, z, nodeId: null }]
      return
    }
  }
  n.path = [{ x: n.def.home.x, z: n.def.home.z, nodeId: null }]
}

function nextLoop(n) {
  const L = n.def.loop
  if (n.def.pingpong) {
    if (n.li + n.dir >= L.length || n.li + n.dir < 0) n.dir *= -1
    n.li += n.dir
  } else {
    n.li = (n.li + 1) % L.length
  }
  n.path = [{ x: L[n.li].x, z: L[n.li].z, nodeId: null }]
}

function startShift(n) {
  const d = n.def
  n.timer = 0
  if (d.behaviour === 'post') {
    routeTo(n, d.post.x, d.post.z)
    n.state = 'toPost'
  } else if (d.behaviour === 'wander') {
    n.state = 'wander'
    pickWander(n)
  } else if (d.behaviour === 'loop') {
    n.state = 'loop'
    n.li = 0
    n.dir = 1
    nextLoop(n)
  } else {
    n.state = 'region'
    pickRegion(n)
  }
}

function goHome(n) {
  n.state = 'toHome'
  routeTo(n, n.def.home.x, n.def.home.z)
}

function faceTo(n, x, z, dt) {
  n.yaw = lerpAngle(n.yaw, Math.atan2(x - n.x, z - n.z), 1 - Math.exp(-6 * dt))
}

export function updateNpc(n, dt, t, pl) {
  const d = n.def
  const on = t >= d.shift[0] && t < d.shift[1]
  n.moving = false

  if (n.state === 'hidden') {
    if (on && n.hiddenAt === 'home' && away(d.home, pl)) {
      spawnAt(n, d.home)
      startShift(n)
    } else if (!on && n.hiddenAt === 'post' && away(d.post, pl)) {
      spawnAt(n, d.post)
      goHome(n)
    } else {
      return
    }
  }

  const dist = Math.hypot(n.x - pl.x, n.z - pl.z)

  switch (n.state) {
    case 'toPost':
      if (!on) {
        goHome(n)
        break
      }
      if (follow(n, dt, pl)) n.state = 'atPost'
      break

    case 'atPost':
      if (!on) {
        goHome(n)
        break
      }
      if (d.hideAtPost) {
        if (dist > 15) hide(n, 'post')
        break
      }
      if (dist < 6) faceTo(n, pl.x, pl.z, dt)
      else n.yaw = lerpAngle(n.yaw, d.post.yaw ?? n.yaw, 1 - Math.exp(-4 * dt))
      break

    case 'wander':
      if (!on) {
        goHome(n)
        break
      }
      if (follow(n, dt, pl)) {
        n.state = 'pause'
        n.timer = rnd(3, 8)
      }
      break

    case 'region':
      if (!on) {
        goHome(n)
        break
      }
      if (follow(n, dt, pl)) {
        n.state = 'regionPause'
        n.timer = rnd(4, 10)
      }
      break

    case 'pause':
    case 'regionPause':
      if (!on) {
        goHome(n)
        break
      }
      n.timer -= dt
      if (n.timer <= 0) {
        if (n.state === 'pause') {
          n.state = 'wander'
          pickWander(n)
        } else {
          n.state = 'region'
          pickRegion(n)
        }
      }
      break

    case 'loop':
      if (!on) {
        goHome(n)
        break
      }
      if (follow(n, dt, pl)) nextLoop(n)
      break

    case 'toHome':
      if (follow(n, dt, pl) && dist > 15) hide(n, 'home')
      break

    default:
      break
  }

  // Which animation to play
  if (n.state === 'atPost') n.pose = d.hideAtPost ? 'idle' : d.pose
  else if (n.state === 'pause' || n.state === 'regionPause') n.pose = d.pauseAnim || 'idle'
  else if (n.moving) n.pose = d.pose === 'sweep' && n.state === 'loop' ? 'sweep' : 'walk'
  else n.pose = 'idle'

  n.y = d.fixedY ?? getHeight(n.x, n.z)
}