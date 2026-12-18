import { useMemo } from 'react'
import * as THREE from 'three'
import { WORLD_SIZE, getHeight, noise } from './heightmap'
import { QUALITY } from '../systems/quality'

const smooth01 = (x) => Math.min(1, Math.max(0, x))

function buildTerrain() {
  const seg = QUALITY.segments
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position

  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, getHeight(pos.getX(i), pos.getZ(i)))
  }
  geo.computeVertexNormals()

  const nrm = geo.attributes.normal
  const colors = new Float32Array(pos.count * 3)
  const sand = new THREE.Color('#d9c48e')
  const wetSand = new THREE.Color('#8f7f58')
  const grassA = new THREE.Color('#58742f')
  const grassB = new THREE.Color('#86964a')
  const rock = new THREE.Color('#7b726a')
  const snow = new THREE.Color('#f3f5f8')
  const c = new THREE.Color()

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const h = pos.getY(i)
    const slope = 1 - nrm.getY(i)

    c.copy(grassA).lerp(grassB, noise(x * 0.02, z * 0.02))
    c.lerp(grassA, noise(x * 0.12, z * 0.12) * 0.25)
    c.lerp(sand, smooth01((2.4 - h) / 1.6))
    c.lerp(wetSand, smooth01((0.9 - h) / 0.9))
    c.lerp(rock, smooth01((slope - 0.16) / 0.2))
    c.lerp(snow, smooth01((h - 65) / 15))

    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geo
}

export default function Terrain() {
  const geometry = useMemo(buildTerrain, [])

  return (
    <mesh geometry={geometry} receiveShadow={QUALITY.shadows}>
      <meshStandardMaterial vertexColors roughness={1} metalness={0} />
    </mesh>
  )
}