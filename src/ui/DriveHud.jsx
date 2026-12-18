import { useEffect, useState } from 'react'
import { drive } from '../systems/roadState'
import { toggleVehicle } from '../world/vehicleSim'
import { isTouch } from '../systems/input'

// Speed gauge: 270° arc
const R = 46
const ARC = 2 * Math.PI * R * 0.75
const GAUGE_MAX_KMH = 140

const LABEL = { car: 'DRIVE', bike: 'RIDE', moto: 'RIDE', exit: 'EXIT' }

const css = `
@keyframes dh-pulse { 0% { transform: scale(1); opacity: .75 } 100% { transform: scale(1.9); opacity: 0 } }
@keyframes dh-in { from { transform: translateY(14px); opacity: 0 } to { transform: none; opacity: 1 } }
@keyframes dh-sweep { from { stroke-dashoffset: ${ARC} } }
`

function KeyPrompt({ kind }) {
  const Tag = isTouch ? 'button' : 'div'
  return (
    <Tag
      onClick={isTouch ? toggleVehicle : undefined}
      className="pointer-events-auto absolute bottom-24 left-1/2 flex -translate-x-1/2 items-center gap-3"
      style={{ animation: 'dh-in .35s cubic-bezier(.2,.9,.3,1.2) both', touchAction: 'none' }}
    >
      <span className="relative flex h-11 w-11 items-center justify-center">
        <span
          className="absolute inset-0 rounded-xl border-2 border-amber-300"
          style={{ animation: 'dh-pulse 1.4s ease-out infinite' }}
        />
        <span className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-amber-200/80 bg-black/55 text-lg font-bold text-amber-200 shadow-[0_4px_14px_rgba(0,0,0,0.6)]">
          E
        </span>
      </span>
      <span className="text-sm font-semibold tracking-[0.4em] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
        {LABEL[kind]}
      </span>
    </Tag>
  )
}

function Gauge({ speed }) {
  const kmh = Math.round(Math.abs(speed) * 3.6)
  const frac = Math.min(1, kmh / GAUGE_MAX_KMH)
  const reverse = speed < -0.5
  return (
    <div
      className={`absolute h-36 w-36 ${isTouch ? "right-4 top-20" : "bottom-6 right-6"}`}
      style={{ animation: 'dh-in .4s ease-out both' }}
    >
      <svg viewBox="0 0 120 120" className="absolute inset-0 drop-shadow-[0_3px_10px_rgba(0,0,0,0.7)]">
        <defs>
          <linearGradient id="dh-grad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#7dd3fc" />
            <stop offset="0.6" stopColor="#fcd34d" />
            <stop offset="1" stopColor="#f87171" />
          </linearGradient>
          <radialGradient id="dh-back">
            <stop offset="0.55" stopColor="rgba(0,0,0,0.55)" />
            <stop offset="1" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
        </defs>
        <circle cx="60" cy="60" r="58" fill="url(#dh-back)" />
        <g transform="rotate(135 60 60)">
          <circle cx="60" cy="60" r={R} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="7"
            strokeDasharray={`${ARC} 999`} strokeLinecap="round" />
          <circle cx="60" cy="60" r={R} fill="none" stroke="url(#dh-grad)" strokeWidth="7"
            strokeDasharray={`${ARC} 999`} strokeLinecap="round"
            strokeDashoffset={ARC * (1 - frac)}
            style={{ transition: 'stroke-dashoffset .15s linear', animation: 'dh-sweep .6s ease-out' }} />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
        <span className="text-4xl font-light tabular-nums leading-none">{kmh}</span>
        <span className="mt-1 text-[10px] tracking-[0.35em] text-amber-200">{reverse ? 'REVERSE' : 'KM/H'}</span>
      </div>
    </div>
  )
}

export default function DriveHud() {
  const [st, setSt] = useState({ prompt: null, speed: 0, driving: false })

  useEffect(() => {
    const id = setInterval(() => {
      setSt((o) => {
        const n = { prompt: drive.prompt, speed: drive.speed, driving: drive.index >= 0 }
        return o.prompt === n.prompt && Math.abs(o.speed - n.speed) < 0.1 && o.driving === n.driving ? o : n
      })
    }, 100)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none">
      <style>{css}</style>
      {st.prompt && <KeyPrompt key={st.prompt} kind={st.prompt} />}
      {st.driving && <Gauge speed={st.speed} />}
    </div>
  )
}
