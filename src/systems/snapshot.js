import { player } from './playerState'
import { input } from './input'
import { sky } from './skyState'
import { dev } from './devTools'
import { loadSaved, writeSaved } from './saveState'
import { getHeight } from '../world/heightmap'
import { vehicles } from './roadState'

// Runs once on import: restore camera angle and time of day
const s = loadSaved()
if (s) {
  if (Number.isFinite(s.yaw)) input.yaw = s.yaw
  if (Number.isFinite(s.pitch)) input.pitch = s.pitch
  if (Number.isFinite(s.time)) sky.time = s.time
}

export function saveSnapshot() {
  writeSaved({
    x: player.pos.x,
    z: player.pos.z,
    yaw: input.yaw,
    pitch: input.pitch,
    time: sky.time,
    speed: dev.speedMul,
    veh: vehicles.map((v) => ({ k: v.kind, x: v.x, z: v.z, h: v.h })),
  })
}

export function goHome() {
  player.pos.set(0, getHeight(0, 0), 0)
}