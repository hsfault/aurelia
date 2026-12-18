import { use, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { manifestPromise, bakeScene, fitGeometry, alignLongAxisX } from './assets'
import { getHeight } from './heightmap'
import { FARM_ITEMS, FARM_NAMES, FARMSTEADS, FIT, MODEL_TURN } from './farmLayout'
import { setFarmColliders } from './colliders'
import { QUALITY, TIER } from '../systems/quality'

// ================= Calibration (tune by eye) =================
// Farm buildings are drawn up to this distance (metres)
const FARM_DRAW = { low: 420, medium: 600, high: 900 }[TIER]
// Fences and animals are drawn up to this distance
const DETAIL_DRAW = { low: 160, medium: 240, high: 400 }[TIER]
// Collider footprint: only the model's parts below this height count (skips roofs, blades)
const FOOT_H = 1.5
// Collider size compared with the measured footprint (lower = you can get closer to walls)
const COLLIDER_SHRINK = 0.92
// These are blocked with a circle instead of a box
const ROUND = new Set(['Silo', 'WaterTower', 'Well', 'Windmill', 'TowerWindmill'])
// How far buildings sink below the lowest ground point under them
const BUILDING_SINK = 0.08
// ==============================================================

// Measures what a model covers near the ground: centre offset and half sizes (model space)
function footprint(geo) {
  const pos = geo.attributes.position
  let x0 = Infinity
  let x1 = -Infinity
  let z0 = Infinity
  let z1 = -Infinity
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > FOOT_H) continue
    const x = pos.getX(i)
    const z = pos.getZ(i)
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (z < z0) z0 = z
    if (z > z1) z1 = z
  }
  if (!(x1 > x0)) {
    geo.computeBoundingBox()
    const b = geo.boundingBox
    x0 = b.min.x
    x1 = b.max.x
    z0 = b.min.z
    z1 = b.max.z
  }
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 }
}

function build(names, gltfs) {
  const list = Array.isArray(gltfs) ? gltfs : [gltfs]
  const models = {}
  names.forEach((name, i) => {
    const baked = bakeScene(list[i].scene)
    if (!baked) return
    const f = FIT[name] || { h: 3 }
    if (f.align) alignLongAxisX(baked)
    const geo = f.w ? fitGeometry(baked, f.w, 'w') : fitGeometry(baked, f.h, 'h')
    const turn = MODEL_TURN[name] || 0
    if (turn) geo.rotateY(turn * (Math.PI / 2))
    models[name] = { geo, foot: footprint(geo) }
  })

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const p = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)

  const sets = {} // name -> { items: [{ farm, near, mat }] }
  const boxes = []
  const circles = []

  for (const it of FARM_ITEMS) {
    const model = models[it.name]
    if (!model) continue
    const { foot } = model
    const cs = Math.cos(it.ry)
    const sn = Math.sin(it.ry)
    // footprint centre in the world
    const fx = it.x + foot.cx * cs + foot.cz * sn
    const fz = it.z - foot.cx * sn + foot.cz * cs

    let y
    if (it.kind === 'building') {
      // Sit on the lowest ground under the footprint so no corner floats
      y = getHeight(fx, fz)
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const lx = foot.cx + a * foot.hw
        const lz = foot.cz + b * foot.hd
        y = Math.min(y, getHeight(it.x + lx * cs + lz * sn, it.z - lx * sn + lz * cs))
      }
      y -= BUILDING_SINK
    } else {
      y = getHeight(it.x, it.z) - 0.05
    }

    q.setFromAxisAngle(up, it.ry)
    p.set(it.x, y, it.z)
    m4.compose(p, q, one)
    if (!sets[it.name]) sets[it.name] = { items: [] }
    sets[it.name].items.push({ farm: it.farm, near: it.kind !== 'building', mat: m4.toArray() })

    if (it.kind === 'animal') continue
    if (ROUND.has(it.name)) {
      circles.push({ x: fx, z: fz, r: Math.max(foot.hw, foot.hd) * COLLIDER_SHRINK })
    } else {
      boxes.push({
        x: fx,
        z: fz,
        rotY: it.ry,
        hw: Math.max(0.15, foot.hw * COLLIDER_SHRINK),
        hd: Math.max(0.15, foot.hd * COLLIDER_SHRINK),
      })
    }
  }

  const defs = Object.keys(sets).map((name) => {
    const small = sets[name].items[0].near
    return {
      name,
      geo: models[name].geo,
      items: sets[name].items,
      cast: QUALITY.shadows && (!small || TIER === 'high'),
      receive: QUALITY.shadows && !small,
    }
  })
  return { defs, boxes, circles }
}

export default function Farm() {
  const manifest = use(manifestPromise)
  const names = useMemo(() => FARM_NAMES.filter((n) => (manifest.farm || []).includes(n)), [manifest])
  const gltfs = useGLTF(names.map((n) => `/models/farm/${n}.glb`))
  const data = useMemo(() => build(names, gltfs), [names, gltfs])
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true }), [])

  const refs = useRef([])
  const st = useRef({ acc: 1 })
  const dir = useRef(new THREE.Vector3())
  const vis = useRef({ far: new Uint8Array(FARMSTEADS.length), near: new Uint8Array(FARMSTEADS.length) })

  useLayoutEffect(() => {
    setFarmColliders(data.boxes, data.circles)
    for (const m of refs.current) if (m) m.count = 0
    st.current.acc = 1 // rebuild on the next frame
    return () => setFarmColliders([], [])
  }, [data])

  useFrame(({ camera }, delta) => {
    const s = st.current
    s.acc += delta
    if (s.acc < 0.25) return
    s.acc = 0

    camera.getWorldDirection(dir.current)
    const fl = Math.hypot(dir.current.x, dir.current.z) || 1
    const fx = dir.current.x / fl
    const fz = dir.current.z / fl
    const px = camera.position.x
    const pz = camera.position.z

    const { far, near } = vis.current
    for (let i = 0; i < FARMSTEADS.length; i++) {
      const f = FARMSTEADS[i]
      const dx = f.x - px
      const dz = f.z - pz
      const d = Math.hypot(dx, dz)
      const behind = d > f.r + 30 && dx * fx + dz * fz < -0.3 * d
      far[i] = !behind && d < FARM_DRAW + f.r ? 1 : 0
      near[i] = far[i] && d < DETAIL_DRAW + f.r ? 1 : 0
    }

    data.defs.forEach((def, j) => {
      const mesh = refs.current[j]
      if (!mesh) return
      const arr = mesh.instanceMatrix.array
      let n = 0
      for (const it of def.items) {
        if (!(it.near ? near[it.farm] : far[it.farm])) continue
        arr.set(it.mat, n * 16)
        n++
      }
      mesh.count = n
      mesh.visible = n > 0 // empty meshes cost no draw call
      if (n > 0) mesh.instanceMatrix.needsUpdate = true
    })
  })

  return (
    <>
      {data.defs.map((d, i) => (
        <instancedMesh
          key={d.name}
          ref={(el) => {
            refs.current[i] = el
          }}
          args={[d.geo, mat, Math.max(1, d.items.length)]}
          frustumCulled={false}
          castShadow={d.cast}
          receiveShadow={d.receive}
        />
      ))}
    </>
  )
}
