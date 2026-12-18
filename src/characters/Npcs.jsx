import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { createNpcs } from './npcRoster'
import { updateNpc } from './npcSim'
import { ell, cyl, merge, flatUV, paint } from './geoKit'
import { player } from '../systems/playerState'
import { peds } from '../systems/roadState'
import { people } from './peopleState'
import { sky } from '../systems/skyState'
import { QUALITY } from '../systems/quality'
import { getHeight } from '../world/heightmap'
import { pointInBuilding } from '../world/cityLayout'

const HIP = 0.88
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0)
const base = new THREE.Matrix4()
const upper = new THREE.Matrix4()
const headM = new THREE.Matrix4()
const m = new THREE.Matrix4()
const T = new THREE.Matrix4()
const Rm = new THREE.Matrix4()
const S = new THREE.Matrix4()
const sv = new THREE.Vector3()

// Which hat each job wears: [mesh name, colour]
const HAT = {
  cop: ['hatCap', '#1b2a4a'],
  sweeper: ['hatCap', '#e07b00'],
  keeper: ['hatCap', '#1b2a4a'],
  ranger: ['hatCap', '#4b6b3a'],
  fisherman: ['hatCap', '#3d6b8c'],
  roadcrew: ['hatHard', '#f2c200'],
  farmer: ['hatStraw', '#d9b866'],
  tourist: ['hatStraw', '#efe0b4'],
  beachgoer: ['hatStraw', '#efe0b4'],
}

function chain(out, parent, x, y, z, rx = 0, rz = 0) {
  out.copy(parent).multiply(T.makeTranslation(x, y, z))
  if (rx) out.multiply(Rm.makeRotationX(rx))
  if (rz) out.multiply(Rm.makeRotationZ(rz))
  return out
}

