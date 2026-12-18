import { loadSaved } from './saveState'

const saved = loadSaved()

export const dev = {
  speedMul: Number.isFinite(saved?.speed) ? saved.speed : 1,
}