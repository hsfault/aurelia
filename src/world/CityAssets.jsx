import { use, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { manifestPromise, bakeUV, fitGeometry } from './assets'
import { planCity } from './cityPlan'
import { makeTower } from './towers'
import { footprints } from './cityLayout'
import { CITY_Y } from './heightmap'
import { WORLD_SCALE } from './worldScale'
import { sky } from '../systems/skyState'
import { QUALITY, TIER } from '../systems/quality'

// Which way the doors face in the original models, as a rotation:
// 0 = +z (default), Math.PI / 2 = +x, Math.PI = -z, -Math.PI / 2 = -x.
const DOOR_ANGLE = 0
const TOWER_VARIANTS = 12
// Height of the 1-storey building model (metres, before WORLD_SCALE); every building scales with it
const ONE_STORY_H = 5.8

// Shop signs: height above the ground (metres) and how far in front of the wall
const SIGN_Y = 3.6 * WORLD_SCALE
const SIGN_OUT = 0.15

// Which buildings carry which shop signs
const SHOPS = {
  '1Story_Sign': ['Sign_Bakery', 'Sign_Barbershop'],
  '2Story_Sign': ['Sign_Pharmacy', 'Sign_Hardware', 'Sign_Bookshop', 'Sign_Barbershop'],
  '4Story_Wide_2Doors_Roof': ['CasinoSign'],
}
const CASINO_BUILDING = '4Story_Wide_2Doors_Roof'
const PALETTE_SKIP = new Set(['Signs', 'Casino'])

// Distances (metres): full detail "hi", simplified "mid", plain boxes up to "lo".
// Skyscrapers stay detailed out to "tower".
const LOD = {
  low: { hi: 115, mid: 260, lo: 520, tower: 360 },
  medium: { hi: 150, mid: 340, lo: 650, tower: 470 },
  high: { hi: 260, mid: 520, lo: 1000, tower: 750 },
}[TIER]

const litU = { value: 0 }

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const lightsOn = () => 1 - smooth(-0.04, 0.14, sky.sunDir.y)
const toArray = (x) => (Array.isArray(x) ? x : [x])

// ---------- The 12 colour palettes, stacked into one small picture ----------
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => reject(new Error(`missing ${url} - run the converter again`))
    im.src = url
  })
}

const atlasPromise = manifestPromise.then(async (m) => {
  const names = m.cityTextures || []
  if (!names.length) throw new Error('no city colour palettes in the manifest - run the converter again')
  const imgs = await Promise.all(names.map((n) => loadImage(`/models/city/textures/Texture_${n}.png`)))

  const CELL = 32
  const canvas = document.createElement('canvas')
  canvas.width = CELL
  canvas.height = CELL * names.length
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingEnabled = false
  imgs.forEach((im, i) => ctx.drawImage(im, 0, i * CELL, CELL, CELL))

  // Average wall/roof colour of each palette (top row of swatches), for the far-away boxes
  const data = ctx.getImageData(0, 0, CELL, CELL * names.length).data
  const tmp = new THREE.Color()
  const avg = names.map((_, i) => {
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < CELL; x++) {
        const k = ((i * CELL + y) * CELL + x) * 4
        r += data[k]
        g += data[k + 1]
        b += data[k + 2]
        n++
      }
    }
    tmp.setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace)
    return [tmp.r, tmp.g, tmp.b]
  })

  const tex = new THREE.CanvasTexture(canvas)
  tex.flipY = false
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  return { names, tex, avg, index: Object.fromEntries(names.map((n, i) => [n, i])) }
})
atlasPromise.catch(() => {})