// ---------- Textures ----------
function makeFaceTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 128, 128)
  const fx = 32 // front of the head sits at u = 0.25 of the sphere texture

  g.fillStyle = 'rgba(255,150,150,0.35)' // cheeks
  for (const s of [-1, 1]) {
    g.beginPath()
    g.ellipse(fx + s * 9, 74, 5, 3.5, 0, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = 'rgba(0,0,0,0.10)' // nose shadow
  g.beginPath()
  g.ellipse(fx, 70, 2.5, 3, 0, 0, Math.PI * 2)
  g.fill()

  g.fillStyle = '#231712' // eyes
  for (const s of [-1, 1]) {
    g.beginPath()
    g.ellipse(fx + s * 6, 58, 2.6, 3.4, 0, 0, Math.PI * 2)
    g.fill()
  }
  g.strokeStyle = '#3a2a20' // eyebrows
  g.lineWidth = 1.9
  g.lineCap = 'round'
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(fx + s * 3, 51)
    g.lineTo(fx + s * 10, 49.5)
    g.stroke()
  }
  g.strokeStyle = '#7a2e2a' // mouth
  g.lineWidth = 1.6
  g.beginPath()
  g.moveTo(fx - 4.5, 83)
  g.quadraticCurveTo(fx, 86.5, fx + 4.5, 83)
  g.stroke()

  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function makeClothTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = '#f4f4f4'
  g.fillRect(0, 0, 64, 64)
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`
    g.fillRect(Math.random() * 64, Math.random() * 64, 1, 1)
  }
  g.fillStyle = 'rgba(0,0,0,0.04)'
  for (let y = 0; y < 64; y += 2) g.fillRect(0, y, 64, 1)
  g.fillStyle = '#cfcfcf' // button line / trouser crease at the front
  g.fillRect(15.4, 8, 1.3, 48)
  g.fillStyle = '#b5b5b5'
  for (const y of [14, 24, 34, 44]) {
    g.beginPath()
    g.arc(16, y, 1.4, 0, Math.PI * 2)
    g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ---------- Body parts ----------
const W = '#ffffff'

function buildGeos() {
  const dome = (rx, ry, rz, theta, x, y, z, color) => {
    const g = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, theta)
    g.scale(rx, ry, rz)
    g.translate(x, y, z)
    flatUV(g)
    return paint(g, color)
  }

  const torso = merge([
    ell(0.15, 0.13, 0.11, 0, 0.1, 0, W, [12, 8]), // belly
    ell(0.2, 0.2, 0.125, 0, 0.35, 0, W, [14, 10]), // chest
    ell(0.24, 0.085, 0.11, 0, 0.53, 0, W, [14, 8]), // shoulders
    flatUV(ell(0.162, 0.035, 0.118, 0, 0.02, 0, '#555555', [12, 6])), // belt
  ])
  const arms = merge([
    ell(0.055, 0.15, 0.055, 0, -0.13, 0, W, [8, 6]),
    ell(0.045, 0.14, 0.045, 0, -0.41, 0, W, [8, 6]),
  ])
  const hands = flatUV(ell(0.042, 0.058, 0.032, 0, -0.59, 0, W, [8, 6]))
  const legs = merge([
    ell(0.095, 0.23, 0.095, 0, -0.21, 0, W, [10, 8]),
    ell(0.062, 0.22, 0.062, 0, -0.56, 0, W, [8, 8]),
  ])
  const shoes = merge([
    flatUV(ell(0.064, 0.05, 0.12, 0, -0.835, 0.045, W, [8, 6])),
    flatUV(ell(0.056, 0.04, 0.055, 0, -0.82, -0.04, W, [8, 6])),
  ])
  const head = merge([
    flatUV(cyl(0.05, 0.055, 0.12, 0, 0.04, 0, W, [0, 0, 0], 8)), // neck
    ell(0.115, 0.14, 0.125, 0, 0.2, 0, W, [16, 12]), // head (keeps the face texture)
    flatUV(ell(0.02, 0.025, 0.03, 0, 0.19, 0.125, W, [6, 5])), // nose
    flatUV(ell(0.022, 0.035, 0.015, 0.115, 0.2, 0, W, [6, 5])), // ears
    flatUV(ell(0.022, 0.035, 0.015, -0.115, 0.2, 0, W, [6, 5])),
  ])
  const hair = merge([
    dome(0.134, 0.136, 0.144, Math.PI * 0.36, 0, 0.205, -0.012, W),
    flatUV(ell(0.12, 0.125, 0.1, 0, 0.14, -0.07, W, [10, 8])),
  ])
  const hatCap = merge([
    dome(0.145, 0.12, 0.155, Math.PI * 0.5, 0, 0.235, 0, W),
    flatUV(ell(0.1, 0.011, 0.1, 0, 0.232, 0.125, '#9a9a9a', [10, 4])),
  ])
  const hatHard = merge([
    dome(0.15, 0.13, 0.16, Math.PI * 0.5, 0, 0.235, 0, W),
    flatUV(ell(0.17, 0.012, 0.175, 0, 0.232, 0.01, '#d8d8d8', [12, 4])),
    flatUV(ell(0.02, 0.025, 0.15, 0, 0.365, 0, '#e8e8e8', [6, 4])),
  ])
  const hatStraw = merge([
    flatUV(ell(0.28, 0.012, 0.28, 0, 0.25, 0, '#f0e0b0', [14, 4])),
    dome(0.135, 0.12, 0.14, Math.PI * 0.5, 0, 0.25, 0, '#d4b46a'),
  ])
  const tool = merge([
    flatUV(cyl(0.02, 0.025, 1, 0, 0.5, 0, W, [0, 0, 0], 5)),
    flatUV(ell(0.1, 0.06, 0.035, 0, 0.05, 0, '#4a3a2a', [8, 6])),
  ])
  return { torso, arms, hands, legs, shoes, head, hair, hatCap, hatHard, hatStraw, tool }
}

function makePlayerNpc() {
  return {
    id: 999,
    def: {
      role: 'player',
      speed: 0,
      tool: null,
      look: { skin: '#e0ac82', shirt: '#c9553d', pants: '#2b2f3a', hair: '#1b1512', hairOn: true, scale: 1 },
    },
    state: 'player',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    moving: false,
    pose: 'idle',
    phase: 0,
    cleared: false,
    hat: null,
  }
}

function zeroAll(n, i, M) {
  M.torso.setMatrixAt(i, ZERO)
  M.head.setMatrixAt(i, ZERO)
  M.hair.setMatrixAt(i, ZERO)
  M.tool.setMatrixAt(i, ZERO)
  if (n.hat) M[n.hat[0]].setMatrixAt(i, ZERO)
  for (const k of [i * 2, i * 2 + 1]) {
    M.arms.setMatrixAt(k, ZERO)
    M.hands.setMatrixAt(k, ZERO)
    M.legs.setMatrixAt(k, ZERO)
    M.shoes.setMatrixAt(k, ZERO)
  }
}

function draw(n, i, time, M, camDist) {
  if (n.state === 'hidden' || camDist > QUALITY.npcDist) {
    if (!n.cleared) {
      zeroAll(n, i, M)
      n.cleared = true
    }
    return
  }
  n.cleared = false

  const d = n.def
  const sc = d.look.scale
  const ph = n.phase
  let legL = 0
  let legR = 0
  let armL = 0
  let armR = 0
  let armZ = 0.07
  let lean = 0
  let drop = 0
  let bob = 0
  let wig = 0

  switch (n.pose) {
    case 'walk': {
      const amp = Math.min(0.95, 0.3 + d.speed * 0.16)
      legL = Math.sin(ph) * amp
      legR = -legL
      armL = -legL * 0.9
      armR = -legR * 0.9
      bob = Math.abs(Math.cos(ph)) * 0.03
      if (d.speed > 2.5) lean = 0.14
      break
    }
    case 'jump':
      legL = -0.5
      legR = 0.35
      armL = -2.3
      armR = -2.0
      armZ = 0.35
      break
    case 'sweep':
      legL = Math.sin(ph) * 0.25
      legR = -legL
      armL = -0.85
      armR = -0.85
      wig = Math.sin(time * 2.6 + n.id)
      break
    case 'hammer':
      armR = -1.5 + Math.sin(time * 5.5 + n.id) * 0.8
      armL = -0.6
      lean = 0.15
      break
    case 'photo':
      armL = -1.5 + Math.sin(time * 1.5 + n.id) * 0.05
      armR = -1.5
      break
    case 'sit':
      legL = -1.45
      legR = -1.45
      drop = 0.42
      armL = -0.8
      armR = -1.0
      break
    case 'signal':
      armR = -1.6 + Math.sin(time * 2.4) * 0.5
      armL = -0.2
      break
    case 'dig':
      lean = 0.55
      armL = -0.6 + Math.sin(time * 3.2 + n.id) * 0.7
      armR = -0.6 + Math.sin(time * 3.2 + n.id + 0.6) * 0.7
      break
    default: // idle
      armL = Math.sin(time * 1.3 + n.id) * 0.04
      armR = -armL
      bob = Math.sin(time * 1.6 + n.id) * 0.006
  }

  base.makeRotationY(n.yaw)
  base.scale(sv.set(sc, sc, sc))
  base.setPosition(n.x, n.y + (bob - drop) * sc, n.z)
  chain(upper, base, 0, HIP, 0, lean)

  M.torso.setMatrixAt(i, upper)
  chain(headM, upper, 0, 0.6, 0)
  M.head.setMatrixAt(i, headM)
  if (d.look.hairOn) M.hair.setMatrixAt(i, headM)
  else M.hair.setMatrixAt(i, ZERO)
  if (n.hat) M[n.hat[0]].setMatrixAt(i, headM)

  chain(m, upper, 0.265, 0.54, 0, armL, armZ)
  M.arms.setMatrixAt(i * 2, m)
  M.hands.setMatrixAt(i * 2, m)
  chain(m, upper, -0.265, 0.54, 0, armR, -armZ)
  M.arms.setMatrixAt(i * 2 + 1, m)
  M.hands.setMatrixAt(i * 2 + 1, m)

  chain(m, base, 0.1, HIP, 0, legL)
  M.legs.setMatrixAt(i * 2, m)
  M.shoes.setMatrixAt(i * 2, m)
  chain(m, base, -0.1, HIP, 0, legR)
  M.legs.setMatrixAt(i * 2 + 1, m)
  M.shoes.setMatrixAt(i * 2 + 1, m)

  if (d.tool === 'broom') {
    m.copy(base)
      .multiply(T.makeTranslation(0.22 + wig * 0.5, 0, 0.9))
      .multiply(Rm.makeRotationX(-0.35))
      .multiply(S.makeScale(1, 1.25, 1))
    M.tool.setMatrixAt(i, m)
  } else if (d.tool === 'rod') {
    m.copy(base)
      .multiply(T.makeTranslation(0.3, 0.78, 0.42))
      .multiply(Rm.makeRotationX(0.95))
      .multiply(S.makeScale(1, 2.4, 1))
    M.tool.setMatrixAt(i, m)
  } else {
    M.tool.setMatrixAt(i, ZERO)
  }
}

export default function Npcs() {
  const npcs = useMemo(createNpcs, [])
  const all = useMemo(() => {
    npcs.forEach((n) => {
      n.hat = HAT[n.def.role] || null
    })
    const list = [...npcs, makePlayerNpc()]
    people.all = list
    return list
  }, [npcs])
  const N = all.length

  const geo = useMemo(buildGeos, [])
  const mats = useMemo(() => {
    const cloth = makeClothTexture()
    return {
      cloth: new THREE.MeshLambertMaterial({ map: cloth, vertexColors: true }),
      face: new THREE.MeshLambertMaterial({ map: makeFaceTexture(), vertexColors: true }),
      plain: new THREE.MeshLambertMaterial({ vertexColors: true }),
    }
  }, [])
  const M = useRef({})

  useLayoutEffect(() => {
    const parts = M.current
    const c = new THREE.Color()
    const paintMesh = (mesh, count, colorOf) => {
      for (let k = 0; k < count; k++) mesh.setColorAt(k, c.set(colorOf(k)))
      mesh.instanceColor.needsUpdate = true
    }
    const L = (k) => all[k].def.look

    // Start with everything invisible
    for (const key in parts) {
      for (let k = 0; k < parts[key].count; k++) parts[key].setMatrixAt(k, ZERO)
    }

    paintMesh(parts.torso, N, (k) => L(k).shirt)
    paintMesh(parts.head, N, (k) => L(k).skin)
    paintMesh(parts.hair, N, (k) => L(k).hair)
    paintMesh(parts.tool, N, () => '#7a5a3a')
    paintMesh(parts.arms, N * 2, (k) => L(k >> 1).shirt)
    paintMesh(parts.hands, N * 2, (k) => L(k >> 1).skin)
    paintMesh(parts.legs, N * 2, (k) => L(k >> 1).pants)
    paintMesh(parts.shoes, N * 2, () => '#2a2522')
    for (const key of ['hatCap', 'hatHard', 'hatStraw']) {
      paintMesh(parts[key], N, (k) => (all[k].hat && all[k].hat[0] === key ? all[k].hat[1] : '#ffffff'))
    }
  }, [all, N])

  // Dev helper: N teleports you next to the next visible NPC
  useEffect(() => {
    let k = 0
    const onKey = (e) => {
      if (e.code !== 'KeyN') return
      const vis = npcs.filter((n) => n.state !== 'hidden')
      if (!vis.length) return
      const n = vis[k++ % vis.length]
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2
        const x = n.x + Math.cos(ang) * 4
        const z = n.z + Math.sin(ang) * 4
        if (getHeight(x, z) > 0.2 && !pointInBuilding(x, z, 0.8)) {
          player.pos.set(x, getHeight(x, z), z)
          return
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [npcs])

  useFrame(({ clock }, delta) => {
    const parts = M.current
    if (!parts.torso) return
    const dt = Math.min(delta, 0.1)
    const t = sky.time
    const time = clock.elapsedTime
    const pl = player.pos

    for (let i = 0; i < N - 1; i++) {
      const n = all[i]
      updateNpc(n, dt, t, pl)
      // NPCs shown by an animated model are hidden here
      draw(n, i, time, parts, people.skinned[i] ? 1e9 : Math.hypot(n.x - pl.x, n.z - pl.z))
    }
    // Tell the traffic where people are, so cars brake for them
    peds.n = Math.min(N - 1, peds.x.length)
    for (let i = 0; i < peds.n; i++) {
      peds.x[i] = all[i].x
      peds.z[i] = all[i].z
    }

    // You (the player) use the same character
    const pn = all[N - 1]
    const sp = Math.min(player.speed, 12)
    pn.x = pl.x
    pn.y = player.hidden ? -500 : pl.y // hidden while sitting in a car
    pn.z = pl.z
    pn.yaw = player.facing
    pn.def.speed = sp
    pn.moving = sp > 0.4
    if (pn.moving) pn.phase += Math.min(18, 2 + sp * 1.4) * dt
    pn.pose = !player.grounded ? 'jump' : pn.moving ? 'walk' : 'idle'
    if (player.riding === 'bike' || player.riding === 'moto') pn.pose = 'sit'
    draw(pn, N - 1, time, parts, people.playerSkinned ? 1e9 : 0)

    for (const k in parts) parts[k].instanceMatrix.needsUpdate = true
  })

  const cast = QUALITY.shadows
  const ref = (key) => (el) => {
    M.current[key] = el
  }
  const mesh = (key, geometry, material, count, shadow = true) => (
    <instancedMesh
      ref={ref(key)}
      args={[geometry, material, count]}
      frustumCulled={false}
      castShadow={shadow && cast}
    />
  )

  return (
    <>
      {mesh('torso', geo.torso, mats.cloth, N)}
      {mesh('head', geo.head, mats.face, N)}
      {mesh('hair', geo.hair, mats.plain, N, false)}
      {mesh('hatCap', geo.hatCap, mats.plain, N, false)}
      {mesh('hatHard', geo.hatHard, mats.plain, N, false)}
      {mesh('hatStraw', geo.hatStraw, mats.plain, N, false)}
      {mesh('arms', geo.arms, mats.cloth, N * 2)}
      {mesh('hands', geo.hands, mats.plain, N * 2, false)}
      {mesh('legs', geo.legs, mats.cloth, N * 2)}
      {mesh('shoes', geo.shoes, mats.plain, N * 2, false)}
      {mesh('tool', geo.tool, mats.plain, N, false)}
    </>
  )
}