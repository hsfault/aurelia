import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { player } from '../systems/playerState'
import { sky } from '../systems/skyState'
import { QUALITY } from '../systems/quality'

const UP = new THREE.Vector3(0, 1, 0)
const right = new THREE.Vector3()
const upv = new THREE.Vector3()
const centre = new THREE.Vector3()

// Moves the shadow area in whole shadow-map pixels so shadow edges don't crawl while you move
function snapToTexels(p, dir, out) {
  const texel = (2 * QUALITY.shadowRange) / QUALITY.shadowMap
  right.crossVectors(UP, dir).normalize()
  upv.crossVectors(dir, right)
  const a = p.dot(right)
  const b = p.dot(upv)
  out.copy(p)
    .addScaledVector(right, Math.round(a / texel) * texel - a)
    .addScaledVector(upv, Math.round(b / texel) * texel - b)
  return out
}

export default function Lighting() {
  const sun = useRef()
  const moon = useRef()
  const hemi = useRef()
  const frame = useRef(0)
  const gl = useThree((s) => s.gl)

  // Shadow map is redrawn every QUALITY.shadowEvery frames instead of every frame
  useEffect(() => {
    if (!QUALITY.shadows || QUALITY.shadowEvery <= 1) return
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
    return () => {
      gl.shadowMap.autoUpdate = true
    }
  }, [gl])

  useFrame(() => {
    if (QUALITY.shadows && QUALITY.shadowEvery > 1 && ++frame.current % QUALITY.shadowEvery === 0) {
      gl.shadowMap.needsUpdate = true
    }

    const p = player.pos

    const s = sun.current
    const c = QUALITY.shadows ? snapToTexels(p, sky.sunDir, centre) : p
    s.position.copy(c).addScaledVector(sky.sunDir, 120)
    s.target.position.copy(c)
    s.target.updateMatrixWorld()
    s.color.copy(sky.sunColor)
    s.intensity = sky.sunIntensity * 1.25

    const m = moon.current
    m.position.copy(p).addScaledVector(sky.moonDir, 120)
    m.target.position.copy(p)
    m.target.updateMatrixWorld()
    m.intensity = sky.moonIntensity

    const h = hemi.current
    h.color.copy(sky.hemiSky)
    h.groundColor.copy(sky.hemiGround)
    h.intensity = sky.hemiIntensity * (1 + 0.5 * sky.day)
  })

  return (
    <>
      <hemisphereLight ref={hemi} args={['#ffd2a1', '#4a3f30', 0.9]} />
      <directionalLight
        ref={sun}
        color="#ffb877"
        intensity={3.2}
        castShadow={QUALITY.shadows}
        shadow-mapSize={[QUALITY.shadowMap, QUALITY.shadowMap]}
        shadow-camera-left={-QUALITY.shadowRange}
        shadow-camera-right={QUALITY.shadowRange}
        shadow-camera-top={QUALITY.shadowRange}
        shadow-camera-bottom={-QUALITY.shadowRange}
        shadow-camera-near={1}
        shadow-camera-far={400}
        shadow-bias={-0.0004}
        shadow-normalBias={0.05}
      />
      <directionalLight ref={moon} color="#8fa8ff" intensity={0} />
    </>
  )
}