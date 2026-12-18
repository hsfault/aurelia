import * as THREE from 'three'
import { getHeight } from '../world/heightmap'
import { loadSaved } from './saveState'

const saved = loadSaved()
const sx = Number.isFinite(saved?.x) ? saved.x : 0
const sz = Number.isFinite(saved?.z) ? saved.z : 0

export const player = {
  pos: new THREE.Vector3(sx, getHeight(sx, sz), sz),
  facing: 0, // which way the character is looking (radians)
  speed: 0, // horizontal speed
  grounded: true,
  hidden: false, // true while sitting inside a car
  riding: null, // 'car' | 'bike' | 'moto' while in a vehicle
}