import { use, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { manifestPromise } from '../world/assets'
import { SEAT } from '../world/twoWheelers'
import { people } from './peopleState'
import { player } from '../systems/playerState'
import { drive, vehicles } from '../systems/roadState'
import { QUALITY, TIER } from '../systems/quality'

// ================= Calibration (tune by eye) =================
const CHAR_HEIGHT = 1.78 // metres, feet to top of head
const POOL = { low: 8, medium: 12, high: 16 }[TIER] // animated NPCs at once (the player is extra)
const SKIN_DIST = { low: 40, medium: 55, high: 80 }[TIER] // NPCs nearer than this get an animated model
const WALK_CLIP_SPEED = 1.5 // m/s at which the Walk clip's feet don't slide
const RUN_CLIP_SPEED = 4.6 // same for Run
const PLAYER_RUN_ABOVE = 3.5 // the player switches from Walk to Run above this speed
const MAX_TIME_SCALE = 2.4
const FADE = 0.22 // seconds to blend between animations
const PLAYER_MODEL = 'Casual_Male'
// Riding: legs bend forward from standing by these angles (radians). Flip LEG_SIGN if they bend backwards.
const RIDE_LEGS = { bike: { thigh: 0.35, knee: 0.2 }, moto: { thigh: 0.55, knee: 0.45 } }
const LEG_SIGN = 1
// Bicycle pedalling on top of that (radians)
const PEDAL_THIGH = 0.4
const PEDAL_KNEE = 0.5
// Seated NPCs (fisherman on the dock): hip height above their ground point
const SIT_HIP_ABOVE = 0.12
// Which models each job may use (only names that exist in the manifest are used)
const ROLE_MODELS = {
  cop: ['BlueSoldier_Male'],
  shopkeeper: ['Chef_Male', 'OldClassy_Male', 'Casual2_Female', 'Casual3_Male'],
  roadcrew: ['Worker_Male'],
  sweeper: ['Worker_Male'],
  jogger: ['Casual2_Male', 'Casual2_Female', 'Casual3_Female'],
  tourist: ['Casual_Male', 'Casual_Female', 'Casual3_Male', 'Casual3_Female'],
  commuter: ['Suit_Male', 'Suit_Female'],
  citizen: ['Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female', 'Casual3_Male', 'Casual3_Female', 'OldClassy_Male'],
  hiker: ['Casual3_Male', 'Casual2_Female', 'Cowboy_Male'],
  ranger: ['Cowboy_Male'],
  farmer: ['Cowboy_Male', 'Worker_Male'],
  fisherman: ['OldClassy_Male', 'Cowboy_Male'],
  lifeguard: ['Casual2_Male', 'Casual2_Female'],
  keeper: ['OldClassy_Male'],
  beachgoer: ['Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female'],
}
// These keep their uniform colours (only skin and hair change)
const KEEP_CLOTHES = new Set(['BlueSoldier_Male', 'Worker_Male', 'Chef_Male', 'Suit_Male', 'Suit_Female'])
// Material names → which colour of the NPC's look they get
const MAT_SKIN = /^Skin$/i
const MAT_HAIR = /^Hair$/i
const MAT_SHIRT = /^(Shirt|Clothes|Top|Jacket|Main|Vest)$/i
const MAT_PANTS = /^(Pants|DarkClothes|Trousers)$/i
// ==============================================================

const ARM_TRACK = /^(Shoulder|UpperArm|LowerArm|Fist)[LR]?\./
const X_AXIS = new THREE.Vector3(1, 0, 0)

// A one-frame pose: a frame of `base` (first or last), optionally with the arms from Walk_Carry
// (reaching forward, as if holding handlebars)
function poseClip(name, base, arms, lastFrame) {
  const tracks = base.tracks.map((t) => {
    const src = arms && ARM_TRACK.test(t.name) ? arms.tracks.find((a) => a.name === t.name) || t : t
    const size = src.getValueSize()
    const k = src === t && lastFrame ? src.times.length - 1 : 0
    return new src.constructor(t.name, [0], Array.from(src.values.slice(k * size, k * size + size)))
  })
  return new THREE.AnimationClip(name, 1, tracks)
}

function prepare(gltf) {
  const scene = gltf.scene
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(scene, true)
  const h = box.max.y - box.min.y || 1
  const clips = {}
  for (const a of gltf.animations) clips[a.name] = a
  // Riding: standing legs (bent in code) + arms forward. Sitting: the end of SitDown.
  if (clips.Idle) clips.Ride = poseClip('Ride', clips.Idle, clips.Walk_Carry, false)
  if (clips.SitDown) clips.Sit = poseClip('Sit', clips.SitDown, null, true)
  return { scene, clips, scale: CHAR_HEIGHT / h, minY: box.min.y }
}

function makeInstance(name, prep) {
  const holder = new THREE.Group()
  const model = cloneSkinned(prep.scene)
  model.scale.setScalar(prep.scale)
  model.position.y = -prep.minY * prep.scale
  holder.add(model)
  const mats = []
  model.traverse((o) => {
    if (!o.isMesh) return
    o.material = o.material.clone()
    mats.push({ mat: o.material, orig: o.material.color.clone(), name: o.material.name || '' })
    o.castShadow = QUALITY.shadows
    o.frustumCulled = false // culled per character instead (cheaper, no stale skinned bounds)
  })
  const mixer = new THREE.AnimationMixer(model)
  const bone = (n) => model.getObjectByName(n)
  const inst = {
    name,
    holder,
    mixer,
    clips: prep.clips,
    actions: {},
    cur: null,
    mats,
    legs: { thighL: bone('UpperLegL'), shinL: bone('LowerLegL'), thighR: bone('UpperLegR'), shinR: bone('LowerLegR') },
    // leg rotations before the riding bend (the mixer does not rewrite a pose that holds still,
    // so the bend must be taken off again each frame or it keeps adding up and the legs spin)
    legBase: {},
    bent: false,
    hip: {},
  }
  for (const k in inst.legs) inst.legBase[k] = new THREE.Quaternion()
  // Where the hips are in the riding and sitting poses (to put them on the seat)
  const hips = bone('Hips')
  for (const pose of ['Ride', 'Sit']) {
    const clip = prep.clips[pose]
    if (!clip || !hips) {
      inst.hip[pose] = new THREE.Vector3(0, 0.9, 0)
      continue
    }
    const a = mixer.clipAction(clip)
    a.play()
    mixer.update(0)
    holder.updateMatrixWorld(true)
    const v = new THREE.Vector3()
    hips.getWorldPosition(v)
    inst.hip[pose] = holder.worldToLocal(v)
    a.stop()
  }
  holder.visible = false
  return inst
}

// Takes the riding bend off the legs again
function unbend(inst) {
  if (!inst.bent) return
  for (const k in inst.legs) if (inst.legs[k]) inst.legs[k].quaternion.copy(inst.legBase[k])
  inst.bent = false
}

function play(inst, name, timeScale = 1) {
  if (!inst.clips[name]) name = 'Idle'
  let a = inst.actions[name]
  if (!a) {
    a = inst.mixer.clipAction(inst.clips[name])
    if (name === 'Jump') {
      a.setLoop(THREE.LoopOnce, 1)
      a.clampWhenFinished = true
    }
    inst.actions[name] = a
  }
  a.setEffectiveTimeScale(Math.min(MAX_TIME_SCALE, timeScale))
  if (inst.cur === name) return
  const prev = inst.cur ? inst.actions[inst.cur] : null
  a.reset().setEffectiveWeight(1).fadeIn(prev ? FADE : 0).play()
  if (prev) prev.fadeOut(FADE)
  inst.cur = name
}

function recolor(inst, look) {
  const keep = KEEP_CLOTHES.has(inst.name)
  for (const m of inst.mats) {
    let c = null
    if (MAT_SKIN.test(m.name)) c = look.skin
    else if (MAT_HAIR.test(m.name)) c = look.hair
    else if (!keep && MAT_SHIRT.test(m.name)) c = look.shirt
    else if (!keep && MAT_PANTS.test(m.name)) c = look.pants
    if (c) m.mat.color.set(c)
    else m.mat.color.copy(m.orig)
  }
}

function hashId(id) {
  let h = (id + 1) * 2654435761
  h ^= h >>> 15
  return Math.abs(h)
}

export default function SkinnedPeople() {
  const manifest = use(manifestPromise)
  const names = useMemo(() => manifest.characters || [], [manifest])
  const gltfs = useGLTF(names.map((n) => `/models/characters/${n}.glb`))
  const preps = useMemo(() => {
    const list = Array.isArray(gltfs) ? gltfs : [gltfs]
    const out = {}
    names.forEach((n, i) => {
      out[n] = prepare(list[i])
    })
    return out
  }, [names, gltfs])

  const root = useRef()
  const free = useRef({}) // model name -> unused instances
  const active = useRef(new Map()) // npc index -> instance
  const me = useRef(null)
  const st = useRef({ acc: 1 })
  const tmp = useMemo(
    () => ({
      frustum: new THREE.Frustum(),
      pm: new THREE.Matrix4(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 1.3),
      e: new THREE.Euler(0, 0, 0, 'YXZ'),
      v: new THREE.Vector3(),
      hip: new THREE.Vector3(),
      q: new THREE.Quaternion(),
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
  const modelFor = (n) => {
    if (n.skinModel !== undefined) return n.skinModel
    const opts = (ROLE_MODELS[n.def.role] || ROLE_MODELS.citizen).filter((m) => preps[m])
    const all = opts.length ? opts : names
    n.skinModel = all[hashId(n.id) % all.length]
    return n.skinModel
  }

  // The player's own model
  useEffect(() => {
    const name = preps[PLAYER_MODEL] ? PLAYER_MODEL : names[0]
    me.current = acquire(name)
    people.playerSkinned = true
    const act = active.current
    return () => {
      people.playerSkinned = false
      for (const i of act.keys()) people.skinned[i] = 0
      act.clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preps])

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1)
    const all = people.all
    const t = tmp
    t.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    t.frustum.setFromProjectionMatrix(t.pm)
    const pl = player.pos

    // ---- Every 0.3 s: decide which NPCs get an animated model
    const s = st.current
    s.acc += dt
    if (all && s.acc > 0.3) {
      s.acc = 0
      const act = active.current
      const cand = t.cand
      cand.length = 0
      for (let i = 0; i < all.length - 1; i++) {
        const n = all[i]
        if (n.state === 'hidden') continue
        const d = Math.hypot(n.x - pl.x, n.z - pl.z)
        const keep = act.has(i)
        if (d < SKIN_DIST || (keep && d < SKIN_DIST + 8)) cand.push({ i, d: keep ? d - 8 : d })
      }
      cand.sort((a, b) => a.d - b.d)
      const want = new Set()
      for (let k = 0; k < cand.length && k < POOL; k++) want.add(cand[k].i)
      for (const [i, inst] of act) {
        if (!want.has(i)) {
          release(inst)
          act.delete(i)
          people.skinned[i] = 0
        }
      }
      for (const i of want) {
        if (act.has(i)) continue
        const n = all[i]
        const inst = acquire(modelFor(n))
        recolor(inst, n.def.look)
        inst.cur = null
        for (const a of Object.values(inst.actions)) a.stop()
        act.set(i, inst)
        people.skinned[i] = 1
      }
    }

    // ---- Animate NPCs
    if (all) {
      for (const [i, inst] of active.current) {
        const n = all[i]
        const h = inst.holder
        const sc = n.def.look.scale || 1
        h.position.set(n.x, n.y, n.z)
        h.rotation.set(0, n.yaw, 0)
        h.scale.setScalar(sc)
        t.sphere.center.set(n.x, n.y + 0.9, n.z)
        h.visible = t.frustum.intersectsSphere(t.sphere)
        if (!h.visible) continue
        const sp = n.def.speed || 1.2
        switch (n.pose) {
          case 'walk':
            if (sp > 3) play(inst, 'Run', sp / RUN_CLIP_SPEED)
            else play(inst, 'Walk', sp / WALK_CLIP_SPEED)
            break
          case 'sweep':
            play(inst, 'Walk_Carry', 0.7)
            break
          case 'hammer':
          case 'dig':
            play(inst, 'PickUp', 0.8)
            break
          case 'sit':
            play(inst, 'Sit')
            h.position.y = n.y + SIT_HIP_ABOVE - inst.hip.Sit.y * sc
            break
          case 'jump':
            play(inst, 'Jump')
            break
          default:
            play(inst, 'Idle')
        }
        inst.mixer.update(dt)
      }
    }

    // ---- The player
    const P = me.current
    if (!P) return
    const h = P.holder
    const V = drive.index >= 0 ? vehicles[drive.index] : null
    if (V && V.kind === 'car') {
      h.visible = false // inside the car
      return
    }
    h.visible = true
    if (V) {
      // Riding: hips on the seat, leaning with the bike
      play(P, 'Ride')
      t.e.set(V.pitch, V.h, V.roll)
      h.rotation.copy(t.e)
      h.scale.setScalar(1)
      const seat = SEAT[V.kind] || SEAT.bike
      t.v.set(seat[0], seat[1], seat[2]).applyEuler(t.e)
      t.hip.copy(P.hip.Ride).applyEuler(t.e)
      h.position.set(V.x + t.v.x - t.hip.x, V.y + 0.02 + t.v.y - t.hip.y, V.z + t.v.z - t.hip.z)
      unbend(P)
      P.mixer.update(dt)
      // legs: a riding bend, and on the bicycle thighs and shins pedal in opposite phase
      const L = P.legs
      for (const k in L) if (L[k]) P.legBase[k].copy(L[k].quaternion)
      P.bent = true
      const base = RIDE_LEGS[V.kind] || RIDE_LEGS.bike
      const pedal = V.kind === 'bike' ? 1 : 0
      const a = V.crank
      const bend = (bone, ang) => {
        if (!bone) return
        t.q.setFromAxisAngle(X_AXIS, ang * LEG_SIGN)
        bone.quaternion.multiply(t.q)
      }
      bend(L.thighL, base.thigh + pedal * Math.sin(a) * PEDAL_THIGH)
      bend(L.shinL, base.knee + pedal * (0.5 + 0.5 * Math.cos(a)) * PEDAL_KNEE)
      bend(L.thighR, base.thigh + pedal * Math.sin(a + Math.PI) * PEDAL_THIGH)
      bend(L.shinR, base.knee + pedal * (0.5 + 0.5 * Math.cos(a + Math.PI)) * PEDAL_KNEE)
      return
    }
    h.position.copy(pl)
    h.rotation.set(0, player.facing, 0)
    h.scale.setScalar(1)
    const sp = player.speed
    if (!player.grounded) play(P, 'Jump')
    else if (sp > PLAYER_RUN_ABOVE) play(P, 'Run', sp / RUN_CLIP_SPEED)
    else if (sp > 0.4) play(P, 'Walk', Math.max(0.6, sp / WALK_CLIP_SPEED))
    else play(P, 'Idle')
    unbend(P)
    P.mixer.update(dt)
  })

  return <group ref={root} />
}
