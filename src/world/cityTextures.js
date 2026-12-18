import * as THREE from 'three'
import { CELL, ROAD_W, SIDEWALK_W, GRID } from './cityLayout'
import { WORLD_SCALE } from './worldScale'

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function toTexture(canvas, repeat) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  if (repeat) tex.repeat.set(repeat, repeat)
  tex.anisotropy = 8
  return tex
}

// 8 x 8 grid of window cells. Each cell is wall + glass.
// The emissive copy has random lit windows (used at night).
export function makeFacadeTextures() {
  const CELLS = 8
  const PX = 64
  const S = CELLS * PX
  const a = document.createElement('canvas')
  const e = document.createElement('canvas')
  a.width = a.height = e.width = e.height = S
  const ac = a.getContext('2d')
  const ec = e.getContext('2d')
  ec.fillStyle = '#000'
  ec.fillRect(0, 0, S, S)

  const rand = mulberry32(77)
  const lights = ['#ffcf7a', '#ffe2a8', '#fff0cf', '#ffd7a0', '#bcd8ff']

  for (let cy = 0; cy < CELLS; cy++) {
    for (let cx = 0; cx < CELLS; cx++) {
      const x = cx * PX
      const y = cy * PX

      // wall
      ac.fillStyle = '#e2ddd2'
      ac.fillRect(x, y, PX, PX)
      ac.fillStyle = 'rgba(0,0,0,0.08)'
      ac.fillRect(x, y + PX - 3, PX, 3)
      ac.fillStyle = 'rgba(255,255,255,0.14)'
      ac.fillRect(x, y, PX, 2)

      // window
      const wx = x + 10
      const wy = y + 12
      const ww = PX - 20
      const wh = PX - 26
      ac.fillStyle = '#1d2a38'
      ac.fillRect(wx - 2, wy - 2, ww + 4, wh + 4)
      const g = ac.createLinearGradient(wx, wy, wx + ww, wy + wh)
      g.addColorStop(0, '#46627d')
      g.addColorStop(1, '#1f3042')
      ac.fillStyle = g
      ac.fillRect(wx, wy, ww, wh)
      ac.fillStyle = '#1d2a38'
      ac.fillRect(wx + ww / 2 - 1, wy, 2, wh)

      // curtains on some windows
      if (rand() < 0.2) {
        ac.fillStyle = 'rgba(200,210,220,0.55)'
        ac.fillRect(wx, wy, ww, wh * 0.45)
      }

      // lit at night
      if (rand() < 0.4) {
        ec.fillStyle = lights[Math.floor(rand() * lights.length)]
        ec.fillRect(wx, wy, ww, wh)
        ec.fillStyle = '#000'
        ec.fillRect(wx + ww / 2 - 1, wy, 2, wh)
      }
    }
  }
  return { albedo: toTexture(a), emissive: toTexture(e) }
}

// One tile = one road crossing + four block corners. Tiles seamlessly.
export function makeGroundTexture() {
  const S = 1024
  const s = S / CELL
  const m = (v) => v * s
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  const mid = CELL / 2
  const hw = ROAD_W / 2
  const rand = mulberry32(5)

  // sidewalks / plaza
  g.fillStyle = '#9b988f'
  g.fillRect(0, 0, S, S)

  // building pads (wrapped so they tile)
  g.fillStyle = '#85827b'
  const padOff = hw + SIDEWALK_W
  const padSize = CELL - ROAD_W - 2 * SIDEWALK_W
  for (const dx of [-CELL, 0]) {
    for (const dy of [-CELL, 0]) {
      g.fillRect(m(mid + padOff + dx), m(mid + padOff + dy), m(padSize), m(padSize))
    }
  }

  // asphalt
  g.fillStyle = '#2e3034'
  g.fillRect(m(mid - hw), 0, m(ROAD_W), S)
  g.fillRect(0, m(mid - hw), S, m(ROAD_W))

  // curbs (not through the intersection)
  g.fillStyle = '#bdbab1'
  const cw = m(0.35)
  for (const sx of [mid - hw - 0.35, mid + hw]) {
    g.fillRect(m(sx), 0, cw, m(mid - hw))
    g.fillRect(m(sx), m(mid + hw), cw, S - m(mid + hw))
    g.fillRect(0, m(sx), m(mid - hw), cw)
    g.fillRect(m(mid + hw), m(sx), S - m(mid + hw), cw)
  }

  // yellow centre dashes (period 8 m divides the tile, so it tiles cleanly)
  g.fillStyle = '#d9b830'
  for (let y = 0; y < CELL; y += 8) {
    if (Math.abs(y + 1.5 - mid) < hw + 2) continue
    g.fillRect(m(mid - 0.12), m(y), m(0.24), m(3))
    g.fillRect(m(y), m(mid - 0.12), m(3), m(0.24))
  }

  // crosswalks on all four arms
  g.fillStyle = '#e6e4de'
  const cwIn = 0.5 * WORLD_SCALE // gap between the crossing and the crosswalk
  const cwLen = 3 * WORLD_SCALE // crosswalk width (along the road)
  for (let off = -hw + 0.5; off <= hw - 0.5 + 1e-6; off += WORLD_SCALE) {
    g.fillRect(m(mid + off - 0.25), m(mid - hw - cwIn - cwLen), m(0.5), m(cwLen))
    g.fillRect(m(mid + off - 0.25), m(mid + hw + cwIn), m(0.5), m(cwLen))
    g.fillRect(m(mid - hw - cwIn - cwLen), m(mid + off - 0.25), m(cwLen), m(0.5))
    g.fillRect(m(mid + hw + cwIn), m(mid + off - 0.25), m(cwLen), m(0.5))
  }

  // speckle noise so it doesn't look flat
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.04)'
    g.fillRect(rand() * S, rand() * S, 2 + rand() * 3, 2 + rand() * 3)
  }

  return toTexture(c, GRID)
}

// Soft warm light pool under streetlights
export function makeGlowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,214,150,1)')
  grad.addColorStop(0.35, 'rgba(255,190,110,0.35)')
  grad.addColorStop(1, 'rgba(255,170,80,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}