import { clamp } from "@/components/ui/dj-booth-view"

/** How a fader's travel maps to level: `gentle` rises slowly, `sharp` reaches full level early, as for scratching. */
export const FaderCurve = { gentle: "gentle", sharp: "sharp" } as const
export type FaderCurve = (typeof FaderCurve)[keyof typeof FaderCurve]

/** How the crossfader blends the two sides: `blend` keeps the power steady across, `cut` opens each side at once. */
export const CrossfaderCurve = { blend: "blend", cut: "cut" } as const
export type CrossfaderCurve = (typeof CrossfaderCurve)[keyof typeof CrossfaderCurve]

const decibels = (db: number) => 10 ** (db / 20)

/** Trim: -12 dB to +12 dB, 0 dB centred. */
const trimGain = (value: number) => decibels((clamp(value) - 0.5) * 24)

/** An EQ band: silent at the bottom (a full kill), unity centred, +6 dB at the top. */
function bandGain(value: number) {
  const knob = clamp(value)
  if (knob >= 0.5) return decibels((knob - 0.5) * 12)
  return (knob / 0.5) ** 2
}

const filterDeadZone = 0.03
const lowestCut = 60
const highestCut = 20000
const highestHighPass = 9000
const lowestHighPass = 20
// Spec: a low-pass at or above Nyquist and a high-pass at 0 Hz are exact pass-throughs, so the centred filter
// colours nothing.
const openLowPass = 24000
const openHighPass = 0

/** The one-knob filter: centred it's open, left closes a low-pass down to 60 Hz, right raises a high-pass to 9 kHz. */
function filterCutoffs(value: number) {
  const knob = clamp(value)
  if (knob < 0.5 - filterDeadZone) {
    const depth = (0.5 - filterDeadZone - knob) / (0.5 - filterDeadZone)
    return { lowPass: highestCut * (lowestCut / highestCut) ** depth, highPass: openHighPass }
  }
  if (knob > 0.5 + filterDeadZone) {
    const depth = (knob - 0.5 - filterDeadZone) / (0.5 - filterDeadZone)
    return { lowPass: openLowPass, highPass: lowestHighPass * (highestHighPass / lowestHighPass) ** depth }
  }
  return { lowPass: openLowPass, highPass: openHighPass }
}

function faderGain(value: number, curve: FaderCurve = FaderCurve.gentle) {
  const travel = clamp(value)
  return curve === FaderCurve.sharp ? Math.min(1, travel * 4) : travel ** 2
}

/** Each side's level for a crossfader position, 0 all left to 1 all right. */
function crossfaderGains(value: number, curve: CrossfaderCurve = CrossfaderCurve.blend): readonly [number, number] {
  const position = clamp(value)
  if (curve === CrossfaderCurve.cut) return [position < 0.97 ? 1 : 0, position > 0.03 ? 1 : 0]
  return [Math.cos((position * Math.PI) / 2), Math.sin((position * Math.PI) / 2)]
}

/** Master and phones: an audio taper from silence to unity at 0.7 (-18 dB halfway there), then up to +3 dB. */
function outputGain(value: number) {
  const knob = clamp(value)
  return knob > 0.7 ? decibels((knob - 0.7) * 10) : (knob / 0.7) ** 3
}

/** How much of the cue and of the master the phones hear: 0 all cue, 1 all master. */
const cueBlend = (value: number): readonly [number, number] => [
  Math.cos((clamp(value) * Math.PI) / 2),
  Math.sin((clamp(value) * Math.PI) / 2),
]

/**
 * A meter's lit share for a peak sample (0 to 1 full scale): dark at -42 dBFS, three quarters at -6 dBFS (the nominal
 * level, where the amber LEDs start) and full at 0 dBFS, the red clip LED.
 */
function meterLevel(peak: number) {
  if (peak <= 0) return 0
  const level = 20 * Math.log10(peak)
  return clamp(level >= -6 ? 0.75 + ((level + 6) / 6) * 0.25 : ((level + 42) / 36) * 0.75)
}

/** The pitch fader's speed: ±`range` (0.08 is ±8 %) at its ends. */
const pitchRate = (value: number, range: number) => 1 + clamp(value, -1, 1) * range

export {
  bandGain,
  crossfaderGains,
  cueBlend,
  decibels,
  faderGain,
  filterCutoffs,
  meterLevel,
  outputGain,
  pitchRate,
  trimGain,
}
