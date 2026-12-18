import {
  EffectComposer,
  Bloom,
  N8AO,
  ToneMapping,
  HueSaturation,
  BrightnessContrast,
  Vignette,
  SMAA,
} from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { QUALITY } from '../systems/quality'

export default function PostFX() {
  // No post-processing at all (biggest FPS win)
  if (QUALITY.post === 'none') return null

  if (QUALITY.post === 'basic') {
    return (
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.45} luminanceThreshold={0.95} luminanceSmoothing={0.25} mipmapBlur />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.3} darkness={0.45} />
      </EffectComposer>
    )
  }

  return (
    <EffectComposer multisampling={0}>
      <N8AO aoRadius={2} distanceFalloff={1} intensity={1.2} quality="medium" halfRes />
      <Bloom intensity={0.55} luminanceThreshold={0.9} luminanceSmoothing={0.25} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <HueSaturation saturation={0.12} />
      <BrightnessContrast contrast={0.08} />
      <Vignette offset={0.3} darkness={0.55} />
      <SMAA />
    </EffectComposer>
  )
}