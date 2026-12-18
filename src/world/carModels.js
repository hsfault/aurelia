import { use, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { manifestPromise, bakeScene, fitGeometry, alignLongAxisX } from './assets'
import { WORLD_SCALE } from './worldScale'

// ================= Calibration (tune by eye) =================
export const CAR_LENGTH = 4.4 // metres, bumper to bumper (the model size; lamps are placed for this)
// Cars are then drawn this much bigger (and collide at that size). Follows WORLD_SCALE in worldScale.js.
export const CAR_SCALE = WORLD_SCALE
// Set to true if the cars drive backwards (their front faces the wrong way)
export const CAR_FLIP = false
// How common each car is in traffic (missing names = 1)
export const CAR_WEIGHTS = { Cop: 0.4, Taxi: 1.6, SportsCar: 0.6, SportsCar2: 0.6 }
// Which model you drive (falls back to the first car)
export const PLAYER_CAR = 'SportsCar'
// ==============================================================

const baked = new WeakMap()

function bakeCar(scene) {
  if (baked.has(scene)) return baked.get(scene)
  let geo = bakeScene(scene)
  if (geo) {
    alignLongAxisX(geo)
    geo = fitGeometry(geo, CAR_LENGTH, 'w')
    geo.rotateY(-Math.PI / 2 + (CAR_FLIP ? Math.PI : 0)) // long side along z, front = +z
    geo.computeBoundingSphere()
  }
  const out = geo ? { geo, tint: averageColor(geo) } : null
  baked.set(scene, out)
  return out
}

function averageColor(geo) {
  const c = geo.attributes.color
  const t = new THREE.Color(0, 0, 0)
  if (!c) return new THREE.Color(0.6, 0.6, 0.6)
  for (let i = 0; i < c.count; i++) {
    t.r += c.getX(i)
    t.g += c.getY(i)
    t.b += c.getZ(i)
  }
  return t.multiplyScalar(1 / c.count)
}

// [{ name, geo, tint }] for every car model in the manifest
export function useCarModels() {
  const manifest = use(manifestPromise)
  const names = useMemo(() => manifest.cars || [], [manifest])
  const gltfs = useGLTF(names.map((n) => `/models/cars/${n}.glb`))
  return useMemo(() => {
    const list = Array.isArray(gltfs) ? gltfs : [gltfs]
    const out = []
    names.forEach((name, i) => {
      const b = bakeCar(list[i].scene)
      if (b) out.push({ name, geo: b.geo, tint: b.tint })
    })
    if (!out.length) throw new Error('no car models')
    return out
  }, [names, gltfs])
}

// ---------- Procedural shapes (fallbacks, far cars, the bicycle) ----------
export function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo
  const c = new THREE.Color(hex)
  const n = g.attributes.position.count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r
    arr[i * 3 + 1] = c.g
    arr[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k)
  return g
}

// A simple low-poly car (body + cabin + wheels); body colour given
export function makeBoxCar(body = '#c8ccd2') {
  const parts = [
    colored(new THREE.BoxGeometry(1.8, 0.62, CAR_LENGTH).translate(0, 0.62, 0), body),
    colored(new THREE.BoxGeometry(1.6, 0.55, 2.2).translate(0, 1.2, -0.25), '#2b3440'),
  ]
  for (const [x, z] of [[0.82, 1.35], [-0.82, 1.35], [0.82, -1.35], [-0.82, -1.35]]) {
    parts.push(colored(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10).rotateZ(Math.PI / 2).translate(x, 0.34, z), '#1c1c1c'))
  }
  return mergeGeometries(parts)
}

// Very cheap car shape for far away (white, tinted per car)
export function makeFarCar() {
  return mergeGeometries([
    colored(new THREE.BoxGeometry(1.8, 0.8, CAR_LENGTH).translate(0, 0.62, 0), '#ffffff'),
    colored(new THREE.BoxGeometry(1.55, 0.5, 2.1).translate(0, 1.25, -0.25), '#aab4c0'),
  ])
}

export function tube(a, b, r, hex) {
  const va = new THREE.Vector3(...a)
  const vb = new THREE.Vector3(...b)
  const len = va.distanceTo(vb)
  const g = new THREE.CylinderGeometry(r, r, len, 6)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize())
  g.applyQuaternion(q)
  g.translate((va.x + vb.x) / 2, (va.y + vb.y) / 2, (va.z + vb.z) / 2)
  return colored(g, hex)
}

// Soft dark patch under a car (vertex alpha, no texture)
export function makeBlob(w, l) {
  const seg = 16
  const pos = [0, 0, 0]
  const col = [0, 0, 0, 0.45]
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2
    pos.push(Math.cos(a) * w, 0, Math.sin(a) * l)
    col.push(0, 0, 0, 0)
  }
  const idx = []
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
