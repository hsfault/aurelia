import { use, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { manifestPromise } from './assets'
import { animalState } from './animalState'
import { player } from '../systems/playerState'
import { QUALITY, TIER } from '../systems/quality'

// Animated Quaternius animals for the ones near you. Farther away (or if the models fail to
// load) the simple shapes from Animals.jsx are drawn instead.

// ================= Calibration (tune by eye) =================
// Size of each model: nose to tail, metres
const ANIMAL_LENGTH = {
  Cow: 2.5,
  Horse: 2.4,
  Donkey: 2.0,
  Deer: 1.8,
  Stag: 2.0,
  Fox: 1.1,
  Husky: 1.15,
  ShibaInu: 0.9,
}
// Extra turn if the animals walk sideways or backwards (Math.PI = turn them around)
const ANIMAL_TURN = 0
const POOL = { low: 4, medium: 7, high: 12 }[TIER] // animated animals at once
const SKIN_DIST = { low: 35, medium: 50, high: 80 }[TIER] // nearer than this get an animated model
// Clip speeds, in body lengths per second at normal playback (raise if the feet slide forward)
const WALK_LENGTHS = 0.55
const GALLOP_LENGTHS = 2.6
const GALLOP_ABOVE = 2.2 // m/s: faster than this, the animal gallops
const MAX_TIME_SCALE = 2.5
const FADE = 0.3 // seconds to blend between animations
const IDLE_SWAP = [4, 10] // seconds before a standing animal changes its idle (looks around, grazes)
// Which models each kind of animal may use (only names in the manifest are used)
const SPECIES_MODELS = {
  cow: ['Cow'],
  horse: ['Horse'],
  donkey: ['Donkey'],
  deer: ['Deer', 'Stag'],
  fox: ['Fox'],
  dog: ['Husky', 'ShibaInu'],
}
// Idles to pick from while standing still (a model without one falls back to Idle)
const IDLES = ['Idle', 'Idle_2', 'Idle_Headlow', 'Eating']
// ==============================================================

function prepare(name, gltf) {
  const scene = gltf.scene
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(scene, true)
  const len = box.max.z - box.min.z || 1
  const clips = {}
  for (const a of gltf.animations) clips[a.name] = a
  const length = ANIMAL_LENGTH[name] || 1.5
  return { scene, clips, length, scale: length / len, minY: box.min.y, midZ: (box.min.z + box.max.z) / 2 }
}

function makeInstance(name, prep) {
  const holder = new THREE.Group()
  const model = cloneSkinned(prep.scene)
  model.scale.setScalar(prep.scale)
  model.position.y = -prep.minY * prep.scale
  model.position.z = -prep.midZ * prep.scale // centred on the animal's spot
  const turn = new THREE.Group()
  turn.rotation.y = ANIMAL_TURN
  turn.add(model)
  holder.add(turn)
  model.traverse((o) => {
    if (!o.isMesh) return
    o.castShadow = QUALITY.shadows
    o.frustumCulled = false // culled per animal instead
  })
  holder.visible = false
  return {
    name,
    holder,
    mixer: new THREE.AnimationMixer(model),
    clips: prep.clips,
    length: prep.length,
    actions: {},
    cur: null,
    idleT: 0,
    stillT: 0,
  }
}

function play(inst, name, timeScale = 1) {
  if (!inst.clips[name]) name = 'Idle'
  if (!inst.clips[name]) return
  let a = inst.actions[name]
  if (!a) {
    a = inst.mixer.clipAction(inst.clips[name])
    inst.actions[name] = a
  }
  a.setEffectiveTimeScale(Math.min(MAX_TIME_SCALE, timeScale))
  if (inst.cur === name) return
  const prev = inst.cur ? inst.actions[inst.cur] : null
  a.reset().setEffectiveWeight(1).fadeIn(prev ? FADE : 0).play()
  // start at a random point so a herd doesn't move in step
  a.time = Math.random() * inst.clips[name].duration
  if (prev) prev.fadeOut(FADE)
  inst.cur = name
}

const rnd = (a, b) => a + Math.random() * (b - a)

export default function SkinnedAnimals() {
  const manifest = use(manifestPromise)
  const names = useMemo(() => manifest.animals || [], [manifest])
  const gltfs = useGLTF(names.map((n) => `/models/animals/${n}.glb`))
  const preps = useMemo(() => {
    const list = Array.isArray(gltfs) ? gltfs : [gltfs]
    const out = {}
    names.forEach((n, i) => {
      out[n] = prepare(n, list[i])
    })
    return out
  }, [names, gltfs])
  // species -> loaded model names
  const models = useMemo(() => {
    const out = {}
    for (const k in SPECIES_MODELS) {
      const ok = SPECIES_MODELS[k].filter((m) => preps[m])
      if (ok.length) out[k] = ok
    }
    return out
  }, [preps])

  const root = useRef()
  const free = useRef({}) // model name -> unused instances
  const active = useRef(new Map()) // animal object -> instance
  const st = useRef({ acc: 1 })
  const tmp = useMemo(
    () => ({
      frustum: new THREE.Frustum(),
      pm: new THREE.Matrix4(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 2),
      cand: [],
    }),
    []
  )

  const acquire = (name) => {
    const list = free.current[name] || (free.current[name] = [])
    let inst = list.pop()
    if (!inst) {
      inst = makeInstance(name, preps[name])
      root.current.add(inst.holder)
    }
    return inst
  }
  const release = (inst) => {
    inst.holder.visible = false
    free.current[inst.name].push(inst)
  }

  useEffect(() => {
    const act = active.current
    return () => {
      for (const a of act.keys()) a.skinned = false
      act.clear()
    }
  }, [preps])

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1)
    const t = tmp
    const pl = player.pos
    const groups = animalState.groups

    // ---- Every 0.3 s: decide which animals get an animated model
    const s = st.current
    s.acc += dt
    if (s.acc > 0.3) {
      s.acc = 0
      const act = active.current
      const cand = t.cand
      cand.length = 0
      for (const g of groups) {
        const opts = models[g.key]
        if (!opts) continue
        for (const a of g.items) {
          const d = Math.hypot(a.x - pl.x, a.z - pl.z)
          const keep = act.has(a)
          if (d < SKIN_DIST || (keep && d < SKIN_DIST + 8)) cand.push({ a, opts, d: keep ? d - 8 : d })
        }
      }
      cand.sort((x, y) => x.d - y.d)
      const want = new Map()
      for (let k = 0; k < cand.length && k < POOL; k++) want.set(cand[k].a, cand[k].opts)
      for (const [a, inst] of act) {
        if (!want.has(a)) {
          release(inst)
          act.delete(a)
          a.skinned = false
        }
      }
      for (const [a, opts] of want) {
        if (act.has(a)) continue
        const inst = acquire(opts[a.mi % opts.length])
        inst.cur = null
        inst.idleT = 0
        for (const x of Object.values(inst.actions)) x.stop()
        act.set(a, inst)
        a.skinned = true
      }
    }

    // ---- Animate
    t.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    t.frustum.setFromProjectionMatrix(t.pm)
    for (const [a, inst] of active.current) {
      const h = inst.holder
      h.position.set(a.x, a.y, a.z)
      h.rotation.set(0, a.yaw, 0)
      h.scale.setScalar(a.var || 1)
      t.sphere.center.set(a.x, a.y + 0.6, a.z)
      t.sphere.radius = inst.length
      const seen = t.frustum.intersectsSphere(t.sphere)
      h.visible = seen
      // pick the animation (also while unseen, so it is right when it comes into view)
      const len = inst.length * (a.var || 1)
      // (a short stop at a path corner keeps the walk going)
      inst.stillT = a.moved ? 0 : inst.stillT + dt
      if (a.moved && a.spd > GALLOP_ABOVE) {
        play(inst, 'Gallop', a.spd / (GALLOP_LENGTHS * len))
      } else if (a.moved && a.spd > 0) {
        play(inst, 'Walk', a.spd / (WALK_LENGTHS * len))
      } else if (inst.stillT > 0.3 || !inst.cur) {
        inst.idleT -= dt
        if (inst.idleT <= 0 || inst.cur === 'Walk' || inst.cur === 'Gallop') {
          inst.idleT = rnd(IDLE_SWAP[0], IDLE_SWAP[1])
          play(inst, IDLES[Math.floor(Math.random() * IDLES.length)])
        }
      }
      if (seen) inst.mixer.update(dt)
    }
  })

  return <group ref={root} />
}