// ---------- Materials ----------
// Palette-coloured buildings and signs. Each instance picks its palette (a row of the picture).
// Windows (the glass swatch of every palette) glow on random floors at night.
function makeTexturedMat(atlas, storeyH, kind) {
  const n = atlas.names.length
  const m = new THREE.MeshLambertMaterial({ map: atlas.tex })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLit = litU
    shader.uniforms.uFloorH = { value: storeyH }
    shader.uniforms.uBase = { value: CITY_Y }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float palette;
        varying vec2 vLoc;
        varying float vFloor;
        varying float vSeed;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vLoc = vMapUv;
        vMapUv.y = (vMapUv.y + palette) * ${(1 / n).toFixed(6)};`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 cityWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vFloor = cityWp.y;
        vSeed = instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.291;`
      )
    const glow =
      kind === 'sign'
        ? 'totalEmissiveRadiance += diffuseColor.rgb * uLit * 0.9;'
        : `float winMask = step(0.26, vLoc.x) * step(vLoc.x, 0.49) * step(0.76, vLoc.y) * step(vLoc.y, 0.99);
        float floorId = floor((vFloor - uBase) / uFloorH);
        float rnd = fract(sin(floorId * 12.9898 + vSeed * 78.233) * 43758.5453);
        totalEmissiveRadiance += vec3(1.0, 0.8, 0.45) * winMask * step(0.4, rnd) * uLit * 2.2;`
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLit;
        uniform float uFloorH;
        uniform float uBase;
        varying vec2 vLoc;
        varying float vFloor;
        varying float vSeed;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        ${glow}`
      )
  }
  m.customProgramCacheKey = () => 'city-palette-' + kind
  return m
}

// Skyscrapers: flat colours + glowing windows marked in the "win" attribute
function makeTowerMat(storeyH) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLit = litU
    shader.uniforms.uFloorH = { value: storeyH }
    shader.uniforms.uBase = { value: CITY_Y }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float win;
        varying float vWin;
        varying float vFloor;
        varying float vSeed;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWin = win;
        vec4 cityWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vFloor = cityWp.y;
        vSeed = instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.291;`
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLit;
        uniform float uFloorH;
        uniform float uBase;
        varying float vWin;
        varying float vFloor;
        varying float vSeed;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float floorId = floor((vFloor - uBase) / uFloorH);
        float rnd = fract(sin(floorId * 12.9898 + vSeed * 78.233) * 43758.5453);
        totalEmissiveRadiance += vec3(1.0, 0.8, 0.45) * vWin * step(0.4, rnd) * uLit * 2.2;`
      )
  }
  m.customProgramCacheKey = () => 'city-towers'
  return m
}

function addPalette(geo, cap) {
  geo.setAttribute('palette', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap)), 1))
}

// ---------- Build everything ----------
function build(names, gltfs, lodNames, lodGltfs, atlas) {
  const list = toArray(gltfs)
  const lodMap = new Map(lodNames.map((n, i) => [n, toArray(lodGltfs)[i]]))

  const all = []
  names.forEach((name, i) => {
    const geo = bakeUV(list[i].scene)
    if (!geo) return
    geo.computeBoundingBox()
    const b = geo.boundingBox
    all.push({ name, geo, w: b.max.x - b.min.x, h: b.max.y - b.min.y, d: b.max.z - b.min.z })
  })
  if (!all.length) throw new Error('no building models could be read')
  if (all[0].geo.userData.noUV) {
    throw new Error('the building models have no texture coordinates - run the converter again')
  }

  const isSign = (n) => /^Sign_|^CasinoSign$/.test(n)
  const one = all.find((e) => e.name === '1Story')
  const two = all.find((e) => e.name === '2Story')
  const S = one && one.h > 0 ? (ONE_STORY_H * WORLD_SCALE) / one.h : 3.4 * WORLD_SCALE
  const storeyH = one && two ? Math.max(2.5, (two.h - one.h) * S) : 3.3
  const refH = one ? one.h : 1.7
  const refW = one ? Math.max(one.w, one.d) : 2.2

  const buildingsIn = all.filter(
    (e) => !isSign(e.name) && e.h >= refH * 0.9 && Math.max(e.w, e.d) >= refW * 0.8
  )
  const signsIn = all.filter((e) => isSign(e.name))
  console.info(`[AURELIA] city: scale ${S.toFixed(2)}, storey ${storeyH.toFixed(2)} m`)
  console.info('[AURELIA] buildings:', buildingsIn.map((e) => e.name).join(', '))
  console.info('[AURELIA] shop signs:', signsIn.map((e) => e.name).join(', '))
  console.info('[AURELIA] colour palettes:', atlas.names.join(', '))
  if (!buildingsIn.length) throw new Error('no building models found')

  const doorSwap = Math.abs(Math.sin(DOOR_ANGLE)) > 0.5
  const mods = buildingsIn.map((e, i) => {
    const w = e.w * S
    const d = e.d * S
    const h = e.h * S
    fitGeometry(e.geo, e.h * S)

    let lodGeo = null
    const ls = lodMap.get(e.name)
    if (ls) {
      lodGeo = bakeUV(ls.scene)
      if (lodGeo) fitGeometry(lodGeo, e.h * S)
    }

    const storeys =
      Number((/^(\d)Story/.exec(e.name) || [])[1]) || Math.max(1, Math.round(h / storeyH))
    const shop = SHOPS[e.name]
    return {
      idx: i,
      name: e.name,
      geo: e.geo,
      lodGeo,
      fw: doorSwap ? d : w,
      fd: doorSwap ? w : d,
      h,
      storeys,
      tower: false,
      shop,
      wt: e.name === CASINO_BUILDING ? 2 : shop ? 3 : 1,
    }
  })

  // Shop signs (placed on buildings after the plan)
  const signMods = {}
  signsIn.forEach((e) => {
    fitGeometry(e.geo, e.h * S)
    signMods[e.name] = { geo: e.geo, w: e.w * S, h: e.h * S, d: e.d * S }
  })

  // Skyscrapers
  for (let k = 0; k < TOWER_VARIANTS; k++) {
    const t = makeTower(k + 1, storeyH)
    mods.push({
      idx: mods.length,
      name: 'Tower' + k,
      geo: t.geo,
      lodGeo: null,
      fw: t.w,
      fd: t.d,
      h: t.h,
      storeys: t.floors,
      tower: true,
      avg: t.avg,
    })
  }

  const plan = planCity(mods)
  const B = plan.buildings
  const N = B.length

  const ordinary = atlas.names.map((_, i) => i).filter((i) => !PALETTE_SKIP.has(atlas.names[i]))
  const casinoPal = atlas.index.Casino ?? ordinary[0]
  const signsPal = atlas.index.Signs ?? ordinary[0]

  const X = new Float32Array(N)
  const Z = new Float32Array(N)
  const RAD = new Float32Array(N)
  const HR = new Float32Array(N)
  const MI = new Int16Array(N)
  const LODI = new Int16Array(N)
  const PAL = new Float32Array(N)
  const MAT = new Float32Array(N * 16)
  const BMAT = new Float32Array(N * 16)
  const JIT = new Float32Array(N * 3)
  const BCOL = new Float32Array(N * 3)
  const caps = new Int32Array(mods.length)
  const lodCaps = []
  const lodIndex = mods.map(() => -1)
  mods.forEach((m, i) => {
    if (m.lodGeo) {
      lodIndex[i] = lodCaps.length
      lodCaps.push(0)
    }
  })

  const signNames = Object.keys(signMods)
  const signCaps = signNames.map(() => 0)
  const signInst = []

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const qi = new THREE.Quaternion()
  const e = new THREE.Euler()
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()

  B.forEach((b, i) => {
    const mod = mods[b.mi]
    X[i] = b.x
    Z[i] = b.z
    RAD[i] = Math.hypot(b.ex, b.ez) / 2
    HR[i] = mod.tower ? LOD.tower : LOD.hi
    MI[i] = b.mi
    LODI[i] = lodIndex[b.mi]
    caps[b.mi]++
    if (LODI[i] >= 0) lodCaps[LODI[i]]++

    // Colour palette for this building
    const pal = mod.name === CASINO_BUILDING ? casinoPal : ordinary[Math.floor(Math.random() * ordinary.length)]
    PAL[i] = pal

    // A little variation so repeated buildings don't look identical
    const jr = 0.94 + Math.random() * 0.14
    const jg = 0.94 + Math.random() * 0.14
    const jb = 0.94 + Math.random() * 0.14
    JIT[i * 3] = jr
    JIT[i * 3 + 1] = jg
    JIT[i * 3 + 2] = jb

    const yaw = b.facing - (mod.tower ? 0 : DOOR_ANGLE)
    e.set(0, yaw, 0)
    q.setFromEuler(e)
    p.set(b.x, CITY_Y + 0.02, b.z)
    s.set(1, 1, 1)
    m4.compose(p, q, s)
    m4.toArray(MAT, i * 16)

    s.set(b.ex, b.h, b.ez)
    m4.compose(p, qi, s)
    m4.toArray(BMAT, i * 16)

    const avg = mod.tower ? mod.avg : atlas.avg[pal]
    BCOL[i * 3] = avg[0] * jr * 0.95
    BCOL[i * 3 + 1] = avg[1] * jg * 0.95
    BCOL[i * 3 + 2] = avg[2] * jb * 0.95

    // Shop sign on the front of shop buildings
    const options = mod.shop ? mod.shop.filter((n) => signMods[n]) : []
    if (options.length) {
      const sname = options[Math.floor(Math.random() * options.length)]
      const sm = signMods[sname]
      const front = mod.fd / 2 + sm.d / 2 + SIGN_OUT
      const sc = Math.min(1.4, Math.max(0.6, Math.min(mod.fw * 0.8, 6.5) / Math.max(0.1, sm.w)))
      const y = sname === 'CasinoSign' ? mod.h * 0.72 : SIGN_Y
      const ox = Math.sin(DOOR_ANGLE) * front
      const oz = Math.cos(DOOR_ANGLE) * front
      const c = Math.cos(yaw)
      const sn = Math.sin(yaw)
      p.set(b.x + ox * c + oz * sn, CITY_Y + 0.02 + y, b.z - ox * sn + oz * c)
      s.set(sc, sc, sc)
      m4.compose(p, q, s)
      const arr = new Float32Array(16)
      m4.toArray(arr)
      const si = signNames.indexOf(sname)
      signCaps[si]++
      signInst.push({ si, bi: i, arr, pal: sname === 'CasinoSign' ? casinoPal : signsPal })
    }
  })

  // Pack the sign instances
  const SM = new Float32Array(signInst.length * 16)
  const SMI = new Int16Array(signInst.length)
  const SB = new Int32Array(signInst.length)
  const SPAL = new Float32Array(signInst.length)
  signInst.forEach((it, j) => {
    SM.set(it.arr, j * 16)
    SMI[j] = it.si
    SB[j] = it.bi
    SPAL[j] = it.pal
  })

  // Palette attribute on every palette-coloured mesh
  mods.forEach((m, i) => {
    if (m.tower) return
    addPalette(m.geo, caps[i])
    if (m.lodGeo) addPalette(m.lodGeo, lodCaps[lodIndex[i]])
  })
  signNames.forEach((n, i) => addPalette(signMods[n].geo, signCaps[i]))

  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  boxGeo.translate(0, 0.5, 0)

  return {
    N, X, Z, RAD, HR, MI, LODI, PAL, MAT, BMAT, JIT, BCOL, SM, SMI, SB, SPAL,
    rects: plan.rects,
    mods,
    lodIndex,
    boxGeo,
    signNames,
    signDefs: signNames.map((n, i) => ({ name: n, geo: signMods[n].geo, cap: Math.max(1, signCaps[i]) })),
    nSigns: signInst.length,
    matTex: makeTexturedMat(atlas, storeyH, 'building'),
    matSign: makeTexturedMat(atlas, storeyH, 'sign'),
    matTower: makeTowerMat(storeyH),
    boxMat: new THREE.MeshLambertMaterial({ color: '#ffffff' }),
    caps,
    lodCaps,
    hiCnt: new Int32Array(mods.length),
    lodCnt: new Int32Array(Math.max(1, lodCaps.length)),
    signCnt: new Int32Array(Math.max(1, signNames.length)),
    hiFlag: new Uint8Array(N),
  }
}

function put(mesh, n, matArr, mi, c0, c1, c2, pal) {
  const arr = mesh.instanceMatrix.array
  const o = n * 16
  const s = mi * 16
  for (let t = 0; t < 16; t++) arr[o + t] = matArr[s + t]
  const ca = mesh.instanceColor.array
  ca[n * 3] = c0
  ca[n * 3 + 1] = c1
  ca[n * 3 + 2] = c2
  const pa = mesh.geometry.attributes.palette
  if (pa) pa.array[n] = pal
}

// Copies only the buildings near and in front of the camera into the instance buffers
function rebuild(data, hiRefs, lodRefs, signRefs, boxMesh, px, pz, fx, fz) {
  const { N, X, Z, RAD, HR, MI, LODI, PAL, MAT, BMAT, JIT, BCOL, SM, SMI, SB, SPAL } = data
  const { hiCnt, lodCnt, signCnt, hiFlag, nSigns } = data
  hiCnt.fill(0)
  lodCnt.fill(0)
  signCnt.fill(0)
  hiFlag.fill(0)
  let nb = 0

  for (let i = 0; i < N; i++) {
    const dx = X[i] - px
    const dz = Z[i] - pz
    const d = Math.hypot(dx, dz)
    const dEdge = d - RAD[i]
    if (dEdge > LOD.lo) continue
    if (d > 30 && dx * fx + dz * fz < -0.35 * d - RAD[i]) continue // behind the camera

    if (dEdge <= HR[i]) {
      const mi = MI[i]
      const mesh = hiRefs[mi]
      if (!mesh || !mesh.instanceColor) continue
      put(mesh, hiCnt[mi]++, MAT, i, JIT[i * 3], JIT[i * 3 + 1], JIT[i * 3 + 2], PAL[i])
      hiFlag[i] = 1
    } else if (dEdge <= LOD.mid && LODI[i] >= 0) {
      const li = LODI[i]
      const mesh = lodRefs[li]
      if (!mesh || !mesh.instanceColor) continue
      put(mesh, lodCnt[li]++, MAT, i, JIT[i * 3], JIT[i * 3 + 1], JIT[i * 3 + 2], PAL[i])
    } else if (boxMesh && boxMesh.instanceColor) {
      put(boxMesh, nb++, BMAT, i, BCOL[i * 3], BCOL[i * 3 + 1], BCOL[i * 3 + 2], 0)
    }
  }

  // Shop signs, only where the building is drawn in full detail
  for (let j = 0; j < nSigns; j++) {
    if (!hiFlag[SB[j]]) continue
    const mesh = signRefs[SMI[j]]
    if (!mesh || !mesh.instanceColor) continue
    put(mesh, signCnt[SMI[j]]++, SM, j, 1, 1, 1, SPAL[j])
  }

  // Empty meshes are hidden (no draw call); only the used part of each buffer is uploaded
  const upload = (attr, n) => {
    attr.clearUpdateRanges()
    attr.addUpdateRange(0, n * attr.itemSize)
    attr.needsUpdate = true
  }
  const finish = (m, c) => {
    if (!m) return
    m.count = c
    m.visible = c > 0
    if (!c) return
    upload(m.instanceMatrix, c)
    if (m.instanceColor) upload(m.instanceColor, c)
    const pa = m.geometry.attributes.palette
    if (pa) upload(pa, c)
  }
  for (let j = 0; j < hiRefs.length; j++) finish(hiRefs[j], hiCnt[j])
  for (let j = 0; j < lodRefs.length; j++) finish(lodRefs[j], lodCnt[j])
  for (let j = 0; j < signRefs.length; j++) finish(signRefs[j], signCnt[j])
  finish(boxMesh, nb)
}

export default function CityAssets() {
  const manifest = use(manifestPromise)
  const atlas = use(atlasPromise)

  const names = useMemo(
    () =>
      (manifest.city || [])
        .filter(
          (n) =>
            !/_lod$|_Base$|_Mat$/.test(n) && (/^\dStory/.test(n) || /^Sign_|^CasinoSign$/.test(n))
        )
        .sort(),
    [manifest]
  )
  const lodNames = useMemo(
    () => ((manifest.lod && manifest.lod.city) || []).filter((n) => names.includes(n)),
    [manifest, names]
  )

  const gltfs = useGLTF(names.map((n) => `/models/city/${n}.glb`))
  const lodGltfs = useGLTF(lodNames.map((n) => `/models/city/${n}_lod.glb`))
  const data = useMemo(
    () => build(names, gltfs, lodNames, lodGltfs, atlas),
    [names, gltfs, lodNames, lodGltfs, atlas]
  )

  const hiRefs = useRef([])
  const lodRefs = useRef([])
  const signRefs = useRef([])
  const boxRef = useRef(null)
  const st = useRef({ acc: 0, px: 1e9, pz: 1e9, fx: 0, fz: 0 })
  const dir = useRef(new THREE.Vector3())

  useLayoutEffect(() => {
    const white = new THREE.Color(1, 1, 1)
    for (const m of [...hiRefs.current, ...lodRefs.current, ...signRefs.current, boxRef.current]) {
      if (!m) continue
      m.setColorAt(0, white) // allocates the per-instance colour buffer
      m.count = 0
    }
    // Collisions now use the new buildings
    footprints.length = 0
    footprints.push(...data.rects)
    st.current.px = 1e9 // force a rebuild on the next frame
  }, [data])

  useFrame(({ camera }, delta) => {
    litU.value = lightsOn()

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
    rebuild(data, hiRefs.current, lodRefs.current, signRefs.current, boxRef.current, s.px, s.pz, fx, fz)
  })

  const cast = QUALITY.shadows

  return (
    <>
      {data.mods.map((m, i) => (
        <instancedMesh
          key={'h' + m.name}
          ref={(el) => {
            hiRefs.current[i] = el
          }}
          args={[m.geo, m.tower ? data.matTower : data.matTex, Math.max(1, data.caps[i])]}
          frustumCulled={false}
          castShadow={cast}
          receiveShadow={cast}
        />
      ))}
      {data.mods.map((m, i) =>
        data.lodIndex[i] >= 0 ? (
          <instancedMesh
            key={'l' + m.name}
            ref={(el) => {
              lodRefs.current[data.lodIndex[i]] = el
            }}
            args={[m.lodGeo, data.matTex, Math.max(1, data.lodCaps[data.lodIndex[i]])]}
            frustumCulled={false}
          />
        ) : null
      )}
      {data.signDefs.map((d, i) => (
        <instancedMesh
          key={'s' + d.name}
          ref={(el) => {
            signRefs.current[i] = el
          }}
          args={[d.geo, data.matSign, d.cap]}
          frustumCulled={false}
        />
      ))}
      <instancedMesh ref={boxRef} args={[data.boxGeo, data.boxMat, data.N]} frustumCulled={false} />
    </>
  )
}