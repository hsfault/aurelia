import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { heads, signal, POLE_SIDE, LANE_OFF } from './trafficNet'
import { sim, createTraffic, stepTraffic } from './trafficSim'
import { useCarModels, makeBoxCar, makeFarCar, makeBlob, CAR_WEIGHTS, CAR_SCALE } from './carModels'
import { WORLD_SCALE } from './worldScale'
import {
  makeHeadLamps,
  makeTailLamps,
  makeBeams,
  makeLampMaterial,
  makeBeamMaterial,
  nightAmount,
  LAMP_DAY,
  TAIL_DAY,
  TAIL_NIGHT,
  TAIL_BRAKE,
} from './vehicleLights'
import { getHeight } from './heightmap'
import { QUALITY, TIER } from '../systems/quality'

// ================= Calibration (tune by eye) =================
// Cars are drawn as full models up to CAR_HI metres, as simple shapes up to CAR_DRAW
const CAR_HI = { low: 80, medium: 120, high: 200 }[TIER]
const CAR_DRAW = { low: 230, medium: 320, high: 460 }[TIER]
const ROAD_LIFT = 0.05 // cars sit this far above the ground
// Headlight beams are drawn for cars up to this distance (at night)
const BEAM_DRAW = { low: 70, medium: 110, high: 180 }[TIER]
// Traffic lights: a pole on the kerb with an arm over the lane; the signal hangs above the cars
const MAST_H = 5.6 * WORLD_SCALE // pole height
const HEAD_W = 0.56 // signal box width / height / depth
const HEAD_H = 1.5
const HEAD_D = 0.36
const BULB_R = 0.19
const BULB_GAP = 0.45 // between bulb centres
// Traffic-light colours are only updated up to this distance (far ones keep their last colour)
const LIGHT_UPDATE = { low: 180, medium: 260, high: 400 }[TIER]
// Bulb colours (on / off)
const BULB_ON = [new THREE.Color('#ff2a1a'), new THREE.Color('#ffb21a'), new THREE.Color('#2bff6a')]
const BULB_OFF = [new THREE.Color('#3a0c08'), new THREE.Color('#3a2a08'), new THREE.Color('#0a3216')]
// ==============================================================

// Only these model names are known to the simulation (index = model id); filled once
let modelNames = null

// ---------- Simulation + traffic lights (no model files needed) ----------
export function TrafficSim() {
  useFrame((_, delta) => {
    if (!sim.cars.length) return
    stepTraffic(Math.min(delta, 0.1))
  })
  return <TrafficLights />
}

// The signal box hangs at the end of the arm, right above the lane
const ARM_LEN = POLE_SIDE - LANE_OFF
const HEAD_Y = MAST_H - 0.2 - HEAD_H / 2 // centre height of the signal box

