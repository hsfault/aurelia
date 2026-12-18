import { use, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { manifestPromise, bakeScene, fitGeometry } from './assets'
import { getHeight, noise, LAKES, HALF } from './heightmap'
import { pathDistance, eastShore, CABIN, LIGHTHOUSE, DOCK } from './landmarks'
import { nearFarm, FARM_FIELDS } from './farmLayout'
import { makePineGeometry, makeBroadleafGeometry } from './natureData'
import { QUALITY, TIER } from '../systems/quality'

// ================= Calibration (tune by eye) =================
// Distances in metres. tree = full-detail trees, lo = simplified trees (every tree),
// far = simplified trees beyond lo (only 1 in farKeep of them), rock/cover = full detail.
// midVariants = how many shape variants per tree kind in the simplified tiers (fewer = fewer draw calls)
const LOD = {
  low: { tree: 60, lo: 220, far: 460, farKeep: 3, midVariants: 2, rock: 110, cover: 45 },
  medium: { tree: 90, lo: 300, far: 620, farKeep: 2, midVariants: 3, rock: 170, cover: 70 },
  high: { tree: 170, lo: 620, far: 1000, farKeep: 1, midVariants: 5, rock: 260, cover: 110 },
}[TIER]
// A simplified tree model with more triangles than this is treated as "not simplified yet"
// and the procedural cone/ball tree is used instead (run: node tools/convert-assets.mjs --lod-only)
const LOD_MAX_TRIS = 700
// ==============================================================
const HI_R = [LOD.tree, LOD.rock, LOD.cover] // indexed by KIND
const KIND = { tree: 0, rock: 1, cover: 2 }
const CELL = 48

// Which models belong to which group, and how big each should be (h = height, w = width, in metres)
const CATS = [
  { id: 'pine', re: /^PineTree_[1-5]$/, h: 12, kind: 'tree', lo: 'pine', tint: [1, 1, 1] },
  { id: 'snowpine', re: /^PineTree_Snow_[1-3]$/, h: 12, kind: 'tree', lo: 'pine', tint: [2.3, 2.4, 2.5] },
  { id: 'common', re: /^CommonTree_[1-5]$/, h: 9, kind: 'tree', lo: 'broad', tint: [1.1, 1, 0.9] },
  { id: 'autumn', re: /^(CommonTree|BirchTree)_Autumn_\d+$/, h: 9, kind: 'tree', lo: 'broad', tint: [2.6, 0.8, 0.5] },
  { id: 'birch', re: /^BirchTree_[1-3]$/, h: 10, kind: 'tree', lo: 'broad', tint: [1.25, 1.3, 1] },
  { id: 'willow', re: /^Willow_\d+$/, h: 9, kind: 'tree', lo: 'broad', tint: [1, 1.2, 0.9] },
  { id: 'palm', re: /^PalmTree_\d+$/, h: 8, kind: 'tree', lo: null, tint: [1, 1, 1] },
  { id: 'rock', re: /^Rock_(Moss_)?\d+$/, h: 1.4, kind: 'rock' },
  { id: 'snowrock', re: /^Rock_Snow_\d+$/, h: 2.2, kind: 'rock' },
  { id: 'bush', re: /^(Bush|BushBerries)(_\d+)?$/, h: 1.1, kind: 'cover', wind: true },
  { id: 'grass', re: /^Grass(_\d+|_Short)?$/, h: 0.6, kind: 'cover', wind: true },
  { id: 'flower', re: /^(Flowers|Plant(_\d+)?)$/, h: 0.55, kind: 'cover', wind: true },
  { id: 'wheat', re: /^Wheat$/, h: 1.0, kind: 'cover', wind: true },
  { id: 'corn', re: /^Corn(_\d+)?$/, h: 1.8, kind: 'cover', wind: true },
  { id: 'lily', re: /^Lilypad$/, w: 1.3, kind: 'cover' },
  { id: 'stump', re: /^(TreeStump|WoodLog)(_Moss)?$/, h: 0.7, kind: 'cover' },
]

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function slopeAt(x, z, h) {
  return Math.hypot(getHeight(x + 3, z) - h, getHeight(x, z + 3) - h) / 3
}

const land = (x, z, lo = 2.4, hi = 60) => {
  const h = getHeight(x, z)
  return h > lo && h < hi
}

// ---------- Wind sway ----------
const windU = { value: 0 }

function makeMat(strength, key) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  if (strength > 0) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windU
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float ph = uTime * 1.3 + instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
          float bend = ${strength.toFixed(4)} * position.y * position.y;
          transformed.x += sin(ph) * bend;
          transformed.z += cos(ph * 0.8) * bend * 0.6;`
        )
    }
    m.customProgramCacheKey = () => key
  }
  return m
}

// ---------- Where everything goes ----------
function generate(cats) {
  const rand = mulberry32(4242)
  const R = (a, b) => a + (b - a) * rand()
  const idx = Object.fromEntries(cats.map((c, i) => [c.id, i]))
  const has = (id) => idx[id] !== undefined
  const first = (...ids) => ids.find(has)
  const items = []

  const add = (id, x, z, o = {}) => {
    const ci = idx[id]
    const v = Math.floor(rand() * cats[ci].geos.length)
    const s = o.s ?? 1
    const sxz = s * (o.sxz ?? R(0.9, 1.1))
    const l = R(0.88, 1.1)
    items.push({
      ci,
      v,
      x,
      y: o.y ?? getHeight(x, z) + (o.dy ?? -0.2),
      z,
      ry: R(0, Math.PI * 2),
      rx: o.rx ?? 0,
      rz: o.rz ?? 0,
      sx: sxz,
      sy: s * (o.sy ?? 1),
      sz: sxz,
      r: l * R(0.96, 1.04),
      g: l,
      b: l * R(0.94, 1.04),
    })
  }

  const inCity = (x, z) => Math.abs(x) < 290 && Math.abs(z) < 290
  const marks = [[CABIN, 18], [LIGHTHOUSE, 18]]
  const nearMark = (x, z) => marks.some(([m, r]) => Math.hypot(x - m.x, z - m.z) < r) || nearFarm(x, z, 6)
  const nearLake = (x, z) => LAKES.some(([lx, lz, lr]) => Math.hypot(x - lx, z - lz) < lr * 1.5)

  // ---- Trees: forest patches in the north, sparse elsewhere
  let placed = 0
  let tries = 0
  while (placed < QUALITY.trees && tries < 120000) {
    tries++
    const x = R(-HALF + 40, HALF - 40)
    const z = R(-HALF + 40, HALF - 40)
    if (inCity(x, z)) continue

    const north = smooth(-250, -600, z)
    const blob = noise(x * 0.008 + 50, z * 0.008 + 50)
    const forest = north * smooth(0.42, 0.62, blob)
    const west = smooth(-300, -600, x) * (1 - north) // open farmland in the west
    if (rand() > forest + 0.05 * (1 - west * 0.9)) continue

    const h = getHeight(x, z)
    if (h < 2.4 || h > 70) continue
    if (slopeAt(x, z, h) > 0.8) continue
    if (pathDistance(x, z) < 4 || nearMark(x, z)) continue

    let id
    if (h > 36 && has('snowpine') && rand() < 0.85) {
      id = 'snowpine'
    } else if (h < 4.2 && nearLake(x, z) && has('willow') && rand() < 0.6) {
      id = 'willow'
    } else {
      const autumn = noise(x * 0.005 + 200, z * 0.005 + 200) > 0.64
      const conifer = rand() < 0.3 + 0.6 * north + (h > 22 ? 0.3 : 0)
      if (conifer) id = first('pine', 'common')
      else if (autumn && rand() < 0.8) id = first('autumn', 'common', 'pine')
      else if (rand() < 0.35) id = first('birch', 'common', 'pine')
      else id = first('common', 'pine', 'birch')
    }
    if (!id) continue
    add(id, x, z, { s: R(0.75, 1.3) })
    placed++
  }

  // ---- Palms along the beach
  if (has('palm')) {
    for (let k = 0; k < 28; k++) {
      const z = R(-420, 420)
      const sx = eastShore(z)
      if (sx == null) continue
      const x = sx - R(4, 16)
      const h = getHeight(x, z)
      if (h < 0.8 || h > 6) continue
      add('palm', x, z, { s: R(0.85, 1.2) })
    }
  }

  // ---- Rocks: shorelines, steep slopes, a few in the open
  if (has('rock') || has('snowrock')) {
    let n = 0
    let t = 0
    while (n < QUALITY.rocks && t < 80000) {
      t++
      const x = R(-HALF + 40, HALF - 40)
      const z = R(-HALF + 40, HALF - 40)
      if (inCity(x, z) || nearFarm(x, z, 4)) continue
      const h = getHeight(x, z)
      if (h < -0.3 || h > 90) continue
      const sl = slopeAt(x, z, h)
      const shore = h < 1.8
      const steep = sl > 0.35
      if (!((shore && rand() < 0.35) || (steep && rand() < 0.6) || rand() < 0.015)) continue
      const id = h > 45 && has('snowrock') ? 'snowrock' : first('rock', 'snowrock')
      const big = steep && h > 15
      add(id, x, z, {
        s: big ? R(1.8, 4.2) : R(0.6, 2.0),
        sy: R(0.7, 1.1),
        rx: R(-0.15, 0.15),
        rz: R(-0.15, 0.15),
        dy: -0.15,
      })
      n++
    }
  }

  // ---- Ground cover: clumps of grass, flowers, bushes, a few stumps
  let clumps = 0
  tries = 0
  while (clumps < QUALITY.clumps && tries < 60000) {
    tries++
    const x = R(-HALF + 40, HALF - 40)
    const z = R(-HALF + 40, HALF - 40)
    if (inCity(x, z)) continue
    const h = getHeight(x, z)
    if (h < 2.6 || h > 45) continue
    if (slopeAt(x, z, h) > 0.6) continue
    const meadow = smooth(-250, -650, x)
    const floor = smooth(-250, -600, z)
    if (rand() > 0.25 + 0.5 * meadow + 0.3 * floor) continue
    if (pathDistance(x, z) < 2.5) continue

    clumps++
    const n = 10 + Math.floor(rand() * 7)
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2
      const rr = Math.sqrt(rand()) * 6
      const tx = x + Math.cos(a) * rr
      const tz = z + Math.sin(a) * rr
      const th = getHeight(tx, tz)
      if (th < 2.4 || nearFarm(tx, tz)) continue
      const roll = rand()
      let id
      if (roll < 0.5) id = first('grass')
      else if (roll < 0.72) id = first('flower', 'grass')
      else if (roll < 0.84) id = th > 2.8 ? first('bush', 'grass') : null
      else if (roll < 0.86 && floor > 0.4) id = first('stump')
      else id = first('grass')
      if (!id) continue
      add(id, tx, tz, { s: R(0.8, 1.4), dy: -0.03 })
    }
  }

  // ---- Wheat and corn fields of every farmstead (rows follow the farm's rotation)
  if (has('wheat') || has('corn')) {
    for (const f of FARM_FIELDS) {
      const id = f.crop === 'corn' ? first('corn', 'wheat') : first('wheat', 'corn')
      const c = Math.cos(f.rotY)
      const sn = Math.sin(f.rotY)
      for (let gx = -f.hw; gx <= f.hw; gx += 1.15) {
        for (let gz = -f.hd; gz <= f.hd; gz += 1.2) {
          const lx = gx + R(-0.15, 0.15)
          const lz = gz + R(-0.15, 0.15)
          const x = f.x + lx * c + lz * sn
          const z = f.z - lx * sn + lz * c
          if (!land(x, z, 2.4, 40)) continue
          add(id, x, z, { s: R(0.9, 1.15), dy: -0.03 })
        }
      }
    }
  }

  // ---- Lilypads on the lakes
  if (has('lily')) {
    LAKES.forEach(([lx, lz, lr]) => {
      for (let k = 0; k < 30; k++) {
        const a = R(0, Math.PI * 2)
        const r = Math.sqrt(rand()) * lr * 0.7
        const x = lx + Math.cos(a) * r
        const z = lz + Math.sin(a) * r
        const h = getHeight(x, z)
        if (h > -0.5 || h < -4) continue
        if (DOCK && Math.hypot(x - DOCK.x, z - DOCK.z) < 14) continue
        add('lily', x, z, { y: 0.03, s: R(0.8, 1.3) })
      }
    })
  }

  return items
}

// ---------- Load models, generate the world, pack it into fast arrays ----------
function build(catList, gltfs) {
  const list = Array.isArray(gltfs) ? gltfs : [gltfs]
  let g = 0
  const cats = catList.map((c) => ({
    ...c,
    geos: c.names.map(() => {
      const baked = bakeScene(list[g++].scene)
      if (!baked) return new THREE.BoxGeometry(0.01, 0.01, 0.01)
      return fitGeometry(baked, c.w ?? c.h, c.w ? 'w' : 'h')
    }),
  }))
  // Simplified models (loaded after all full models, in the same order as midNames)
  let heavy = false
  cats.forEach((c) => {
    c.midGeos = c.midNames.map(() => {
      const baked = bakeScene(list[g++].scene)
      if (!baked) return null
      const tris = baked.attributes.position.count / 3
      if (tris > LOD_MAX_TRIS) {
        heavy = true
        return null
      }
      return fitGeometry(baked, c.w ?? c.h, c.w ? 'w' : 'h')
    })
    if (c.midGeos.some((x) => !x)) c.midGeos = []
  })
  if (heavy) {
    console.warn('[AURELIA] simplified trees are not simplified yet: run node tools/convert-assets.mjs --lod-only')
  }

  const mats = {
    tree: makeMat(0.0035, 'wind-tree'),
    cover: makeMat(0.12, 'wind-cover'),
    plain: makeMat(0, 'plain'),
  }

  const items = generate(cats)
  const N = items.length
  const meshBase = []
  let total = 0
  cats.forEach((c) => {
    meshBase.push(total)
    total += c.geos.length
  })

  // Simplified-tree meshes: the model's own _lod variants, or the shared procedural cone/ball tree
  const midDefs = []
  const midBase = new Int16Array(cats.length).fill(-1)
  const midCount = new Int16Array(cats.length)
  let procPine = -1
  let procBroad = -1
  cats.forEach((c, ci) => {
    if (c.kind !== 'tree') return
    if (c.midGeos.length) {
      midBase[ci] = midDefs.length
      midCount[ci] = c.midGeos.length
      c.midGeos.forEach((geo) => midDefs.push({ geo, proc: false, cap: 0 }))
    } else if (c.lo === 'pine') {
      if (procPine < 0) {
        const geo = makePineGeometry()
        fitGeometry(geo, 12)
        procPine = midDefs.length
        midDefs.push({ geo, proc: true, cap: 0 })
      }
      midBase[ci] = procPine
      midCount[ci] = 1
    } else if (c.lo === 'broad') {
      if (procBroad < 0) {
        const geo = makeBroadleafGeometry()
        fitGeometry(geo, 9.3)
        procBroad = midDefs.length
        midDefs.push({ geo, proc: true, cap: 0 })
      }
      midBase[ci] = procBroad
      midCount[ci] = 1
    }
  })

  const caps = new Int32Array(total)
  const X = new Float32Array(N)
  const Z = new Float32Array(N)
  const CAT = new Int16Array(N)
  const MESH = new Int16Array(N)
  const MID = new Int16Array(N)
  const KEEP = new Uint8Array(N)
  const COL = new Float32Array(N * 3)
  const MAT = new Float32Array(N * 16)
  const kindOf = new Uint8Array(cats.length)
  const loTint = new Float32Array(cats.length * 3)
  const grid = new Map()

  cats.forEach((c, ci) => {
    kindOf[ci] = KIND[c.kind]
    const t = c.tint || [1, 1, 1]
    loTint.set(t, ci * 3)
  })

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()

  items.forEach((it, i) => {
    X[i] = it.x
    Z[i] = it.z
    CAT[i] = it.ci
    MESH[i] = meshBase[it.ci] + it.v
    caps[MESH[i]]++
    MID[i] = midBase[it.ci] >= 0 ? midBase[it.ci] + (it.v % midCount[it.ci]) : -1
    if (MID[i] >= 0) midDefs[MID[i]].cap++
    KEEP[i] = i % LOD.farKeep === 0 ? 1 : 0
    COL[i * 3] = it.r
    COL[i * 3 + 1] = it.g
    COL[i * 3 + 2] = it.b
    e.set(it.rx, it.ry, it.rz)
    q.setFromEuler(e)
    p.set(it.x, it.y, it.z)
    s.set(it.sx, it.sy, it.sz)
    m4.compose(p, q, s)
    m4.toArray(MAT, i * 16)

    const key = Math.floor(it.x / CELL) * 4096 + Math.floor(it.z / CELL)
    let cell = grid.get(key)
    if (!cell) {
      cell = []
      grid.set(key, cell)
    }
    cell.push(i)
  })

  const hiDefs = cats.flatMap((c, ci) =>
    c.geos.map((geo, v) => ({
      geo,
      mat: c.kind === 'tree' ? mats.tree : c.wind ? mats.cover : mats.plain,
      cap: Math.max(1, caps[meshBase[ci] + v]),
      cast: c.kind === 'tree' && QUALITY.treeShadows,
    }))
  )

  const loDefs = midDefs.map((d) => ({ geo: d.geo, mat: mats.tree, cap: Math.max(1, d.cap) }))
  const midProc = Uint8Array.from(midDefs, (d) => (d.proc ? 1 : 0))

  return {
    X, Z, CAT, MESH, MID, KEEP, MAT, COL, grid, kindOf, loTint, midProc, hiDefs, loDefs,
    hiCnt: new Int32Array(total),
    loCnt: new Int32Array(loDefs.length),
  }
}

// Sends only the used part of the instance buffers to the GPU (not the whole buffer)
function finish(m, n) {
  if (!m) return
  m.count = n
  m.visible = n > 0
  if (!m.visible) return
  m.instanceMatrix.clearUpdateRanges()
  m.instanceMatrix.addUpdateRange(0, n * 16)
  m.instanceMatrix.needsUpdate = true
  if (m.instanceColor) {
    m.instanceColor.clearUpdateRanges()
    m.instanceColor.addUpdateRange(0, n * 3)
    m.instanceColor.needsUpdate = true
  }
}

// ---------- Per-update: copy only what is near and in front of the camera ----------
function rebuild(data, hiRefs, loRefs, px, pz, fx, fz) {
  const { X, Z, CAT, MESH, MID, KEEP, MAT, COL, grid, kindOf, loTint, midProc, hiCnt, loCnt } = data
  hiCnt.fill(0)
  loCnt.fill(0)

  const maxR = LOD.far
  const loR = LOD.lo
  const c0x = Math.floor((px - maxR) / CELL)
  const c1x = Math.floor((px + maxR) / CELL)
  const c0z = Math.floor((pz - maxR) / CELL)
  const c1z = Math.floor((pz + maxR) / CELL)

  for (let cx = c0x; cx <= c1x; cx++) {
    for (let cz = c0z; cz <= c1z; cz++) {
      const list = grid.get(cx * 4096 + cz)
      if (!list) continue
      for (let k = 0; k < list.length; k++) {
        const i = list[k]
        const dx = X[i] - px
        const dz = Z[i] - pz
        const d2 = dx * dx + dz * dz
        const kind = kindOf[CAT[i]]
        const hiR = HI_R[kind]
        const lim = kind === 0 ? maxR : hiR
        if (d2 > lim * lim) continue
        const d = Math.sqrt(d2)
        if (d > 25 && dx * fx + dz * fz < -0.3 * d) continue // behind the camera

        if (d <= hiR) {
          const mi = MESH[i]
          const mesh = hiRefs[mi]
          if (!mesh || !mesh.instanceColor) continue
          const n = hiCnt[mi]++
          const arr = mesh.instanceMatrix.array
          const o = n * 16
          const s = i * 16
          for (let t = 0; t < 16; t++) arr[o + t] = MAT[s + t]
          const ca = mesh.instanceColor.array
          ca[n * 3] = COL[i * 3]
          ca[n * 3 + 1] = COL[i * 3 + 1]
          ca[n * 3 + 2] = COL[i * 3 + 2]
        } else if (MID[i] >= 0 && (d <= loR || KEEP[i])) {
          const li = MID[i]
          const mesh = loRefs[li]
          if (!mesh || !mesh.instanceColor) continue
          const n = loCnt[li]++
          const arr = mesh.instanceMatrix.array
          const o = n * 16
          const s = i * 16
          for (let t = 0; t < 16; t++) arr[o + t] = MAT[s + t]
          const ca = mesh.instanceColor.array
          if (midProc[li]) {
            // the procedural tree has no colours of its own, so tint it like its kind
            const ct = CAT[i] * 3
            ca[n * 3] = COL[i * 3] * loTint[ct]
            ca[n * 3 + 1] = COL[i * 3 + 1] * loTint[ct + 1]
            ca[n * 3 + 2] = COL[i * 3 + 2] * loTint[ct + 2]
          } else {
            ca[n * 3] = COL[i * 3]
            ca[n * 3 + 1] = COL[i * 3 + 1]
            ca[n * 3 + 2] = COL[i * 3 + 2]
          }
        }
      }
    }
  }

  // Empty meshes are hidden so they cost no draw call
  for (let j = 0; j < hiRefs.length; j++) finish(hiRefs[j], hiCnt[j])
  for (let j = 0; j < loRefs.length; j++) finish(loRefs[j], loCnt[j])
}

export default function NatureAssets() {
  const manifest = use(manifestPromise)

  const catList = useMemo(() => {
    const names = manifest.nature || []
    const lods = new Set((manifest.lod && manifest.lod.nature) || [])
    return CATS.map((c) => {
      const own = names.filter((n) => c.re.test(n)).sort()
      // Simplified variants: the first few that have a _lod copy
      const midNames = c.kind === 'tree' ? own.slice(0, LOD.midVariants) : []
      return { ...c, names: own, midNames: midNames.every((n) => lods.has(n)) ? midNames : [] }
    }).filter((c) => c.names.length > 0)
  }, [manifest])

  const urls = useMemo(
    () => [
      ...catList.flatMap((c) => c.names.map((n) => `/models/nature/${n}.glb`)),
      ...catList.flatMap((c) => c.midNames.map((n) => `/models/nature/${n}_lod.glb`)),
    ],
    [catList]
  )
  const gltfs = useGLTF(urls)
  const data = useMemo(() => build(catList, gltfs), [catList, gltfs])

  const hiRefs = useRef([])
  const loRefs = useRef([])
  const st = useRef({ acc: 0, px: 1e9, pz: 1e9, fx: 0, fz: 0 })
  const dir = useRef(new THREE.Vector3())

  useLayoutEffect(() => {
    const white = new THREE.Color(1, 1, 1)
    for (const m of [...hiRefs.current, ...loRefs.current]) {
      if (!m) continue
      m.setColorAt(0, white) // allocates the per-instance colour buffer
      m.count = 0
    }
    st.current.px = 1e9 // force a rebuild on the next frame
  }, [data])

  useFrame(({ camera, clock }, delta) => {
    windU.value = clock.elapsedTime

    const s = st.current
    s.acc += delta
    if (s.acc < 0.1) return

    camera.getWorldDirection(dir.current)
    let fx = dir.current.x
    let fz = dir.current.z
    const fl = Math.hypot(fx, fz) || 1
    fx /= fl
    fz /= fl

    const moved = Math.hypot(camera.position.x - s.px, camera.position.z - s.pz) > 3
    const turned = fx * s.fx + fz * s.fz < 0.94
    if (!(moved || turned || s.acc > 0.5)) return

    s.acc = 0
    s.px = camera.position.x
    s.pz = camera.position.z
    s.fx = fx
    s.fz = fz
    rebuild(data, hiRefs.current, loRefs.current, s.px, s.pz, fx, fz)
  })

  return (
    <>
      {data.hiDefs.map((d, i) => (
        <instancedMesh
          key={'h' + i}
          ref={(el) => {
            hiRefs.current[i] = el
          }}
          args={[d.geo, d.mat, d.cap]}
          frustumCulled={false}
          castShadow={d.cast}
        />
      ))}
      {data.loDefs.map((d, i) => (
        <instancedMesh
          key={'l' + i}
          ref={(el) => {
            loRefs.current[i] = el
          }}
          args={[d.geo, d.mat, d.cap]}
          frustumCulled={false}
        />
      ))}
    </>
  )
}