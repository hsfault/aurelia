import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Loaded once; components read it with React's use()
export const manifestPromise = fetch('/models/manifest.json').then((r) => {
  if (!r.ok) throw new Error('public/models/manifest.json not found')
  return r.json()
})
manifestPromise.catch(() => {})

const WINDOW_NAME = /window|glass/i

// Pixels of a texture, read once (used to turn palette textures into vertex colours)
const texCache = new WeakMap()
function readPixels(map) {
  const img = map && map.image
  if (!img) return null
  if (texCache.has(img)) return texCache.get(img)
  const w = img.width || img.naturalWidth
  const h = img.height || img.naturalHeight
  let px = null
  if (w && h) {
    try {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0)
      px = { w, h, data: ctx.getImageData(0, 0, w, h).data, flipY: map.flipY }
    } catch {
      px = null
    }
  }
  texCache.set(img, px)
  return px
}

// Flattens a loaded model into ONE geometry (one draw call).
// Material colours (and palette-texture colours) are baked into vertex colours.
// With opts.windowMask, an extra "win" attribute marks window surfaces (1) vs the rest (0).
export function bakeScene(scene, opts = {}) {
  scene.updateWorldMatrix(true, true)
  const tmp = new THREE.Color()
  const found = []

  scene.traverse((o) => {
    if (!o.isMesh) return
    let g = o.geometry.clone()
    g.applyMatrix4(o.matrixWorld)
    if (g.index) g = g.toNonIndexed()

    const mat = Array.isArray(o.material) ? o.material[0] : o.material
    const n = g.attributes.position.count
    const uv = g.attributes.uv
    const px = mat && mat.map && uv ? readPixels(mat.map) : null
    const base = mat && mat.color ? mat.color : new THREE.Color('#999999')
    const col = new Float32Array(n * 3)

    for (let i = 0; i < n; i++) {
      if (px) {
        let u = uv.getX(i)
        let v = uv.getY(i)
        u -= Math.floor(u)
        v -= Math.floor(v)
        if (px.flipY) v = 1 - v
        const x = Math.min(px.w - 1, Math.floor(u * px.w))
        const y = Math.min(px.h - 1, Math.floor(v * px.h))
        const k = (y * px.w + x) * 4
        tmp.setRGB(px.data[k] / 255, px.data[k + 1] / 255, px.data[k + 2] / 255, THREE.SRGBColorSpace)
        col[i * 3] = tmp.r * base.r
        col[i * 3 + 1] = tmp.g * base.g
        col[i * 3 + 2] = tmp.b * base.b
      } else {
        col[i * 3] = base.r
        col[i * 3 + 1] = base.g
        col[i * 3 + 2] = base.b
      }
    }

    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal') g.deleteAttribute(key)
    }
    if (!g.attributes.normal) g.computeVertexNormals()
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    found.push({ g, mat, col })
  })
  if (!found.length) return null

  if (opts.logName) {
    const names = found.map((f) => f.mat?.name || '(no name)')
    console.info(`[AURELIA] materials in ${opts.logName}:`, [...new Set(names)].join(', '))
  }

  // Windows: by material name if any exists, otherwise bluish colours
  const anyByName = found.some((f) => WINDOW_NAME.test(f.mat?.name || ''))
  const parts = found.map((f) => {
    if (opts.windowMask) {
      const n = f.g.attributes.position.count
      const w = new Float32Array(n)
      const byName = WINDOW_NAME.test(f.mat?.name || '')
      for (let i = 0; i < n; i++) {
        if (anyByName) {
          w[i] = byName ? 1 : 0
        } else {
          const r = f.col[i * 3]
          const gg = f.col[i * 3 + 1]
          const b = f.col[i * 3 + 2]
          w[i] = b > 0.2 && b > r * 1.25 && b >= gg * 0.95 ? 1 : 0
        }
      }
      f.g.setAttribute('win', new THREE.BufferAttribute(w, 1))
    }
    return f.g
  })
  return mergeGeometries(parts)
}

// Flattens a loaded model into ONE geometry and KEEPS its texture coordinates.
// The caller applies the colour palette. geometry.userData.noUV = true if a part had none.
export function bakeUV(scene) {
  scene.updateWorldMatrix(true, true)
  const parts = []
  let missing = false
  scene.traverse((o) => {
    if (!o.isMesh) return
    let g = o.geometry.clone()
    g.applyMatrix4(o.matrixWorld)
    if (g.index) g = g.toNonIndexed()
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') g.deleteAttribute(key)
    }
    if (!g.attributes.normal) g.computeVertexNormals()
    if (!g.attributes.uv) {
      missing = true
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
    }
    parts.push(g)
  })
  if (!parts.length) return null
  const geo = mergeGeometries(parts)
  geo.userData.noUV = missing
  return geo
}

// Re-centres the model (feet on y = 0) and scales it to a target height ('h') or width ('w')
export function fitGeometry(geo, target, fit = 'h') {
  geo.computeBoundingBox()
  const b = geo.boundingBox
  const h = b.max.y - b.min.y
  const w = Math.max(b.max.x - b.min.x, b.max.z - b.min.z)
  const s = target / (fit === 'w' ? w : h)
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2)
  geo.scale(s, s, s)
  geo.computeBoundingSphere()
  return geo
}

// Turns the model so its long side runs along x
export function alignLongAxisX(geo) {
  geo.computeBoundingBox()
  const b = geo.boundingBox
  if (b.max.z - b.min.z > b.max.x - b.min.x) geo.rotateY(Math.PI / 2)
  return geo
}