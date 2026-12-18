import { Component, Suspense, useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { PerformanceMonitor, Loader } from '@react-three/drei'
import * as THREE from 'three'
import Atmosphere from './world/Atmosphere'
import Lighting from './world/Lighting'
import Terrain from './world/Terrain'
import City, { ProceduralBuildings } from './world/City'
import CityAssets from './world/CityAssets'
import Nature from './world/Nature'
import NatureAssets from './world/NatureAssets'
import Farm from './world/Farm'
import LandmarkScene from './world/LandmarkScene'
import Animals from './world/Animals'
import { TrafficSim, TrafficCars, TrafficCarsFallback } from './world/Traffic'
import { VehicleSim, VehicleModels, VehicleModelsFallback } from './world/Vehicles'
import { resetVehicles } from './world/vehicleSim'
import Water from './world/Water'
import PostFX from './world/PostFX'
import Player from './characters/Player'
import Npcs from './characters/Npcs'
import SkinnedPeople from './characters/SkinnedPeople'
import SkinnedAnimals from './world/SkinnedAnimals'
import Hud from './ui/Hud'
import DevSpeed from './ui/DevSpeed'
import DriveHud from './ui/DriveHud'
import { installInputListeners, isTouch } from './systems/input'
import { QUALITY, TIER, cycleQuality } from './systems/quality'
import { saveSnapshot, goHome } from './systems/snapshot'

// If a model file is missing or broken, show the fallback instead of crashing the whole game
class AssetBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.warn('[AURELIA] could not load models:', error)
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children
  }
}

export default function App() {
  const [dpr, setDpr] = useState(QUALITY.dpr)

  useEffect(() => installInputListeners(), [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'KeyQ') cycleQuality()
      if (e.code === 'KeyH') {
        resetVehicles() // your car, bicycle and motorbike come home too
        goHome()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Autosave your spot every second (and when the page closes or reloads)
  useEffect(() => {
    const id = setInterval(saveSnapshot, 1000)
    window.addEventListener('beforeunload', saveSnapshot)
    return () => {
      clearInterval(id)
      window.removeEventListener('beforeunload', saveSnapshot)
    }
  }, [])

  return (
    <div className="relative h-full w-full">
      <Canvas
        shadows={QUALITY.shadows}
        dpr={dpr}
        camera={{ fov: 60, near: 0.3, far: 4000, position: [0, 10, 20] }}
        gl={{
          antialias: QUALITY.post === 'none' && QUALITY.msaa,
          powerPreference: 'high-performance',
          toneMapping:
            QUALITY.post === 'none' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping,
        }}
      >
        <PerformanceMonitor onDecline={() => setDpr((d) => Math.max(0.5, d - 0.15))} />
        <Atmosphere />
        <Lighting />
        <Terrain />
        <City />
        <Suspense fallback={null}>
          <AssetBoundary fallback={<ProceduralBuildings />}>
            <CityAssets />
          </AssetBoundary>
        </Suspense>
        <Suspense fallback={null}>
          <AssetBoundary fallback={<Nature />}>
            <NatureAssets />
          </AssetBoundary>
          <AssetBoundary>
            <Farm />
          </AssetBoundary>
          <AssetBoundary fallback={<TrafficCarsFallback />}>
            <TrafficCars />
          </AssetBoundary>
          <AssetBoundary fallback={<VehicleModelsFallback />}>
            <VehicleModels />
          </AssetBoundary>
          {/* animated people near you; if they fail to load, the simple figures stay */}
          <AssetBoundary>
            <SkinnedPeople />
          </AssetBoundary>
          <AssetBoundary>
            <SkinnedAnimals />
          </AssetBoundary>
        </Suspense>
        <LandmarkScene />
        <Animals />
        <Water />
        {/* simulations run before the Player each frame so the camera never lags behind */}
        <TrafficSim />
        <VehicleSim />
        <Player />
        <Npcs />
        <PostFX />
      </Canvas>
      <Hud />
      <DevSpeed />
      <DriveHud />
      <Loader />
      {!isTouch && (
        <div className="pointer-events-none absolute bottom-2 right-3 text-[10px] tracking-[0.25em] text-white/70 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          QUALITY: {TIER.toUpperCase()} · Q CHANGE · H HOME · N NEXT NPC · T +1 HOUR · E DRIVE
        </div>
      )}
    </div>
  )
}