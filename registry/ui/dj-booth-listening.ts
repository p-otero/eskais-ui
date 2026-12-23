import { peakOf, type Output } from "@/components/ui/dj-booth-graph"

const lowBandHz = 150
const highBandHz = 2500

/** The master as it sounds now: its peak and each band's level in dBFS, and how much the limiter takes off. */
type Listening = { peak: number; low: number; mid: number; high: number; limiting: number }

const decibels = (power: number) => (power > 1e-12 ? Math.round(10 * Math.log10(power) * 10) / 10 : -120)

function listenTo(output: Output, bins: Float32Array<ArrayBuffer>, block: Float32Array<ArrayBuffer>): Listening {
  const { spectrum } = output
  spectrum.getFloatFrequencyData(bins)
  const hzPerBin = spectrum.context.sampleRate / spectrum.fftSize
  const bands = { low: 0, mid: 0, high: 0 }
  for (let index = 1; index < bins.length; index += 1) {
    const hz = index * hzPerBin
    const power = 10 ** (bins[index]! / 10)
    if (hz < lowBandHz) bands.low += power
    else if (hz < highBandHz) bands.mid += power
    else bands.high += power
  }
  const peak = Math.max(peakOf(output.meters[0], block), peakOf(output.meters[1], block))
  return {
    peak: decibels(peak * peak),
    low: decibels(bands.low),
    mid: decibels(bands.mid),
    high: decibels(bands.high),
    limiting: Math.round(output.reduction() * 10) / 10,
  }
}

export { listenTo }
export type { Listening }
