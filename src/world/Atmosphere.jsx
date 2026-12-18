import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import * as THREE from 'three'
import { sky, updateSky } from '../systems/skyState'

function Stars() {
  const ref = useRef()
  const geometry = useMemo(() => {
    const n = 2500
    const arr = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1
      const t = Math.random() * Math.PI * 2
      const r = Math.sqrt(1 - u * u)
      arr[i * 3] = r * Math.cos(t) * 3000
      arr[i * 3 + 1] = u * 3000
      arr[i * 3 + 2] = r * Math.sin(t) * 3000
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3))
    return g
  }, [])

  useFrame(({ camera }) => {
    const p = ref.current
    p.position.copy(camera.position)
    p.rotation.z = ((sky.time - 6) / 24) * Math.PI * 2
    p.material.opacity = sky.night
  })

  return (
    <points ref={ref} geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        color="#ffffff"
        size={1.7}
        sizeAttenuation={false}
        transparent
        depthWrite={false}
        fog={false}
      />
    </points>
  )
}

function Moon() {
  const ref = useRef()
  useFrame(({ camera }) => {
    ref.current.position.copy(camera.position).addScaledVector(sky.moonDir, 2800)
    ref.current.visible = sky.moonVis > 0.01
  })
  return (
    <mesh ref={ref} frustumCulled={false}>
      <sphereGeometry args={[42, 32, 32]} />
      <meshBasicMaterial color="#fff6dc" fog={false} toneMapped={false} />
    </mesh>
  )
}

export default function Atmosphere() {
  const skyRef = useRef()

  // T key = skip one hour (touch users tap the clock in the HUD)
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'KeyT') sky.time = (sky.time + 1) % 24
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useFrame(({ scene }, delta) => {
    updateSky(Math.min(delta, 0.1))
    const u = skyRef.current.material.uniforms
    u.sunPosition.value.copy(sky.sunDir).multiplyScalar(450000)
    if (scene.fog) scene.fog.color.copy(sky.fogColor)
  })

  return (
    <>
      <fog attach="fog" args={['#e8a875', 250, 1400]} />
      <Sky
        ref={skyRef}
        distance={450000}
        sunPosition={[800, 280, 500]}
        turbidity={6}
        rayleigh={1.8}
        mieCoefficient={0.005}
        mieDirectionalG={0.8}
      />
      <Stars />
      <Moon />
    </>
  )
}