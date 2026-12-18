import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { input, getMove } from '../systems/input'
import { player } from '../systems/playerState'
import { dev } from '../systems/devTools'
import { getHeight, HALF } from '../world/heightmap'
import { collide, pointInBuilding } from '../world/cityLayout'
import { collideStatic, pointInStatic } from '../world/colliders'
import { drive, vehicles, collideCars, shake } from '../systems/roadState'
import { VEHICLE_CFG } from '../world/vehicleSim'

const WALK = 5
const RUN = 10
const GRAVITY = 28
const JUMP = 9
const CAM_DIST = 6
const RADIUS = 0.45
// Camera smoothing (higher = snappier). PULL_IN = how fast it moves in when a wall is in the way,
// PULL_OUT = how fast it moves back out, LOOK_Y = how fast the look point follows bumps in the ground
const CAM_PULL_IN = 14
const CAM_PULL_OUT = 3
const CAM_LOOK_Y = 8
// Driving camera: how fast it swings back behind the vehicle, and after how long without mouse look
const DRIVE_CAM_FOLLOW = 2.5
const DRIVE_CAM_IDLE_MS = 1200

const blocked = (x, z, m) => pointInBuilding(x, z, m) || pointInStatic(x, z, m)

export default function Player() {
  const vel = useRef({ x: 0, y: 0, z: 0 })
  const grounded = useRef(true)
  const facing = useRef(0)
  const camReady = useRef(false)
  const desired = useRef(new THREE.Vector3())
  const target = useRef(new THREE.Vector3())
  const zoom = useRef(1) // smoothed camera pull-in (1 = full distance)
  const lookY = useRef(null)

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const p = player.pos
    const v = vel.current
    const mul = dev.speedMul
    const V = drive.index >= 0 ? vehicles[drive.index] : null

    // Driving: the vehicle sim moves you; the camera swings back behind the vehicle
    // unless you have just looked around with the mouse
    if (V && Math.abs(V.v) > 2 && performance.now() - input.lastLook > DRIVE_CAM_IDLE_MS) {
      const want = V.h + Math.PI // behind the vehicle (also when reversing)
      let d = want - input.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      input.yaw += d * (1 - Math.exp(-DRIVE_CAM_FOLLOW * dt))
    }
    const { yaw, pitch } = input
    if (V) {
      v.x = 0
      v.y = 0
      v.z = 0
      grounded.current = true
    } else {
      // Movement relative to camera direction
      const fx = -Math.sin(yaw)
      const fz = -Math.cos(yaw)
      const rx = Math.cos(yaw)
      const rz = -Math.sin(yaw)
      const m = getMove()
      const running = input.run || input.keys.ShiftLeft || input.keys.ShiftRight
      const speed = (running ? RUN : WALK) * mul

      const tx = (fx * m.y + rx * m.x) * speed
      const tz = (fz * m.y + rz * m.x) * speed
      const k = 1 - Math.exp(-10 * dt)
      v.x += (tx - v.x) * k
      v.z += (tz - v.z) * k

      // Horizontal move in small steps so fast speeds can't tunnel through walls
      const steps = Math.max(1, Math.ceil((Math.hypot(v.x, v.z) * dt) / 0.4))
      const sdt = dt / steps
      for (let i = 0; i < steps; i++) {
        let nx = p.x + v.x * sdt
        let nz = p.z + v.z * sdt
        nx = Math.max(-HALF + 20, Math.min(HALF - 20, nx))
        nz = Math.max(-HALF + 20, Math.min(HALF - 20, nz))

        let c = collide(nx, nz, RADIUS)
        nx = c.x
        nz = c.z
        c = collideStatic(nx, nz, RADIUS)
        nx = c.x
        nz = c.z
        c = collideCars(nx, nz, RADIUS)
        nx = c.x
        nz = c.z
        c = collide(nx, nz, RADIUS) // settle in corners
        nx = c.x
        nz = c.z

        if (getHeight(nx, nz) < -1.2) {
          v.x = 0
          v.z = 0
          break
        }
        p.x = nx
        p.z = nz
      }

      // Jump and gravity, snapping to the terrain
      const sp = Math.hypot(v.x, v.z)
      const ground = getHeight(p.x, p.z)
      if (grounded.current && (input.jump || input.keys.Space)) {
        v.y = JUMP
        grounded.current = false
      }
      v.y -= GRAVITY * dt
      p.y += v.y * dt
      const snap = grounded.current ? 0.5 + sp * 0.06 : 0
      if (p.y <= ground + snap && v.y <= 0) {
        p.y = ground
        v.y = 0
        grounded.current = true
      } else if (p.y > ground + 0.5 + sp * 0.06) {
        grounded.current = false
      }

      // Tell the character renderer what the player is doing
      if (sp > 0.4) {
        const targetAngle = Math.atan2(v.x, v.z)
        let diff = targetAngle - facing.current
        diff = Math.atan2(Math.sin(diff), Math.cos(diff))
        facing.current += diff * (1 - Math.exp(-12 * dt))
      }
      player.facing = facing.current
      player.speed = sp
      player.grounded = grounded.current
    }

    // Third-person camera (the look point's height is smoothed so ground bumps don't shake it)
    const cfg = V ? VEHICLE_CFG[V.kind] : null
    const baseY = V ? V.y + cfg.camH : p.y + 1.6
    const dist = V ? cfg.camDist : CAM_DIST
    if (lookY.current === null) lookY.current = baseY
    lookY.current += (baseY - lookY.current) * (1 - Math.exp(-CAM_LOOK_Y * mul * dt))
    if (Math.abs(baseY - lookY.current) > 3) lookY.current = baseY
    target.current.set(V ? V.x : p.x, lookY.current, V ? V.z : p.z)
    const cp = Math.cos(pitch)
    const ox = Math.sin(yaw) * cp * dist
    const oy = Math.sin(pitch) * dist
    const oz = Math.cos(yaw) * cp * dist

    // Pull the camera in if a building or landmark is in the way: test along the whole line
    // (not just the end point), then ease towards it so it doesn't jump in and out
    let want = 1
    for (let t = 0.2; t <= 1.001; t += 0.1) {
      if (blocked(target.current.x + ox * t, target.current.z + oz * t, 0.3)) {
        want = Math.max(0.12, t - 0.15)
        break
      }
    }
    const zr = want < zoom.current ? CAM_PULL_IN : CAM_PULL_OUT
    zoom.current += (want - zoom.current) * (1 - Math.exp(-zr * dt))
    const kk = zoom.current
    desired.current.set(
      target.current.x + ox * kk,
      target.current.y + oy * kk,
      target.current.z + oz * kk
    )
    const floor = getHeight(desired.current.x, desired.current.z) + 0.7
    if (desired.current.y < floor) desired.current.y = floor

    if (!camReady.current) {
      state.camera.position.copy(desired.current)
      camReady.current = true
    } else {
      // Follow faster at high speed so the camera doesn't lag far behind
      const camRate = 12 + 4 * mul + (V ? Math.abs(V.v) * 0.3 : 0)
      state.camera.position.lerp(desired.current, 1 - Math.exp(-camRate * dt))
    }
    // a short jolt after a hard crash (size set by CRASH_SHAKE in vehicleSim.js)
    if (shake.amount > 0.002) {
      const st = state.clock.elapsedTime * 38
      state.camera.position.x += Math.sin(st * 1.3) * shake.amount
      state.camera.position.y += Math.sin(st * 1.7 + 1) * shake.amount * 0.6
      state.camera.position.z += Math.sin(st * 1.1 + 2) * shake.amount
      shake.amount *= Math.exp(-7 * dt)
    }
    state.camera.lookAt(target.current)
  })

  return null
}