function TrafficLights() {
  const poleGeo = useMemo(() => {
    const parts = []
    const col = (g, hex) => {
      g = g.toNonIndexed()
      const n = g.attributes.position.count
      const c = new THREE.Color(hex)
      const a = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
      g.setAttribute('color', new THREE.BufferAttribute(a, 3))
      g.deleteAttribute('uv')
      return g
    }
    // One light in local space: pole at the origin, arm along +x (towards the lane), front = +z
    const one = [
      col(new THREE.CylinderGeometry(0.11, 0.15, MAST_H, 8).translate(0, MAST_H / 2, 0), '#2f3338'),
      col(new THREE.BoxGeometry(ARM_LEN + 0.1, 0.14, 0.14).translate(ARM_LEN / 2, MAST_H - 0.12, 0), '#2f3338'),
      col(new THREE.BoxGeometry(0.05, 0.25, 0.05).translate(ARM_LEN, MAST_H - 0.2, 0), '#2f3338'),
      col(new THREE.BoxGeometry(HEAD_W, HEAD_H, HEAD_D).translate(ARM_LEN, HEAD_Y, 0), '#1b1e22'),
      // back plate with a light rim so it reads against the sky
      col(new THREE.BoxGeometry(HEAD_W + 0.34, HEAD_H + 0.3, 0.04).translate(ARM_LEN, HEAD_Y, -HEAD_D / 2 - 0.02), '#d9d4c6'),
      col(new THREE.BoxGeometry(HEAD_W + 0.24, HEAD_H + 0.2, 0.05).translate(ARM_LEN, HEAD_Y, -HEAD_D / 2 + 0.01), '#15171a'),
    ]
    // visors over the bulbs
    for (let k = 0; k < 3; k++) {
      const y = HEAD_Y + BULB_GAP - k * BULB_GAP + BULB_R + 0.03
      one.push(col(new THREE.BoxGeometry(BULB_R * 2.3, 0.04, 0.26).translate(ARM_LEN, y, HEAD_D / 2 + 0.12), '#15171a'))
    }
    const unit = mergeGeometries(one)
    const m = new THREE.Matrix4()
    for (const hd of heads) {
      m.makeRotationY(hd.ry).setPosition(hd.x, getHeight(hd.x, hd.z), hd.z)
      parts.push(unit.clone().applyMatrix4(m))
    }
    return mergeGeometries(parts)
  }, [])
  const poleMat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true }), [])

  const bulbGeo = useMemo(() => new THREE.CircleGeometry(BULB_R, 14), [])
  const bulbMat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  const bulbs = useRef()
  const state = useRef(new Int8Array(heads.length).fill(-1))

  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    const r = new THREE.Matrix4()
    const p = new THREE.Vector3()
    heads.forEach((hd, i) => {
      r.makeRotationY(hd.ry).setPosition(hd.x, getHeight(hd.x, hd.z), hd.z)
      for (let k = 0; k < 3; k++) {
        p.set(ARM_LEN, HEAD_Y + BULB_GAP - k * BULB_GAP, HEAD_D / 2 + 0.01).applyMatrix4(r)
        m.makeRotationY(hd.ry).setPosition(p)
        bulbs.current.setMatrixAt(i * 3 + k, m)
        bulbs.current.setColorAt(i * 3 + k, BULB_OFF[k])
      }
    })
    bulbs.current.instanceMatrix.needsUpdate = true
  }, [])

  const camPos = useRef(new THREE.Vector3())
  useFrame(({ camera }) => {
    const b = bulbs.current
    if (!b || !b.instanceColor) return
    camPos.current.copy(camera.position)
    let dirty = false
    for (let i = 0; i < heads.length; i++) {
      const hd = heads[i]
      const dx = hd.x - camPos.current.x
      const dz = hd.z - camPos.current.z
      if (dx * dx + dz * dz > LIGHT_UPDATE * LIGHT_UPDATE && state.current[i] >= 0) continue
      const sg = signal(hd.node, hd.axis, sim.time) // 0 green, 1 yellow, 2 red
      const lit = 2 - sg // bulb index: 0 red (top), 1 yellow, 2 green
      if (state.current[i] === lit) continue
      state.current[i] = lit
      for (let k = 0; k < 3; k++) b.setColorAt(i * 3 + k, k === lit ? BULB_ON[k] : BULB_OFF[k])
      dirty = true
    }
    if (dirty) b.instanceColor.needsUpdate = true
  })

  return (
    <>
      <mesh geometry={poleGeo} material={poleMat} />
      <instancedMesh ref={bulbs} args={[bulbGeo, bulbMat, heads.length * 3]} frustumCulled={false} />
    </>
  )
}

