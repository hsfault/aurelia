import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  CABIN,
  LIGHTHOUSE,
  DOCK,
  makeTrailGeometry,
  getBeachProps,
} from './landmarks'
import { sky } from '../systems/skyState'

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const lightsOn = () => 1 - smooth(-0.04, 0.14, sky.sunDir.y)

// Pyramid roof: width w, depth d, height h, sitting on top of walls at height y
function HipRoof({ w, d, h, y, color }) {
  return (
    <group position={[0, y + h / 2, 0]} scale={[w / 2, h, d / 2]}>
      <mesh rotation-y={Math.PI / 4}>
        <coneGeometry args={[1.4142, 1, 4]} />
        <meshLambertMaterial color={color} />
      </mesh>
    </group>
  )
}

function Trail() {
  const geo = useMemo(makeTrailGeometry, [])
  return (
    <mesh geometry={geo}>
      <meshLambertMaterial
        vertexColors
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  )
}

function Cabin() {
  const { x, y, z, rotY } = CABIN
  const winMat = useMemo(
    () => new THREE.MeshLambertMaterial({ color: '#2b2b2b', emissive: '#ffcf7a', emissiveIntensity: 0 }),
    []
  )
  useFrame(() => {
    winMat.emissiveIntensity = lightsOn() * 2
  })

  return (
    <group position={[x, y, z]} rotation-y={rotY}>
      <mesh position={[0, -0.3, 0]}>
        <boxGeometry args={[6.3, 1, 6.3]} />
        <meshLambertMaterial color="#7d776e" />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <boxGeometry args={[6, 3.2, 6]} />
        <meshLambertMaterial color="#7a5a3c" />
      </mesh>
      <HipRoof w={7} d={7} h={2.4} y={3.2} color="#4a3a2e" />
      <mesh position={[0, 1.05, 3.02]}>
        <boxGeometry args={[1.1, 2.1, 0.1]} />
        <meshLambertMaterial color="#3a2a1e" />
      </mesh>
      <mesh position={[2, 1.9, 3.02]} material={winMat}>
        <boxGeometry args={[1.1, 0.9, 0.1]} />
      </mesh>
      <mesh position={[-2, 1.9, 3.02]} material={winMat}>
        <boxGeometry args={[1.1, 0.9, 0.1]} />
      </mesh>
      <mesh position={[2.1, 4.6, -1.6]}>
        <boxGeometry args={[0.9, 3, 0.9]} />
        <meshLambertMaterial color="#7d776e" />
      </mesh>
    </group>
  )
}

function makePlankTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  for (let i = 0; i < 8; i++) {
    const l = 0.85 + Math.random() * 0.25
    g.fillStyle = `rgb(${Math.round(139 * l)},${Math.round(106 * l)},${Math.round(69 * l)})`
    g.fillRect(0, i * 8, 64, 8)
    g.fillStyle = '#4a3a28'
    g.fillRect(0, i * 8, 64, 1)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1, 8)
  return t
}

function Dock() {
  const tex = useMemo(makePlankTexture, [])
  if (!DOCK) return null
  const deckY = 0.7
  return (
    <group position={[DOCK.x, 0, DOCK.z]} rotation-y={DOCK.rotY}>
      <mesh position={[0, deckY, 8]}>
        <boxGeometry args={[2.2, 0.14, 16]} />
        <meshLambertMaterial map={tex} />
      </mesh>
      {[0, 4, 8, 12, 16].flatMap((zz) =>
        [-1, 1].map((sx) => (
          <mesh key={zz + '_' + sx} position={[sx, deckY - 1.2, zz]}>
            <cylinderGeometry args={[0.12, 0.12, 2.4, 6]} />
            <meshLambertMaterial color="#5a4332" />
          </mesh>
        ))
      )}
    </group>
  )
}

function makeBeamTexture() {
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 128
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 0, 128)
  grad.addColorStop(0, '#000')
  grad.addColorStop(1, '#fff')
  g.fillStyle = grad
  g.fillRect(0, 0, 8, 128)
  return new THREE.CanvasTexture(c)
}

const BANDS = [
  [0, 5, '#f1eee6'],
  [5, 10, '#b3382f'],
  [10, 15, '#f1eee6'],
  [15, 20, '#b3382f'],
]
const rAt = (h) => 2.9 - 0.05 * h

