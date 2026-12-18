import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { stepVehicles, toggleVehicle } from './vehicleSim'
import { useCarModels, makeBoxCar, makeBlob, PLAYER_CAR, CAR_SCALE } from './carModels'
import { makeBicycle, makeMotorbike, STEER_VIS, VEHICLE_SCALE } from './twoWheelers'
import {
  makeHeadLamps,
  makeTailLamps,
  makeBeams,
  makeLampMaterial,
  makeBeamMaterial,
  nightAmount,
  LAMP_DAY,
  TAIL_DAY,
  TAIL_NIGHT,
  TAIL_BRAKE,
} from './vehicleLights'
import { vehicles } from '../systems/roadState'
import { QUALITY } from '../systems/quality'

// ---------- Physics + E key (no model files needed; mounted before the Player) ----------
export function VehicleSim() {
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'KeyE' && !e.repeat) toggleVehicle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useFrame((_, delta) => stepVehicles(Math.min(delta, 0.05)))
  return null
}

// ---------- Drawing ----------
const shadow = QUALITY.shadows

function useLampMats() {
  return useMemo(() => ({ head: makeLampMaterial(), tail: makeLampMaterial(), beam: makeBeamMaterial() }), [])
}

// Brightness of one vehicle's lamps this frame
function lampLevels(mats, V, night) {
  mats.head.color.setScalar(LAMP_DAY + (1 - LAMP_DAY) * night)
  mats.tail.color.setScalar(V.brake ? TAIL_BRAKE : TAIL_DAY + (TAIL_NIGHT - TAIL_DAY) * night)
  mats.beam.opacity = night
}

function Car({ V, geo, mat, blobMat }) {
  const g = useRef()
  const beam = useRef()
  const mats = useLampMats()
  const lamps = useMemo(
    () => ({ head: makeHeadLamps(), tail: makeTailLamps(), beam: makeBeams(), blob: makeBlob(1.25, 2.6) }),
    []
  )
  const e = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), [])
  useFrame(() => {
    const night = nightAmount()
    g.current.position.set(V.x, V.y + 0.04, V.z)
    g.current.rotation.copy(e.set(V.pitch, V.h, V.roll))
    lampLevels(mats, V, night)
    beam.current.visible = night > 0.03
  })
  return (
    <group ref={g} scale={CAR_SCALE}>
      <mesh geometry={geo} material={mat} castShadow={shadow} />
      <mesh geometry={lamps.head} material={mats.head} />
      <mesh geometry={lamps.tail} material={mats.tail} />
      <mesh ref={beam} geometry={lamps.beam} material={mats.beam} renderOrder={2} />
      <mesh geometry={lamps.blob} material={blobMat} position-y={0.01} renderOrder={1} />
    </group>
  )
}

function TwoWheeler({ V, mat, blobMat }) {
  const parts = useMemo(() => (V.kind === 'moto' ? makeMotorbike() : makeBicycle()), [V.kind])
  const lamps = useMemo(() => {
    const [hx, hy, hz] = parts.headLamp
    const [tx, ty, tz] = parts.tailLamp
    return {
      head: makeHeadLamps([hx], hy, hz, V.kind === 'moto' ? 0.09 : 0.04),
      beam: makeBeams([hx], hy, hz, parts.beamScale),
      tail: makeTailLamps([tx], ty, tz, V.kind === 'moto' ? 0.2 : 0.05, V.kind === 'moto' ? 0.08 : 0.05),
      blob: makeBlob(0.4, V.kind === 'moto' ? 1.2 : 0.95),
    }
  }, [parts, V.kind])
  const mats = useLampMats()
  const g = useRef()
  const rear = useRef()
  const front = useRef()
  const frontWheel = useRef()
  const crank = useRef()
  const beam = useRef()
  const blob = useRef()
  const e = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), [])

  useFrame(() => {
    const night = nightAmount()
    g.current.position.set(V.x, V.y + 0.02, V.z)
    g.current.rotation.copy(e.set(V.pitch, V.h, V.roll))
    rear.current.rotation.x = V.wheel
    frontWheel.current.rotation.x = V.wheel
    front.current.rotation.y = V.steer * STEER_VIS
    if (crank.current) crank.current.rotation.x = V.crank
    blob.current.position.set(V.x, V.y + 0.05, V.z)
    blob.current.rotation.y = V.h
    lampLevels(mats, V, night)
    beam.current.visible = night > 0.03
  })

  return (
    <>
      <group ref={g} scale={VEHICLE_SCALE[V.kind] || 1}>
        <mesh geometry={parts.frame} material={mat} castShadow={shadow} />
        <mesh ref={rear} geometry={parts.rearWheel} material={mat} position={parts.rearAxle} castShadow={shadow} />
        {parts.crank && <mesh ref={crank} geometry={parts.crank} material={mat} position={parts.crankAt} />}
        <mesh geometry={lamps.tail} material={mats.tail} />
        <group ref={front} position={parts.head}>
          <mesh geometry={parts.front} material={mat} castShadow={shadow} />
          <mesh ref={frontWheel} geometry={parts.frontWheel} material={mat} position={parts.frontAxle} castShadow={shadow} />
          <mesh geometry={lamps.head} material={mats.head} />
          <mesh ref={beam} geometry={lamps.beam} material={mats.beam} renderOrder={2} />
        </group>
      </group>
      <mesh ref={blob} geometry={lamps.blob} material={blobMat} renderOrder={1} />
    </>
  )
}

function VehicleMeshes({ carGeo }) {
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true }), [])
  const blobMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    []
  )
  return (
    <>
      {vehicles.map((V, i) =>
        V.kind === 'car' ? (
          <Car key={i} V={V} geo={carGeo} mat={mat} blobMat={blobMat} />
        ) : (
          <TwoWheeler key={i} V={V} mat={mat} blobMat={blobMat} />
        )
      )}
    </>
  )
}

export function VehicleModels() {
  const models = useCarModels()
  const car = models.find((m) => m.name === PLAYER_CAR) || models[0]
  return <VehicleMeshes carGeo={car.geo} />
}

export function VehicleModelsFallback() {
  const geo = useMemo(() => makeBoxCar('#d0392b'), [])
  return <VehicleMeshes carGeo={geo} />
}
