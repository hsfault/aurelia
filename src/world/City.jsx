import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { buildCityGeometry, getLampPositions, CITY_HALF, CELL } from './cityLayout'
import { makeFacadeTextures, makeGroundTexture, makeGlowTexture } from './cityTextures'
import { CITY_Y } from './heightmap'
import { sky } from '../systems/skyState'
import { QUALITY } from '../systems/quality'

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// 0 in daylight, 1 when it's dusk/night (windows and lamps turn on)
const lightsOn = () => 1 - smooth(-0.04, 0.14, sky.sunDir.y)

// Splits the merged city mesh into one mesh per block, so the GPU can skip blocks you can't see
function splitByBlock(geo) {
  const P = geo.attributes.position
  const Nn = geo.attributes.normal
  const U = geo.attributes.uv
  const C = geo.attributes.color
  const groups = new Map()

  for (let i = 0; i < P.count; i += 3) {
    const cx = (P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3
    const cz = (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3
    const key = Math.floor(cx / CELL) + ',' + Math.floor(cz / CELL)
    let g = groups.get(key)
    if (!g) {
      g = { pos: [], nor: [], uv: [], col: [] }
      groups.set(key, g)
    }
    for (let k = 0; k < 3; k++) {
      g.pos.push(P.getX(i + k), P.getY(i + k), P.getZ(i + k))
      g.nor.push(Nn.getX(i + k), Nn.getY(i + k), Nn.getZ(i + k))
      g.uv.push(U.getX(i + k), U.getY(i + k))
      g.col.push(C.getX(i + k), C.getY(i + k), C.getZ(i + k))
    }
  }

  return [...groups.values()].map((g) => {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3))
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3))
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2))
    geom.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3))
    geom.computeBoundingSphere()
    return geom
  })
}

// The old generated city. Only shown if the building models fail to load.
export function ProceduralBuildings() {
  const chunks = useMemo(() => splitByBlock(buildCityGeometry()), [])
  const mat = useMemo(() => {
    const { albedo, emissive } = makeFacadeTextures()
    return new THREE.MeshStandardMaterial({
      map: albedo,
      emissiveMap: emissive,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.05,
    })
  }, [])

  useFrame(() => {
    mat.emissiveIntensity = lightsOn() * 1.8
  })

  return (
    <>
      {chunks.map((g, i) => (
        <mesh
          key={i}
          geometry={g}
          material={mat}
          position-y={CITY_Y}
          castShadow={QUALITY.shadows}
          receiveShadow={QUALITY.shadows}
        />
      ))}
    </>
  )
}

function Ground() {
  const tex = useMemo(makeGroundTexture, [])
  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position-y={CITY_Y + 0.04}
      receiveShadow={QUALITY.shadows}
    >
      <planeGeometry args={[CITY_HALF * 2, CITY_HALF * 2]} />
      <meshStandardMaterial
        map={tex}
        roughness={0.92}
        metalness={0}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  )
}

const LAMP_OFF = new THREE.Color('#4a4f55')
const LAMP_ON = new THREE.Color('#ffe2a8').multiplyScalar(1.5)

function Lamps() {
  const lamps = useMemo(getLampPositions, [])
  const glow = useMemo(makeGlowTexture, [])
  const poles = useRef()
  const heads = useRef()
  const pools = useRef()
  const headMat = useRef()
  const poolMat = useRef()

  useEffect(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
    const one = new THREE.Vector3(1, 1, 1)
    lamps.forEach((l, i) => {
      m.makeTranslation(l.x, CITY_Y + 3.5, l.z)
      poles.current.setMatrixAt(i, m)
      m.makeTranslation(l.x, CITY_Y + 7.1, l.z)
      heads.current.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(l.x, CITY_Y + 0.08, l.z), q, one)
      pools.current.setMatrixAt(i, m)
    })
    poles.current.instanceMatrix.needsUpdate = true
    heads.current.instanceMatrix.needsUpdate = true
    pools.current.instanceMatrix.needsUpdate = true
  }, [lamps])

  useFrame(() => {
    const lit = lightsOn()
    headMat.current.color.copy(LAMP_OFF).lerp(LAMP_ON, lit)
    poolMat.current.opacity = lit * 0.6
    pools.current.visible = lit > 0.01
  })

  return (
    <>
      <instancedMesh ref={poles} args={[undefined, undefined, lamps.length]} frustumCulled={false}>
        <cylinderGeometry args={[0.08, 0.13, 7, 6]} />
        <meshStandardMaterial color="#3a3d42" roughness={0.7} metalness={0.4} />
      </instancedMesh>

      <instancedMesh ref={heads} args={[undefined, undefined, lamps.length]} frustumCulled={false}>
        <sphereGeometry args={[0.38, 8, 6]} />
        <meshBasicMaterial ref={headMat} color="#4a4f55" />
      </instancedMesh>

      <instancedMesh ref={pools} args={[undefined, undefined, lamps.length]} frustumCulled={false}>
        <planeGeometry args={[18, 18]} />
        <meshBasicMaterial
          ref={poolMat}
          map={glow}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          polygonOffset
          polygonOffsetFactor={-4}
          polygonOffsetUnits={-4}
        />
      </instancedMesh>
    </>
  )
}

// Roads and streetlights (buildings are separate, see CityAssets.jsx)
export default function City() {
  return (
    <>
      <Ground />
      <Lamps />
    </>
  )
}