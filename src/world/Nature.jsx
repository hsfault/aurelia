import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  generateNature,
  makePineGeometry,
  makeBroadleafGeometry,
  makeRockGeometry,
  makeTuftGeometry,
} from './natureData'
import { QUALITY } from '../systems/quality'

const CAN_CULL = typeof THREE.InstancedMesh.prototype.computeBoundingSphere === 'function'

const windU = { value: 0 }

// Lambert material with a cheap vertex-shader wind sway
function makeMaterial(opts, strength, key) {
  const m = new THREE.MeshLambertMaterial(opts)
  if (strength > 0) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windU
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float ph = uTime * 1.3 + instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
          float bend = ${strength.toFixed(4)} * position.y * position.y;
          transformed.x += sin(ph) * bend;
          transformed.z += cos(ph * 0.8) * bend * 0.6;`
        )
    }
    m.customProgramCacheKey = () => key
  }
  return m
}

function Chunk({ geometry, material, items, castShadow }) {
  const ref = useRef()

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const p = new THREE.Vector3()
    const s = new THREE.Vector3()
    const c = new THREE.Color()
    items.forEach((it, i) => {
      e.set(it.rx || 0, it.ry, it.rz || 0)
      q.setFromEuler(e)
      p.set(it.x, it.y, it.z)
      s.set(it.sx, it.sy, it.sz)
      m.compose(p, q, s)
      mesh.setMatrixAt(i, m)
      c.setRGB(it.r, it.g, it.b)
      mesh.setColorAt(i, c)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    if (CAN_CULL) mesh.computeBoundingSphere()
  }, [items])

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, items.length]}
      castShadow={castShadow}
      frustumCulled={CAN_CULL}
    />
  )
}

export default function Nature() {
  const data = useMemo(generateNature, [])
  const geo = useMemo(
    () => ({
      pine: makePineGeometry(),
      broad: makeBroadleafGeometry(),
      rock: makeRockGeometry(),
      tuft: makeTuftGeometry(),
    }),
    []
  )
  const mats = useMemo(
    () => ({
      tree: makeMaterial({ vertexColors: true }, 0.0035, 'wind-tree'),
      rock: makeMaterial({ vertexColors: true, flatShading: true }, 0, 'rock'),
      grass: makeMaterial({ vertexColors: true, side: THREE.DoubleSide }, 0.25, 'wind-grass'),
    }),
    []
  )

  useFrame(({ clock }) => {
    windU.value = clock.elapsedTime
  })

  return (
    <>
      {data.pines.map((items, i) => (
        <Chunk key={'p' + i} geometry={geo.pine} material={mats.tree} items={items} castShadow={QUALITY.treeShadows} />
      ))}
      {data.broad.map((items, i) => (
        <Chunk key={'b' + i} geometry={geo.broad} material={mats.tree} items={items} castShadow={QUALITY.treeShadows} />
      ))}
      {data.rocks.map((items, i) => (
        <Chunk key={'r' + i} geometry={geo.rock} material={mats.rock} items={items} castShadow={false} />
      ))}
      {data.tufts.map((items, i) => (
        <Chunk key={'t' + i} geometry={geo.tuft} material={mats.grass} items={items} castShadow={false} />
      ))}
    </>
  )
}