// ---------- Car rendering ----------
function CarRenderer({ models }) {
  const farGeo = useMemo(() => makeFarCar(), [])
  const blobGeo = useMemo(() => makeBlob(1.25, 2.6), [])
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true }), [])
  const blobMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    []
  )

  // Start the traffic once, with the models we have
  useMemo(() => {
    const names = models.map((m) => m.name)
    if (!modelNames || modelNames.join() !== names.join()) {
      modelNames = names
      createTraffic(QUALITY.cars, names.map((n) => CAR_WEIGHTS[n] ?? 1))
    }
  }, [models])

  const headGeo = useMemo(() => makeHeadLamps(), [])
  const tailGeo = useMemo(() => makeTailLamps(), [])
  const beamGeo = useMemo(() => makeBeams(), [])
  const lampMat = useMemo(() => makeLampMaterial(), [])
  const beamMat = useMemo(() => makeBeamMaterial(), [])

  const hiRefs = useRef([])
  const far = useRef()
  const blobs = useRef()
  const headsRef = useRef()
  const tailsRef = useRef()
  const beamsRef = useRef()
  const cnt = useMemo(() => new Int32Array(models.length), [models])
  const lampCol = useMemo(() => new THREE.Color(), [])
  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      s: new THREE.Vector3(CAR_SCALE, CAR_SCALE, CAR_SCALE),
      up: new THREE.Vector3(0, 1, 0),
      dir: new THREE.Vector3(),
    }),
    []
  )

  useLayoutEffect(() => {
    const white = new THREE.Color(1, 1, 1)
    for (const r of [far, headsRef, tailsRef]) if (r.current) r.current.setColorAt(0, white)
  }, [])

  useFrame(({ camera }) => {
    const cars = sim.cars
    const { m, q, p, s, up, dir } = tmp
    camera.getWorldDirection(dir)
    const fl = Math.hypot(dir.x, dir.z) || 1
    const fx = dir.x / fl
    const fz = dir.z / fl
    const cx = camera.position.x
    const cz = camera.position.z
    cnt.fill(0)
    let nf = 0
    let nb = 0
    let nl = 0
    let nbeam = 0
    const fm = far.current
    const bm = blobs.current
    const hm = headsRef.current
    const tm = tailsRef.current
    const beam = beamsRef.current
    const night = nightAmount()
    const headK = LAMP_DAY + (1 - LAMP_DAY) * night
    const tailK = TAIL_DAY + (TAIL_NIGHT - TAIL_DAY) * night
    beamMat.opacity = night

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      const dx = c.x - cx
      const dz = c.z - cz
      const d = Math.hypot(dx, dz)
      if (d > CAR_DRAW) continue
      if (d > 20 && dx * fx + dz * fz < -0.3 * d) continue // behind the camera
      q.setFromAxisAngle(up, c.h)
      p.set(c.x, getHeight(c.x, c.z) + ROAD_LIFT, c.z)
      m.compose(p, q, s)
      if (d <= CAR_HI) {
        const mesh = hiRefs.current[c.model]
        if (mesh) mesh.setMatrixAt(cnt[c.model]++, m)
        if (bm) bm.setMatrixAt(nb++, m)
      } else if (fm) {
        fm.setMatrixAt(nf, m)
        fm.setColorAt(nf, models[c.model].tint)
        nf++
      }
      // Lamps on every drawn car; light beams only on nearer cars at night
      if (hm && tm && hm.instanceColor && tm.instanceColor) {
        hm.setMatrixAt(nl, m)
        tm.setMatrixAt(nl, m)
        hm.setColorAt(nl, lampCol.setScalar(headK))
        tm.setColorAt(nl, lampCol.setScalar(c.braking ? TAIL_BRAKE : tailK))
        nl++
      }
      if (beam && night > 0.03 && d < BEAM_DRAW) beam.setMatrixAt(nbeam++, m)
    }

    const done = (mesh, n, color) => {
      if (!mesh) return
      mesh.count = n
      mesh.visible = n > 0
      if (!n) return
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, n * 16)
      mesh.instanceMatrix.needsUpdate = true
      if (color && mesh.instanceColor) {
        mesh.instanceColor.clearUpdateRanges()
        mesh.instanceColor.addUpdateRange(0, n * 3)
        mesh.instanceColor.needsUpdate = true
      }
    }
    models.forEach((_, k) => done(hiRefs.current[k], cnt[k]))
    done(fm, nf, true)
    done(bm, nb)
    done(hm, nl, true)
    done(tm, nl, true)
    done(beam, nbeam)
  })

  const cap = Math.max(1, QUALITY.cars)
  const castHi = QUALITY.shadows && TIER === 'high'
  return (
    <>
      {models.map((md, k) => (
        <instancedMesh
          key={md.name}
          ref={(el) => {
            hiRefs.current[k] = el
          }}
          args={[md.geo, mat, cap]}
          frustumCulled={false}
          castShadow={castHi}
        />
      ))}
      <instancedMesh ref={far} args={[farGeo, mat, cap]} frustumCulled={false} />
      <instancedMesh ref={blobs} args={[blobGeo, blobMat, cap]} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={headsRef} args={[headGeo, lampMat, cap]} frustumCulled={false} />
      <instancedMesh ref={tailsRef} args={[tailGeo, lampMat, cap]} frustumCulled={false} />
      <instancedMesh ref={beamsRef} args={[beamGeo, beamMat, cap]} frustumCulled={false} renderOrder={2} />
    </>
  )
}

export function TrafficCars() {
  const models = useCarModels()
  return <CarRenderer models={models} />
}

// If the car models can't load: simple box cars in a few colours
const FALLBACK_COLORS = ['#c8ccd2', '#a83232', '#2f5f9e', '#e3c13b', '#3c3c3c', '#f2f2f2']
export function TrafficCarsFallback() {
  const models = useMemo(
    () => FALLBACK_COLORS.map((c, i) => ({ name: 'Box' + i, geo: makeBoxCar(c), tint: new THREE.Color(c) })),
    []
  )
  return <CarRenderer models={models} />
}