function Lighthouse() {
  const { x, y, z } = LIGHTHOUSE
  const beam = useRef()
  const beamTex = useMemo(makeBeamTexture, [])
  const beamMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: beamTex,
        color: '#ffe9b0',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [beamTex]
  )
  const lantern = useMemo(
    () => new THREE.MeshLambertMaterial({ color: '#bcd2d8', emissive: '#fff0c0', emissiveIntensity: 0 }),
    []
  )

  useFrame((_, dt) => {
    const lit = lightsOn()
    beam.current.rotation.y += dt * 0.9
    beam.current.visible = lit > 0.02
    beamMat.opacity = lit * 0.6
    lantern.emissiveIntensity = 0.2 + lit * 3
  })

  return (
    <group position={[x, y, z]}>
      <mesh position={[0, -1.5, 0]}>
        <cylinderGeometry args={[3.4, 3.7, 4, 14]} />
        <meshLambertMaterial color="#8d887e" />
      </mesh>
      {BANDS.map(([a, b, c], i) => (
        <mesh key={i} position={[0, (a + b) / 2, 0]}>
          <cylinderGeometry args={[rAt(b), rAt(a), b - a, 14]} />
          <meshLambertMaterial color={c} />
        </mesh>
      ))}
      <mesh position={[0, 20.2, 0]}>
        <cylinderGeometry args={[2.5, 2.5, 0.4, 14]} />
        <meshLambertMaterial color="#2e3135" />
      </mesh>
      <mesh position={[0, 21.5, 0]} material={lantern}>
        <cylinderGeometry args={[1.3, 1.3, 2.2, 12]} />
      </mesh>
      <mesh position={[0, 23.4, 0]}>
        <coneGeometry args={[1.7, 1.6, 12]} />
        <meshLambertMaterial color="#b3382f" />
      </mesh>
      <group ref={beam} position={[0, 21.5, 0]} visible={false}>
        <mesh position={[60, 0, 0]} rotation-z={-Math.PI / 2} material={beamMat}>
          <cylinderGeometry args={[8, 0.5, 120, 16, 1, true]} />
        </mesh>
        <mesh position={[-60, 0, 0]} rotation-z={Math.PI / 2} material={beamMat}>
          <cylinderGeometry args={[8, 0.5, 120, 16, 1, true]} />
        </mesh>
      </group>
    </group>
  )
}

function BeachProps() {
  const { umbrellas, driftwood } = useMemo(getBeachProps, [])
  const canopy = useRef()
  const pole = useRef()
  const logs = useRef()

  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const p = new THREE.Vector3()
    const s = new THREE.Vector3(1, 1, 1)
    const c = new THREE.Color()

    if (canopy.current && pole.current) {
      umbrellas.forEach((u, i) => {
        q.identity()
        s.set(1, 1, 1)
        p.set(u.x, u.y + 1.2, u.z)
        m.compose(p, q, s)
        pole.current.setMatrixAt(i, m)

        e.set(u.tilt, 0, u.tilt * 0.7)
        q.setFromEuler(e)
        p.set(u.x, u.y + 2.55, u.z)
        m.compose(p, q, s)
        canopy.current.setMatrixAt(i, m)
        c.set(u.color)
        canopy.current.setColorAt(i, c)
      })
      pole.current.instanceMatrix.needsUpdate = true
      canopy.current.instanceMatrix.needsUpdate = true
      if (canopy.current.instanceColor) canopy.current.instanceColor.needsUpdate = true
    }

    if (logs.current) {
      driftwood.forEach((d, i) => {
        e.set(0, d.ry, Math.PI / 2)
        q.setFromEuler(e)
        p.set(d.x, d.y, d.z)
        s.set(1, d.len, 1)
        m.compose(p, q, s)
        logs.current.setMatrixAt(i, m)
      })
      logs.current.instanceMatrix.needsUpdate = true
    }
  }, [umbrellas, driftwood])

  return (
    <>
      {umbrellas.length > 0 && (
        <>
          <instancedMesh ref={pole} args={[undefined, undefined, umbrellas.length]} frustumCulled={false}>
            <cylinderGeometry args={[0.05, 0.05, 2.4, 6]} />
            <meshLambertMaterial color="#e8e2d4" />
          </instancedMesh>
          <instancedMesh ref={canopy} args={[undefined, undefined, umbrellas.length]} frustumCulled={false}>
            <coneGeometry args={[1.7, 0.8, 8]} />
            <meshLambertMaterial color="#ffffff" side={THREE.DoubleSide} />
          </instancedMesh>
        </>
      )}
      {driftwood.length > 0 && (
        <instancedMesh ref={logs} args={[undefined, undefined, driftwood.length]} frustumCulled={false}>
          <cylinderGeometry args={[0.13, 0.1, 1, 6]} />
          <meshLambertMaterial color="#a89a86" />
        </instancedMesh>
      )}
    </>
  )
}

export default function LandmarkScene() {
  return (
    <>
      <Trail />
      <Cabin />
      <Dock />
      <Lighthouse />
      <BeachProps />
    </>
  )
}