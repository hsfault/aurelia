export const input = {
  move: { x: 0, y: 0 }, // joystick: x right, y forward
  keys: {},
  run: false,
  jump: false,
  yaw: 0,
  pitch: 0.35,
  lastLook: 0, // time (ms) of the last mouse/touch look, so the driving camera knows when to recentre
}

export const isTouch =
  typeof window !== 'undefined' &&
  ('ontouchstart' in window || navigator.maxTouchPoints > 0)

export function getMove() {
  const k = input.keys
  const kx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0)
  const ky = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0)
  let x = kx + input.move.x
  let y = ky + input.move.y
  const len = Math.hypot(x, y)
  if (len > 1) {
    x /= len
    y /= len
  }
  return { x, y }
}

export function addLook(dx, dy, sens) {
  input.lastLook = performance.now()
  input.yaw -= dx * sens
  input.pitch += dy * sens
  input.pitch = Math.min(1.2, Math.max(0.05, input.pitch))
}

export function installInputListeners() {
  const down = (e) => {
    input.keys[e.code] = true
  }
  const up = (e) => {
    input.keys[e.code] = false
  }
  const mouse = (e) => {
    if (document.pointerLockElement) addLook(e.movementX, e.movementY, 0.0025)
  }
  const click = (e) => {
    if (!isTouch && e.target.tagName === 'CANVAS') e.target.requestPointerLock()
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  document.addEventListener('mousemove', mouse)
  document.addEventListener('click', click)
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    document.removeEventListener('mousemove', mouse)
    document.removeEventListener('click', click)
  }
}