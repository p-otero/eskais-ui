/**
 * A record's waveform for drawing, finer than its map: the peak of each band in every sixteenth of a beat, from 0 to
 * 255 against the band's loudest moment. Slot `i` covers `start + i * slotSeconds`. It only draws: agents read the map.
 */
type TrackWave = {
  start: number
  slotSeconds: number
  low: Uint8Array
  mid: Uint8Array
  high: Uint8Array
}

/** Band energies per analysis frame, each a sum of squares over `hop` samples. */
type WaveFrames = { hop: number; low: Float64Array; mid: Float64Array; high: Float64Array }

const slotsPerBeat = 16
const ceilingShare = 0.998

function ceilingOf(peaks: Float64Array) {
  if (peaks.length === 0) return 0
  const sorted = peaks.toSorted()
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ceilingShare))]!
}

function quantised(peaks: Float64Array) {
  const ceiling = ceilingOf(peaks)
  const out = new Uint8Array(peaks.length)
  if (ceiling <= 0) return out
  for (let slot = 0; slot < peaks.length; slot++) out[slot] = Math.min(255, Math.round((peaks[slot]! / ceiling) * 255))
  return out
}

/** Reads a `TrackWave` from a map's analysis frames, on the record's beat grid. */
function readWave(
  frames: WaveFrames,
  sampleRate: number,
  duration: number,
  grid: { bpm: number; firstBeat: number },
): TrackWave {
  const slotSeconds = 60 / grid.bpm / slotsPerBeat
  const start = Math.max(0, grid.firstBeat) % slotSeconds
  const count = Math.max(0, Math.floor((duration - start) / slotSeconds))
  const peaks = { low: new Float64Array(count), mid: new Float64Array(count), high: new Float64Array(count) }
  const frameSeconds = frames.hop / sampleRate
  for (let frame = 0; frame < frames.low.length; frame++) {
    const slot = Math.floor(((frame + 0.5) * frameSeconds - start) / slotSeconds)
    if (slot < 0 || slot >= count) continue
    for (const band of ["low", "mid", "high"] as const) {
      const level = Math.sqrt(frames[band][frame]! / frames.hop)
      if (level > peaks[band][slot]!) peaks[band][slot] = level
    }
  }
  return {
    start,
    slotSeconds,
    low: quantised(peaks.low),
    mid: quantised(peaks.mid),
    high: quantised(peaks.high),
  }
}

export { readWave, slotsPerBeat }
export type { TrackWave, WaveFrames }
