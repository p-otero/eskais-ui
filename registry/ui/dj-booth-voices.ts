/** A sheet of sounds drawn once in an OfflineAudioContext, read back by where each one lies. */
type Sheet = { context: OfflineAudioContext; noise: AudioBuffer; cursor: number; rate: number }

/** Where a sound lies on the sheet, in samples, and which buses it feeds. */
type Sound = { from: number; length: number; wet: boolean; ducked: boolean; roomy: boolean }

/** How a record's kick sounds: the transient's band and how long the body rings. */
type KickCharacter = { click: number; decay: number }

const sheetSeconds = 48
const gapSeconds = 0.05

const frequency = (note: number) => 440 * 2 ** ((note - 69) / 12)

function random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

function createSheet(rate: number): Sheet {
  const noise = new AudioBuffer({ length: rate, sampleRate: rate })
  const data = noise.getChannelData(0)
  const next = random(7)
  for (let index = 0; index < data.length; index++) data[index] = next() * 2 - 1
  return { context: new OfflineAudioContext(2, sheetSeconds * rate, rate), noise, cursor: 0, rate }
}

function place(sheet: Sheet, seconds: number, { wet = false, ducked = false, roomy = false } = {}) {
  const at = sheet.cursor
  sheet.cursor += seconds + gapSeconds
  return { at, from: Math.round(at * sheet.rate), length: Math.round(seconds * sheet.rate), wet, ducked, roomy }
}

function decay(context: BaseAudioContext, at: number, peak: number, seconds: number) {
  const gain = context.createGain()
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(peak, at + 0.001)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
  return gain
}

function noiseFrom(sheet: Sheet, at: number, until: number, offset: number) {
  const source = sheet.context.createBufferSource()
  source.buffer = sheet.noise
  source.start(at, offset % 0.5)
  source.stop(until)
  return source
}

function band(context: BaseAudioContext, type: BiquadFilterType, cutoff: number, q?: number) {
  const node = context.createBiquadFilter()
  node.type = type
  node.frequency.value = cutoff
  if (q !== undefined) node.Q.value = q
  return node
}

function kickTuning(root: number) {
  let tuned = frequency(root)
  while (tuned > 60) tuned /= 2
  return tuned
}

function kick(sheet: Sheet, root: number, { click, decay: ring }: KickCharacter) {
  const { context } = sheet
  const sound = place(sheet, ring + 0.02)
  const body = context.createOscillator()
  body.frequency.setValueAtTime(160, sound.at)
  body.frequency.exponentialRampToValueAtTime(75, sound.at + 0.025)
  body.frequency.exponentialRampToValueAtTime(kickTuning(root), sound.at + 0.085)
  const level = context.createGain()
  level.gain.setValueAtTime(0, sound.at)
  level.gain.linearRampToValueAtTime(0.95, sound.at + 0.002)
  level.gain.exponentialRampToValueAtTime(0.24, sound.at + 0.14)
  level.gain.exponentialRampToValueAtTime(0.0005, sound.at + ring)
  body.connect(level).connect(context.destination)
  body.start(sound.at)
  body.stop(sound.at + ring + 0.02)
  noiseFrom(sheet, sound.at, sound.at + 0.01, sound.at * 3.1)
    .connect(band(context, "bandpass", click, 0.9))
    .connect(decay(context, sound.at, 0.32, 0.005))
    .connect(context.destination)
  return sound
}

const metalPartials = [205.3, 304.4, 369.6, 522.7, 540, 800]

/** A hat: six square partials at inharmonic ratios and a breath of noise, high-passed, panned a little. */
function hat(sheet: Sheet, peak: number, ring: number, variant: number, pan: number) {
  const { context } = sheet
  const sound = place(sheet, ring + 0.02, { roomy: true })
  const tilt = 1 + (variant - 4) * 0.012
  const panner = new StereoPannerNode(context, { pan })
  const level = decay(context, sound.at, peak, ring)
  level.connect(panner).connect(context.destination)
  const metal = band(context, "bandpass", 10000 * tilt, 0.8)
  metal.connect(band(context, "highpass", 7000 * tilt)).connect(level)
  const partials = context.createGain()
  partials.gain.value = 0.18
  partials.connect(metal)
  for (const partial of metalPartials) {
    const oscillator = new OscillatorNode(context, { type: "square", frequency: partial * tilt })
    oscillator.connect(partials)
    oscillator.start(sound.at)
    oscillator.stop(sound.at + ring + 0.02)
  }
  const air = context.createGain()
  air.gain.value = 0.6
  noiseFrom(sheet, sound.at, sound.at + ring + 0.02, sound.at * 7.31 + variant * 0.07)
    .connect(band(context, "highpass", 8000 * tilt))
    .connect(air)
    .connect(level)
  return sound
}

