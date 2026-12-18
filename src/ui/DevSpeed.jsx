import { useEffect, useState } from 'react'
import { dev } from '../systems/devTools'

const MIN = 1
const MAX = 25

export default function DevSpeed() {
  const [v, setV] = useState(dev.speedMul)

  const set = (n) => {
    const c = Math.min(MAX, Math.max(MIN, Math.round(n * 2) / 2))
    dev.speedMul = c
    setV(c)
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'BracketRight') set(dev.speedMul + 1)
      if (e.code === 'BracketLeft') set(dev.speedMul - 1)
    }
    // Mouse wheel works while the mouse is locked (when you can't drag the slider)
    const onWheel = (e) => {
      if (document.pointerLockElement) set(dev.speedMul + (e.deltaY < 0 ? 1 : -1))
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', onWheel)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', onWheel)
    }
  }, [])

  return (
    <div className="pointer-events-auto absolute left-1/2 top-3 z-30 flex min-h-[44px] -translate-x-1/2 items-center gap-3 rounded-full border border-white/30 bg-black/35 px-4 text-white backdrop-blur-sm">
      <span className="text-[10px] tracking-[0.25em] text-amber-200">SPEED</span>
      <input
        type="range"
        min={MIN}
        max={MAX}
        step={0.5}
        value={v}
        onChange={(e) => set(parseFloat(e.target.value))}
        onPointerUp={(e) => e.currentTarget.blur()}
        className="h-2 w-28 accent-amber-300 sm:w-44"
      />
      <span className="w-10 text-right text-sm tabular-nums">×{v}</span>
      <span className="hidden text-[10px] tracking-widest text-white/60 md:inline">[ ] or wheel</span>
    </div>
  )
}