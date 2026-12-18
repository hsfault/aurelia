import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export function paint(g, color) {
  const c = new THREE.Color(color)
  const n = g.attributes.position.count
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r
    a[i * 3 + 1] = c.g
    a[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}

// Points every UV at one plain texel (so non-face parts don't show the face texture)
export function flatUV(g, u = 0.9, v = 0.1) {
  const a = g.attributes.uv
  for (let i = 0; i < a.count; i++) a.setXY(i, u, v)
  return g
}

// Ellipsoid: radii, position, colour, [segments], [rotX, rotY, rotZ]
export function ell(rx, ry, rz, x = 0, y = 0, z = 0, color = '#ffffff', seg = [10, 8], rot = [0, 0, 0]) {
  const g = new THREE.SphereGeometry(1, seg[0], seg[1])
  g.scale(rx, ry, rz)
  if (rot[0]) g.rotateX(rot[0])
  if (rot[1]) g.rotateY(rot[1])
  if (rot[2]) g.rotateZ(rot[2])
  g.translate(x, y, z)
  return paint(g, color)
}

export function cyl(r1, r2, h, x, y, z, color = '#ffffff', rot = [0, 0, 0], seg = 6) {
  const g = new THREE.CylinderGeometry(r1, r2, h, seg)
  if (rot[0]) g.rotateX(rot[0])
  if (rot[1]) g.rotateY(rot[1])
  if (rot[2]) g.rotateZ(rot[2])
  g.translate(x, y, z)
  return paint(g, color)
}

export function cone(r, h, x, y, z, color = '#ffffff', rot = [0, 0, 0], seg = 6) {
  const g = new THREE.ConeGeometry(r, h, seg)
  if (rot[0]) g.rotateX(rot[0])
  if (rot[1]) g.rotateY(rot[1])
  if (rot[2]) g.rotateZ(rot[2])
  g.translate(x, y, z)
  return paint(g, color)
}

export const merge = (list) => mergeGeometries(list)