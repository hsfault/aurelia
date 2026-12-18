import * as THREE from 'three'

const C = (h) => new THREE.Color(h)

const SUN_LOW = C('#ff9a4d')
const SUN_HIGH = C('#fff1dc')

const FOG_NIGHT = C('#1b2650')
const FOG_GOLD = C('#e8a875')
const FOG_DAY = C('#bcd3e6')

const ZEN_NIGHT = C('#0d173c')
const ZEN_GOLD = C('#6b86b8')
const ZEN_DAY = C('#4f86c6')

const HS_NIGHT = C('#6b86d6')
const HS_GOLD = C('#ffd2a1')
const HS_DAY = C('#cfe4ff')

const HG_NIGHT = C('#222b4a')
const HG_DAY = C('#4a3f30')

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export const sky = {
  time: 17.4, // hours, 0-24
  speed: 24 / 600, // game hours per real second (a day = 10 min)
  sunDir: new THREE.Vector3(),
  moonDir: new THREE.Vector3(),
  day: 0,
  night: 0,
  moonVis: 0,
  sunColor: new THREE.Color(),
  sunIntensity: 0,
  moonIntensity: 0,
  fogColor: new THREE.Color(),
  zenithColor: new THREE.Color(),
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  hemiIntensity: 0,
}

export function updateSky(dt) {
  sky.time = (sky.time + dt * sky.speed) % 24

  // Sun rises in the east (+x, over the sea), sets in the west
  const a = ((sky.time - 6) / 24) * Math.PI * 2
  sky.sunDir.set(Math.cos(a), Math.sin(a), 0.35).normalize()
  sky.moonDir.copy(sky.sunDir).multiplyScalar(-1)

  const e = sky.sunDir.y
  const toGold = smooth(-0.14, 0.04, e)
  const toDay = smooth(0.08, 0.45, e)

  sky.day = smooth(-0.05, 0.3, e)
  sky.night = 1 - smooth(-0.2, 0.0, e)
  sky.moonVis = smooth(-0.05, 0.2, sky.moonDir.y) * sky.night

  sky.sunColor.copy(SUN_LOW).lerp(SUN_HIGH, smooth(0.05, 0.5, e))
  sky.sunIntensity = 3.4 * smooth(-0.02, 0.2, e)
  sky.moonIntensity = 1.5 * sky.moonVis // night: moonlight strength (raise for a brighter night)

  sky.fogColor.copy(FOG_NIGHT).lerp(FOG_GOLD, toGold).lerp(FOG_DAY, toDay)
  sky.zenithColor.copy(ZEN_NIGHT).lerp(ZEN_GOLD, toGold).lerp(ZEN_DAY, toDay)
  sky.hemiSky.copy(HS_NIGHT).lerp(HS_GOLD, toGold).lerp(HS_DAY, toDay)
  sky.hemiGround.copy(HG_NIGHT).lerp(HG_DAY, sky.day)
  sky.hemiIntensity = 0.85 - 0.1 * sky.day // night: general ambient light (raise for a brighter night)
}

updateSky(0)