import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { WORLD_SIZE, HALF, getHeight } from './heightmap'
import { sky } from '../systems/skyState'
import { QUALITY } from '../systems/quality'

const N = QUALITY.depthTex
const MAX_DEPTH = 8

// Bakes "how deep is the water here" into a texture so the shader
// can color the depth and draw foam exactly along the shoreline.
function buildDepthTexture() {
  const data = new Uint8Array(N * N)
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * WORLD_SIZE - HALF
      const z = ((j + 0.5) / N) * WORLD_SIZE - HALF
      const d = -getHeight(x, z)
      data[j * N + i] = Math.round(Math.min(1, Math.max(0, d / MAX_DEPTH)) * 255)
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uLight;
  uniform float uSunI;
  uniform float uMoonI;
  uniform sampler2D uDepth;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uMoonDir;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  varying vec3 vWorld;
  #include <fog_pars_fragment>

  #ifdef WAVES
  vec2 wg(vec2 p, vec2 dir, float freq, float amp, float spd) {
    vec2 d = normalize(dir);
    float ph = dot(p, d) * freq + uTime * spd;
    return d * cos(ph) * amp * freq;
  }
  #endif

  void main() {
    vec2 p = vWorld.xz;

    #ifdef WAVES
    vec2 g = wg(p, vec2(1.0, 0.4), 0.35, 0.50, 1.2)
           + wg(p, vec2(-0.6, 1.0), 0.55, 0.30, 1.6)
           + wg(p, vec2(0.2, -1.0), 1.10, 0.15, 2.1)
           + wg(p, vec2(-1.0, -0.7), 2.30, 0.08, 2.8);
    vec3 n = normalize(vec3(-g.x * 0.7, 1.0, -g.y * 0.7));
    #else
    vec3 n = normalize(vec3(sin(p.x * 0.4 + uTime) * 0.05, 1.0, cos(p.y * 0.5 + uTime * 0.8) * 0.05));
    #endif

    vec3 toCam = cameraPosition - vWorld;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float ndv = clamp(dot(n, V), 0.0, 1.0);
    float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, n);

    vec3 refl = mix(uHorizon, uZenith, clamp(R.y * 1.5, 0.0, 1.0));
    float sunSpec = pow(max(dot(R, uSunDir), 0.0), 350.0);
    float moonSpec = pow(max(dot(R, uMoonDir), 0.0), 250.0);

    vec2 uv = (p + uSize * 0.5) / uSize;
    float d = texture2D(uDepth, uv).r * 8.0;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) d = 8.0;

    float dT = 1.0 - exp(-d * 0.55);
    vec3 col = mix(uShallow, uDeep, dT) * uLight;
    col = mix(col, refl, fres);
    col += uSunColor * sunSpec * uSunI * 2.5;
    col += vec3(0.7, 0.8, 1.0) * moonSpec * uMoonI * 2.0;

    // Animated shoreline foam, fades out with distance (no horizon sparkle)
    float nz = sin(p.x * 0.6 + uTime * 0.7) * sin(p.y * 0.8 - uTime * 0.5) * 0.5 + 0.5;
    float band = 1.0 - smoothstep(0.0, 1.1, d);
    float stripes = 0.5 + 0.5 * sin(d * 11.0 - uTime * 1.6 + nz * 5.0);
    float foam = band * smoothstep(0.35, 0.9, stripes) * 0.8
               + (1.0 - smoothstep(0.0, 0.16, d)) * 0.9;
    foam *= 1.0 - smoothstep(120.0, 450.0, dist);
    foam = clamp(foam, 0.0, 1.0);
    col = mix(col, vec3(0.92, 0.96, 1.0) * (0.25 + 0.75 * uLight), foam);

    float alpha = mix(0.25, 0.96, smoothstep(0.0, 2.5, d)) + fres * 0.4 + foam;
    alpha = clamp(alpha, 0.0, 1.0);

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

export default function Water() {
  const material = useMemo(() => {
    const uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSize: { value: WORLD_SIZE },
        uLight: { value: 1 },
        uSunI: { value: 1 },
        uMoonI: { value: 0 },
        uDepth: { value: buildDepthTexture() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color('#ffd9a8') },
        uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
        uShallow: { value: new THREE.Color('#4fb6b0') },
        uDeep: { value: new THREE.Color('#0b3c5d') },
        uHorizon: { value: new THREE.Color('#e8a875') },
        uZenith: { value: new THREE.Color('#4f86c6') },
      },
    ])
    return new THREE.ShaderMaterial({
      uniforms,
      defines: QUALITY.waves ? { WAVES: 1 } : {},
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: true,
      fog: true,
    })
  }, [])

  useFrame((_, delta) => {
    const u = material.uniforms
    u.uTime.value += delta
    u.uSunDir.value.copy(sky.sunDir)
    u.uSunColor.value.copy(sky.sunColor)
    u.uSunI.value = sky.day
    u.uMoonDir.value.copy(sky.moonDir)
    u.uMoonI.value = sky.moonVis
    u.uHorizon.value.copy(sky.fogColor)
    u.uZenith.value.copy(sky.zenithColor)
    u.uLight.value = 0.12 + 0.88 * sky.day
  })

  return (
    <mesh rotation-x={-Math.PI / 2} renderOrder={1}>
      <planeGeometry args={[WORLD_SIZE * 3, WORLD_SIZE * 3]} />
      <primitive object={material} attach="material" />
    </mesh>
  )
}