/** A clap: three quick bursts and a short diffuse tail of band-passed noise. */
function clap(sheet: Sheet, peak: number, variant: number) {
  const { context } = sheet
  const sound = place(sheet, 0.22, { roomy: true })
  const shape = band(context, "bandpass", 1300 + variant * 60, 1.4)
  shape.connect(context.destination)
  for (const [index, offset] of [0, 0.011 + variant * 0.0008, 0.023 + variant * 0.0011].entries()) {
    const at = sound.at + offset
    noiseFrom(sheet, at, at + 0.012, at * 5.7 + index * 0.11)
      .connect(decay(context, at, peak, 0.012))
      .connect(shape)
  }
  const tailAt = sound.at + 0.03
  noiseFrom(sheet, tailAt, sound.at + 0.22, tailAt * 2.3)
    .connect(decay(context, tailAt, peak * 0.35, 0.17))
    .connect(shape)
  return sound
}

/** A bass note: a sine fundamental that starts at phase zero, and a quieter filtered saw for its edge. */
function bassNote(sheet: Sheet, note: number, peak: number) {
  const { context } = sheet
  const hold = 0.09
  const release = 0.065
  const sound = place(sheet, hold + release + 0.01, { ducked: true })
  const level = context.createGain()
  level.gain.setValueAtTime(0, sound.at)
  level.gain.linearRampToValueAtTime(peak, sound.at + 0.004)
  level.gain.setValueAtTime(peak, sound.at + hold)
  level.gain.exponentialRampToValueAtTime(0.0005, sound.at + hold + release)
  level.connect(context.destination)
  const fundamental = new OscillatorNode(context, { type: "sine", frequency: frequency(note) })
  fundamental.connect(level)
  const edge = new OscillatorNode(context, { type: "sawtooth", frequency: frequency(note) })
  const edgeLevel = context.createGain()
  edgeLevel.gain.value = 0.3
  edge
    .connect(band(context, "lowpass", 620, 2))
    .connect(edgeLevel)
    .connect(level)
  for (const oscillator of [fundamental, edge]) {
    oscillator.start(sound.at)
    oscillator.stop(sound.at + hold + release + 0.01)
  }
  return sound
}

/**
 * A chord of saws: a voice in the centre and one detuned apart on each side for width, through a low-pass that closes after the
 * attack. `sustained` swells in and holds (a pad); otherwise it decays (a stab).
 */
function chord(
  sheet: Sheet,
  notes: readonly number[],
  length: number,
  cutoff: number,
  peak: number,
  { sustained = false, cents = 6, centre = 0.6 } = {},
) {
  const { context } = sheet
  const release = sustained ? 0.35 : 0
  const sound = place(sheet, length + release + 0.02, { wet: true, ducked: true })
  const merger = context.createChannelMerger(2)
  const shape = band(context, "lowpass", cutoff, 4)
  shape.frequency.setValueAtTime(cutoff * 3, sound.at)
  shape.frequency.exponentialRampToValueAtTime(cutoff, sound.at + Math.min(0.12, length))
  const level = context.createGain()
  level.gain.setValueAtTime(0, sound.at)
  if (sustained) {
    level.gain.linearRampToValueAtTime(peak, sound.at + 0.08)
    level.gain.linearRampToValueAtTime(peak * 0.6, sound.at + length)
    level.gain.exponentialRampToValueAtTime(0.0001, sound.at + length + release)
  } else {
    level.gain.linearRampToValueAtTime(peak, sound.at + 0.002)
    level.gain.exponentialRampToValueAtTime(0.0001, sound.at + length)
  }
  merger.connect(shape).connect(level).connect(context.destination)
  const voices: readonly { detune: number; level: number; sides: readonly (0 | 1)[] }[] = [
    { detune: 0, level: centre, sides: [0, 1] },
    { detune: -cents, level: 1 - centre, sides: [0] },
    { detune: cents, level: 1 - centre, sides: [1] },
  ]
  for (const voice of voices) {
    const voiceLevel = context.createGain()
    voiceLevel.gain.value = voice.level
    for (const side of voice.sides) voiceLevel.connect(merger, 0, side)
    for (const [index, note] of notes.entries()) {
      const oscillator = new OscillatorNode(context, {
        type: "sawtooth",
        frequency: frequency(note),
        detune: voice.detune + (index - 1.5) * 3,
      })
      oscillator.connect(voiceLevel)
      oscillator.start(sound.at)
      oscillator.stop(sound.at + length + release + 0.02)
    }
  }
  return sound
}

export { bassNote, chord, clap, createSheet, hat, kick, random }
export type { KickCharacter, Sheet, Sound }
