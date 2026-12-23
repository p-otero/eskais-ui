const lowSplitHz = 250
const highSplitHz = 2500

const meterSize = 1024

/** Every AudioParam a channel strip moves, by what it does. */
type StripParams = {
  needle: AudioParam
  trim: AudioParam
  low: AudioParam
  mid: AudioParam
  hi: AudioParam
  lowPass: AudioParam
  highPass: AudioParam
  cue: AudioParam
  fader: AudioParam
  side: AudioParam
}

type Strip = {
  /** Where a deck's record plays into. */
  input: AudioNode
  params: StripParams
  /** The level before the fader, as a channel meter reads it. */
  meter: AnalyserNode
  dispose: () => void
}

// Spec: a lowpass or highpass Q is in dB in Web Audio; -3.0103 dB is the Butterworth 1/√2, so two in series make a
// Linkwitz-Riley crossover whose bands sum flat.
const butterworthQ = -3.0103

function filter(context: BaseAudioContext, type: BiquadFilterType, frequency: number, q = butterworthQ) {
  const node = context.createBiquadFilter()
  node.type = type
  node.frequency.value = frequency
  node.Q.value = q
  return node
}

function chain(...nodes: AudioNode[]) {
  for (let index = 1; index < nodes.length; index++) nodes[index - 1]?.connect(nodes[index]!)
  return nodes
}

function analyser(context: BaseAudioContext) {
  const node = context.createAnalyser()
  node.fftSize = meterSize
  node.smoothingTimeConstant = 0
  return node
}

/**
 * A channel strip: needle, trim, a three-band isolator of 24 dB/octave crossovers (Linkwitz-Riley, each band's gain
 * at 0 a true kill), the one-knob filter, then a pre-fader cue send and the fader into its crossfader side.
 */
function createStrip(context: BaseAudioContext, masterBus: AudioNode, cueBus: AudioNode): Strip {
  const needle = context.createGain()
  const trim = context.createGain()
  const low = context.createGain()
  const mid = context.createGain()
  const hi = context.createGain()
  const sum = context.createGain()
  const lowPass = filter(context, "lowpass", 20000, 0.9)
  const highPass = filter(context, "highpass", 20, 0.9)
  const cue = context.createGain()
  const fader = context.createGain()
  const side = context.createGain()
  const meter = analyser(context)
  cue.gain.value = 0
  fader.gain.value = 0
  needle.gain.value = 0

  const nodes = [
    ...chain(needle, trim),
    ...chain(trim, filter(context, "lowpass", lowSplitHz), filter(context, "lowpass", lowSplitHz), low, sum),
    ...chain(
      trim,
      filter(context, "highpass", lowSplitHz),
      filter(context, "highpass", lowSplitHz),
      filter(context, "lowpass", highSplitHz),
      filter(context, "lowpass", highSplitHz),
      mid,
      sum,
    ),
    ...chain(trim, filter(context, "highpass", highSplitHz), filter(context, "highpass", highSplitHz), hi, sum),
    ...chain(sum, lowPass, highPass, fader, side, masterBus),
    ...chain(highPass, cue, cueBus),
    ...chain(highPass, meter),
  ]

  return {
    input: needle,
    meter,
    params: {
      needle: needle.gain,
      trim: trim.gain,
      low: low.gain,
      mid: mid.gain,
      hi: hi.gain,
      lowPass: lowPass.frequency,
      highPass: highPass.frequency,
      cue: cue.gain,
      fader: fader.gain,
      side: side.gain,
    },
    dispose() {
      for (const node of new Set(nodes)) node.disconnect()
    },
  }
}

/** Where the phones listen: nowhere, the right channel of the main output (left is the master), or a device. */
export const PhonesRoute = { none: "none", split: "split", device: "device" } as const
export type PhonesRoute = (typeof PhonesRoute)[keyof typeof PhonesRoute]
type PhonesOutput =
  | { kind: typeof PhonesRoute.none }
  | { kind: typeof PhonesRoute.split }
  | { kind: typeof PhonesRoute.device; id: string }

type Output = {
  masterBus: AudioNode
  cueBus: AudioNode
  params: { master: AudioParam; phones: AudioParam; phonesCue: AudioParam; phonesMaster: AudioParam }
  meters: readonly [AnalyserNode, AnalyserNode]
  /** The master after its limiter, for reading its spectrum. */
  spectrum: AnalyserNode
  /** How much the limiter takes off the master now, in dB (0 or below). */
  reduction: () => number
  route: (phones: PhonesOutput) => Promise<void>
  tap: () => { stream: MediaStream; close: () => void }
  dispose: () => void
}

