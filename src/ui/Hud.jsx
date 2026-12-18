import { useEffect, useRef, useState } from 'react'
import { input, isTouch, addLook } from '../systems/input'
import { sky } from '../systems/skyState'

const RADIUS = 52

function formatTime(t) {
  const h = String(Math.floor(t)).padStart(2, '0')
  const m = String(Math.floor((t % 1) * 60)).padStart(2, '0')
  return `${h}:${m}`
}

function phaseLabel(t) {
  if (t < 5 || t >= 21) return 'NIGHT'
  if (t < 7.5) return 'DAWN'
  if (t < 16.5) return 'DAYTIME'
  if (t < 19) return 'GOLDEN HOUR'
  return 'DUSK'
}

function Clock() {
  const [t, setT] = useState(sky.time)

  useEffect(() => {
    const id = setInterval(() => setT(sky.time), 500)
    return () => clearInterval(id)
  }, [])

  return (
    <button
      className="pointer-events-auto absolute right-4 top-4 z-30 flex min-h-[44px] min-w-[44px] flex-col items-end px-3 py-1 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
      onClick={() => {
        sky.time = (sky.time + 1) % 24
        setT(sky.time)
      }}
    >
      <span className="text-2xl font-light tracking-[0.2em]">{formatTime(t)}</span>
      <span className="text-[10px] tracking-[0.3em] text-amber-200">{phaseLabel(t)}</span>
    </button>
  )
}

function Joystick() {
  const [knob, setKnob] = useState({ x: 0, y: 0 })
  const base = useRef()
  const active = useRef(null)

  const update = (e) => {
    const r = base.current.getBoundingClientRect()
    let dx = e.clientX - (r.left + r.width / 2)
    let dy = e.clientY - (r.top + r.height / 2)
    const len = Math.hypot(dx, dy)
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS
      dy = (dy / len) * RADIUS
    }
    setKnob({ x: dx, y: dy })
    input.move.x = dx / RADIUS
    input.move.y = -dy / RADIUS
  }

  const end = () => {
    active.current = null
    setKnob({ x: 0, y: 0 })
    input.move.x = 0
    input.move.y = 0
  }

  return (
    <div
      ref={base}
      className="absolute bottom-8 left-6 z-20 h-32 w-32 rounded-full border border-white/40 bg-white/10 backdrop-blur-sm"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        active.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        update(e)
      }}
      onPointerMove={(e) => active.current === e.pointerId && update(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div
        className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-white/70 shadow-lg"
        style={{
          transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
        }}
      />
    </div>
  )
}

function ActionButton({ label, onDown, onUp, className }) {
  return (
    <button
      className={`z-20 h-16 min-h-[44px] w-16 min-w-[44px] rounded-full border border-white/40 bg-white/15 text-sm font-semibold tracking-wide text-white backdrop-blur-sm active:bg-white/40 ${className}`}
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        onDown()
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {label}
    </button>
  )
}

function LookArea() {
  const last = useRef(null)
  return (
    <div
      className="absolute right-0 top-0 z-10 h-full w-1/2"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        last.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const l = last.current
        if (!l || l.id !== e.pointerId) return
        addLook(e.clientX - l.x, e.clientY - l.y, 0.005)
        l.x = e.clientX
        l.y = e.clientY
      }}
      onPointerUp={() => (last.current = null)}
      onPointerCancel={() => (last.current = null)}
    />
  )
}

export default function Hud() {
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    const f = () => setLocked(!!document.pointerLockElement)
    document.addEventListener('pointerlockchange', f)
    return () => document.removeEventListener('pointerlockchange', f)
  }, [])

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <div className="absolute left-5 top-5 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]">
        <div className="text-2xl font-light tracking-[0.35em]">AURELIA</div>
      </div>

      <Clock />

      {!isTouch && !locked && (
        <div className="absolute inset-x-0 bottom-16 text-center text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
          <div className="text-lg tracking-widest">CLICK TO PLAY</div>
          <div className="mt-2 text-xs tracking-wider text-amber-100">
            WASD move · SHIFT run · SPACE jump · T skip an hour · MOUSE look · ESC release
          </div>
        </div>
      )}

      {isTouch && (
        <div className="pointer-events-auto">
          <LookArea />
          <Joystick />
          <ActionButton
            label="JUMP"
            className="absolute bottom-10 right-6"
            onDown={() => (input.jump = true)}
            onUp={() => (input.jump = false)}
          />
          <ActionButton
            label="RUN"
            className="absolute bottom-32 right-6"
            onDown={() => (input.run = true)}
            onUp={() => (input.run = false)}
          />
        </div>
      )}
    </div>
  )
}