function guard(context: BaseAudioContext) {
  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = -2
  limiter.knee.value = 0
  limiter.ratio.value = 20
  limiter.attack.value = 0.001
  limiter.release.value = 0.15
  return limiter
}

/**
 * The master (with a limiter that only catches overs and a meter per side) and the phones, which blend the cue with the master.
 * In split mode the main output carries the master in mono on the left and the phones on the right, for a splitter
 * cable; with a device, the phones play on that output where the browser can choose one.
 */
function createOutput(context: AudioContext): Output {
  const masterBus = context.createGain()
  const cueBus = context.createGain()
  const master = context.createGain()
  const limiter = guard(context)
  const split = context.createChannelSplitter(2)
  const left = analyser(context)
  const right = analyser(context)
  const spectrum = context.createAnalyser()
  spectrum.fftSize = 2048
  spectrum.smoothingTimeConstant = 0.6
  const phonesCue = context.createGain()
  const phonesMaster = context.createGain()
  const phonesSum = context.createGain()
  const phones = guard(context)
  const masterMono = context.createGain()
  masterMono.channelCount = 1
  masterMono.channelCountMode = "explicit"
  const phonesMono = context.createGain()
  phonesMono.channelCount = 1
  phonesMono.channelCountMode = "explicit"
  const merger = context.createChannelMerger(2)
  let device: { element: HTMLAudioElement; stream: MediaStreamAudioDestinationNode } | null = null
  let routed: PhonesRoute = PhonesRoute.none

  chain(masterBus, master, limiter)
  limiter.connect(split)
  split.connect(left, 0)
  split.connect(right, 1)
  limiter.connect(spectrum)
  chain(cueBus, phonesCue, phonesSum, phones)
  chain(master, phonesMaster, phonesSum)
  limiter.connect(context.destination)

  const unroute = () => {
    if (routed === PhonesRoute.split) {
      limiter.disconnect(masterMono)
      phones.disconnect(phonesMono)
      for (const node of [masterMono, phonesMono, merger]) node.disconnect()
    } else limiter.disconnect(context.destination)
    if (device) {
      phones.disconnect(device.stream)
      device.element.pause()
      device.element.srcObject = null
      device.stream.disconnect()
      device = null
    }
  }

  return {
    masterBus,
    cueBus,
    params: { master: master.gain, phones: phonesSum.gain, phonesCue: phonesCue.gain, phonesMaster: phonesMaster.gain },
    meters: [left, right],
    spectrum,
    reduction: () => limiter.reduction,
    async route(output) {
      unroute()
      routed = output.kind
      if (output.kind === PhonesRoute.split) {
        chain(limiter, masterMono)
        masterMono.connect(merger, 0, 0)
        chain(phones, phonesMono)
        phonesMono.connect(merger, 0, 1)
        merger.connect(context.destination)
        return
      }
      limiter.connect(context.destination)
      if (output.kind === PhonesRoute.none) return
      const stream = context.createMediaStreamDestination()
      phones.connect(stream)
      const element = new Audio()
      element.srcObject = stream.stream
      device = { element, stream }
      // Workaround: Safari has no setSinkId, so the phones play on the default output there.
      if ("setSinkId" in element) await element.setSinkId(output.id)
      await element.play()
    },
    tap() {
      const destination = context.createMediaStreamDestination()
      limiter.connect(destination)
      return {
        stream: destination.stream,
        close: () => {
          limiter.disconnect(destination)
        },
      }
    },
    dispose() {
      unroute()
      for (const node of [masterBus, cueBus, master, limiter, split, phonesCue, phonesMaster, phonesSum, phones])
        node.disconnect()
    },
  }
}

/** The loudest sample in an analyser's last block, 0 to 1 full scale. */
function peakOf(meter: AnalyserNode, buffer: Float32Array<ArrayBuffer>) {
  meter.getFloatTimeDomainData(buffer)
  let peak = 0
  for (const sample of buffer) peak = Math.max(peak, Math.abs(sample))
  return peak
}

export { createOutput, createStrip, meterSize, peakOf }
export type { Output, PhonesOutput, Strip, StripParams }
