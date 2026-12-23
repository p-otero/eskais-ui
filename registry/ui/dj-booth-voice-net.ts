import { melBands, type Slices } from "@/components/ui/dj-booth-mel"
import { voiceModelClasses } from "@/components/ui/dj-booth-voice"

type Layer = {
  /** One row per output. */
  weights: Float64Array
  /** One per output. */
  bias: Float64Array
}

type BlockShape = {
  /** Channels between its two 1×1 convolutions. */
  wide: number
  kernel: 3 | 5
  outs: number
  /** Channels its squeeze-and-excitation narrows to, 0 without one. */
  squeeze: number
  stride: 1 | 2
}

type Block = BlockShape & {
  ins: number
  activate: Activation
  expand: Layer | null
  depthwise: Layer
  gate: { narrow: Layer; widen: Layer } | null
  project: Layer
}

type Activation = (cells: Float32Array, from: number, to: number) => void

type Plane = {
  /** `columns` of time, each `bands` × channels. */
  cells: Float32Array
  columns: number
  bands: number
}

/** The voice model: EfficientAT's mn04_as, a MobileNetV3 over a log-mel, cut to the classes the booth reads. */
type VoiceNet = { stem: Layer; blocks: Block[]; last: Layer; dense: Layer; classify: Layer }

const shape = (wide: number, kernel: 3 | 5, outs: number, squeeze: number, stride: 1 | 2): BlockShape => ({
  wide,
  kernel,
  outs,
  squeeze,
  stride,
})

const stemChannels = 8
const hardSwishFrom = 6
const blockShapes = [
  shape(8, 3, 8, 0, 1),
  shape(24, 3, 16, 0, 2),
  shape(32, 3, 16, 0, 1),
  shape(32, 5, 16, 8, 2),
  shape(48, 5, 16, 16, 1),
  shape(48, 5, 16, 16, 1),
  shape(96, 3, 32, 0, 2),
  shape(80, 3, 32, 0, 1),
  shape(72, 3, 32, 0, 1),
  shape(72, 3, 32, 0, 1),
  shape(192, 3, 48, 48, 1),
  shape(272, 3, 48, 72, 1),
  shape(272, 5, 64, 72, 2),
  shape(384, 5, 64, 96, 1),
  shape(384, 5, 64, 96, 1),
]
const lastChannels = 384
const denseChannels = 512
/** Columns of the log-mel each of its answers covers. */
const columnsPerAnswer = 32

const panel = 4
const sliceColumns = 32

// Perf: `y = (x + |x|) / 2` and hard swish from two absolute values have no branch to mispredict on noise-like signs.
const relu: Activation = (cells, from, to) => {
  for (let at = from; at < to; at++) {
    const x = cells[at]!
    cells[at] = (x + Math.abs(x)) * 0.5
  }
}

const twelfth = 1 / 12
const hardSwish: Activation = (cells, from, to) => {
  for (let at = from; at < to; at++) {
    const x = cells[at]!
    cells[at] = x * (Math.abs(x + 3) - Math.abs(x - 3) + 6) * twelfth
  }
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

function inPanelsOfFour(weights: Float64Array, outs: number, ins: number) {
  const packed = new Float64Array(Math.ceil(outs / panel) * panel * ins)
  for (let out = 0; out < outs; out++) {
    const lane = out % panel
    const start = (out - lane) * ins + lane
    for (let input = 0; input < ins; input++) packed[start + input * panel] = weights[out * ins + input]!
  }
  return packed
}

// Perf: a 1×1 convolution, three quarters of the network's work. Two pixels by four outputs keeps the eight sums in
// registers, and double-precision weights spare the engine a conversion per product: three times as fast as a plain
// loop over the outputs.
function mix(
  from: Float32Array,
  fromAt: number,
  layer: Layer,
  into: Float32Array,
  intoAt: number,
  pixels: number,
  ins: number,
  outs: number,
) {
  const { weights, bias } = layer
  for (let pixel = 0; pixel < pixels; pixel += 2) {
    const both = pixel + 1 < pixels ? 1 : 0
    const a = fromAt + pixel * ins
    const b = a + both * ins
    const intoA = intoAt + pixel * outs
    const intoB = intoA + both * outs
    for (let out = 0; out < outs; out += panel) {
      let a0 = bias[out]!
      let a1 = bias[out + 1]!
      let a2 = bias[out + 2]!
      let a3 = bias[out + 3]!
      let b0 = a0
      let b1 = a1
      let b2 = a2
      let b3 = a3
      let at = out * ins
      for (let input = 0; input < ins; input++) {
        const xa = from[a + input]!
        const xb = from[b + input]!
        const w0 = weights[at]!
        const w1 = weights[at + 1]!
        const w2 = weights[at + 2]!
        const w3 = weights[at + 3]!
        a0 += xa * w0
        a1 += xa * w1
        a2 += xa * w2
        a3 += xa * w3
        b0 += xb * w0
        b1 += xb * w1
        b2 += xb * w2
        b3 += xb * w3
        at += panel
      }
      into[intoA + out] = a0
      into[intoA + out + 1] = a1
      into[intoA + out + 2] = a2
      into[intoA + out + 3] = a3
      into[intoB + out] = b0
      into[intoB + out + 1] = b1
      into[intoB + out + 2] = b2
      into[intoB + out + 3] = b3
    }
  }
}

function depthwise3(
  oldestFirst: readonly Float32Array[],
  layer: Layer,
  into: Float32Array,
  at: number,
  plane: DepthPlane,
) {
  const { bands, stride, channels } = plane
  const { weights, bias } = layer
  const [a, b, c] = oldestFirst
  if (!a || !b || !c) return
  for (let band = 0; band < bands; band++) {
    const r0 = band * stride * channels
    const r1 = r0 + channels
    const r2 = r1 + channels
    const out = at + band * channels
    for (let channel = 0, w = 0; channel < channels; channel++, w += 9) {
      into[out + channel] =
        bias[channel]! +
        a[r0 + channel]! * weights[w]! +
        b[r0 + channel]! * weights[w + 1]! +
        c[r0 + channel]! * weights[w + 2]! +
        a[r1 + channel]! * weights[w + 3]! +
        b[r1 + channel]! * weights[w + 4]! +
        c[r1 + channel]! * weights[w + 5]! +
        a[r2 + channel]! * weights[w + 6]! +
        b[r2 + channel]! * weights[w + 7]! +
        c[r2 + channel]! * weights[w + 8]!
    }
  }
}

function depthwise5(
  oldestFirst: readonly Float32Array[],
  layer: Layer,
  into: Float32Array,
  at: number,
  plane: DepthPlane,
) {
  const { bands, stride, channels } = plane
  const { weights, bias } = layer
  const [a, b, c, d, e] = oldestFirst
  if (!a || !b || !c || !d || !e) return
  for (let band = 0; band < bands; band++) {
    const out = at + band * channels
    for (let channel = 0; channel < channels; channel++) {
      let sum = bias[channel]!
      let row = band * stride * channels + channel
      const end = channel * 25 + 25
      for (let w = channel * 25; w < end; w += 5) {
        sum +=
          a[row]! * weights[w]! +
          b[row]! * weights[w + 1]! +
          c[row]! * weights[w + 2]! +
          d[row]! * weights[w + 3]! +
          e[row]! * weights[w + 4]!
        row += channels
      }
      into[out + channel] = sum
    }
  }
}

type DepthPlane = { bands: number; stride: number; channels: number }

// Perf: the squeeze gate's share of each channel goes into the projection's weights, so it costs nothing per pixel.
function gatedProjection(gate: NonNullable<Block["gate"]>, project: Layer, plane: Plane, block: BlockShape): Layer {
  const { wide, squeeze } = block
  const sums = new Float64Array(wide)
  const pixels = plane.cells.length / wide
  for (let at = 0; at < plane.cells.length; at += wide) {
    for (let channel = 0; channel < wide; channel++) sums[channel]! += plane.cells[at + channel]!
  }
  const mean = Float32Array.from(sums, (sum) => sum / pixels)
  const narrow = new Float32Array(squeeze)
  mix(mean, 0, gate.narrow, narrow, 0, 1, wide, squeeze)
  relu(narrow, 0, squeeze)
  const share = new Float32Array(wide)
  mix(narrow, 0, gate.widen, share, 0, 1, squeeze, wide)
  for (let channel = 0; channel < wide; channel++) share[channel] = sigmoid(share[channel]!)
  const weights = project.weights.map((weight, at) => weight * share[Math.floor(at / panel) % wide]!)
  return { weights, bias: project.bias }
}

// Perf: columns are the outer loop and only a kernel's width of wide ones is kept, so the work stays in the cache.
function* runInvertedResidual(block: Block, input: Plane): Slices<Plane> {
  const { wide, kernel, outs, stride, ins, activate, expand, depthwise, gate, project } = block
  const pad = kernel >> 1
  const bands = input.bands / stride
  const columns = Math.ceil(input.columns / stride)
  const paddedLength = (input.bands + pad * 2) * wide
  const ring = Array.from({ length: kernel }, () => new Float32Array(paddedLength))
  const empty = new Float32Array(paddedLength)
  const columnLength = bands * wide
  const filtered = new Float32Array(gate ? columns * columnLength : columnLength)
  const cells = new Float32Array(columns * bands * outs)
  const filter = kernel === 3 ? depthwise3 : depthwise5
  const plane = { bands, stride, channels: wide }
  const widen = (column: number) => {
    const into = ring[column % kernel]!
    const from = column * input.bands * ins
    const start = pad * wide
    if (expand) {
      mix(input.cells, from, expand, into, start, input.bands, ins, wide)
      activate(into, start, start + input.bands * wide)
    } else into.set(input.cells.subarray(from, from + input.bands * wide), start)
  }
  let widened = 0
  for (let column = 0; column < columns; column++) {
    const centre = column * stride
    while (widened < Math.min(input.columns, centre + pad + 1)) widen(widened++)
    const window = Array.from({ length: kernel }, (_, index) => {
      const at = centre + index - pad
      return at < 0 || at >= input.columns ? empty : ring[at % kernel]!
    })
    const at = gate ? column * columnLength : 0
    filter(window, depthwise, filtered, at, plane)
    activate(filtered, at, at + columnLength)
    if (!gate) mix(filtered, 0, project, cells, column * bands * outs, bands, wide, outs)
    if (column % sliceColumns === 0) yield
  }
  if (gate) {
    const layer = gatedProjection(gate, project, { cells: filtered, columns, bands }, block)
    for (let column = 0; column < columns; column += sliceColumns) {
      const span = Math.min(sliceColumns, columns - column)
      mix(filtered, column * columnLength, layer, cells, column * bands * outs, span * bands, wide, outs)
      yield
    }
  }
  if (stride === 1 && ins === outs) {
    for (let at = 0; at < cells.length; at++) cells[at]! += input.cells[at]!
  }
  return { cells, columns, bands }
}

function* runStem(stem: Layer, mel: Float32Array, columns: number): Slices<Plane> {
  const bands = melBands / 2
  const half = Math.ceil(columns / 2)
  const cells = new Float32Array(half * bands * stemChannels)
  const { weights, bias } = stem
  const window = Array.from({ length: 3 }, () => new Float32Array(melBands + 2))
  for (let column = 0; column < half; column++) {
    window.forEach((padded, index) => {
      const at = column * 2 + index - 1
      if (at < 0 || at >= columns) padded.fill(0)
      else padded.set(mel.subarray(at * melBands, (at + 1) * melBands), 1)
    })
    const [a, b, c] = window
    if (!a || !b || !c) break
    for (let band = 0; band < bands; band++) {
      const row = band * 2
      const out = (column * bands + band) * stemChannels
      for (let channel = 0, w = 0; channel < stemChannels; channel++, w += 9) {
        let sum = bias[channel]!
        for (let index = 0; index < 3; index++) {
          sum +=
            a[row + index]! * weights[w + index * 3]! +
            b[row + index]! * weights[w + index * 3 + 1]! +
            c[row + index]! * weights[w + index * 3 + 2]!
        }
        cells[out + channel] = sum
      }
    }
    if (column % sliceColumns === 0) yield
  }
  hardSwish(cells, 0, cells.length)
  return { cells, columns: half, bands }
}

function* runHead(net: VoiceNet, input: Plane): Slices<Float32Array> {
  const { columns, bands, cells } = input
  const ins = cells.length / columns / bands
  const answers = Math.ceil(voiceModelClasses / panel) * panel
  const column = new Float32Array(bands * lastChannels)
  const means = new Float32Array(sliceColumns * lastChannels)
  const dense = new Float32Array(sliceColumns * denseChannels)
  const logits = new Float32Array(sliceColumns * answers)
  const probs = new Float32Array(columns * voiceModelClasses)
  for (let from = 0; from < columns; from += sliceColumns) {
    const span = Math.min(sliceColumns, columns - from)
    means.fill(0)
    for (let at = 0; at < span; at++) {
      mix(cells, (from + at) * bands * ins, net.last, column, 0, bands, ins, lastChannels)
      hardSwish(column, 0, column.length)
      for (let cell = 0; cell < column.length; cell++) {
        means[at * lastChannels + (cell % lastChannels)]! += column[cell]! / bands
      }
    }
    mix(means, 0, net.dense, dense, 0, span, lastChannels, denseChannels)
    hardSwish(dense, 0, span * denseChannels)
    mix(dense, 0, net.classify, logits, 0, span, denseChannels, answers)
    for (let at = 0; at < span; at++) {
      for (let index = 0; index < voiceModelClasses; index++) {
        probs[(from + at) * voiceModelClasses + index] = sigmoid(logits[at * answers + index]!)
      }
    }
    yield
  }
  return probs
}

/**
 * Hears a stretch of log-mel (`columns` columns of `melBands`, one after another) and answers with the probabilities
 * of its classes for every `columnsPerAnswer` of them.
 */
function* runVoiceNet(net: VoiceNet, mel: Float32Array, columns: number): Slices<Float32Array> {
  let plane = yield* runStem(net.stem, mel, columns)
  for (const block of net.blocks) plane = yield* runInvertedResidual(block, plane)
  return yield* runHead(net, plane)
}

/**
 * Reads the network from the file `tooling/dj-booth-voice/weights.mjs` writes: how many floats follow, each layer's
 * scales and biases, then each layer's weights as int8, a row per output, in the order the network runs them.
 */
function readVoiceNet(file: Uint8Array<ArrayBuffer>): VoiceNet {
  const floatsAt = file.byteOffset + Uint32Array.BYTES_PER_ELEMENT
  const [floatCount = 0] = new Uint32Array(file.buffer, file.byteOffset, 1)
  const floats = new Float32Array(file.buffer, floatsAt, floatCount)
  const cells = new Int8Array(file.buffer, floatsAt + floats.byteLength)
  let float = 0
  let cell = 0
  const take = (count: number) => {
    const taken = floats.subarray(float, float + count)
    float += count
    return taken
  }
  const layer = (outs: number, ins: number, scaledBy: "outs" | "ins" = "outs"): Layer => {
    const scales = take(scaledBy === "outs" ? outs : ins)
    const bias = take(outs)
    const weights = new Float64Array(outs * ins)
    for (let out = 0; out < outs; out++) {
      for (let input = 0; input < ins; input++) {
        weights[out * ins + input] = Math.fround(cells[cell++]! * scales[scaledBy === "outs" ? out : input]!)
      }
    }
    return { weights, bias: Float64Array.from(bias) }
  }
  const mixing = (outs: number, ins: number, scaledBy: "outs" | "ins" = "outs"): Layer => {
    const { weights, bias } = layer(outs, ins, scaledBy)
    const padded = new Float64Array(Math.ceil(outs / panel) * panel)
    padded.set(bias)
    return { weights: inPanelsOfFour(weights, outs, ins), bias: padded }
  }
  const stem = layer(stemChannels, 9)
  let ins = stemChannels
  const blocks = blockShapes.map((block, index): Block => {
    const { wide, kernel, outs, squeeze } = block
    const read = {
      ...block,
      ins,
      activate: index < hardSwishFrom ? relu : hardSwish,
      expand: index === 0 ? null : mixing(wide, ins),
      depthwise: layer(wide, kernel * kernel),
      gate: squeeze > 0 ? { narrow: mixing(squeeze, wide), widen: mixing(wide, squeeze) } : null,
      project: mixing(outs, wide),
    }
    ins = outs
    return read
  })
  const last = mixing(lastChannels, ins)
  const dense = mixing(denseChannels, lastChannels, "ins")
  const classify = mixing(voiceModelClasses, denseChannels, "ins")
  if (float !== floats.length || cell !== cells.length) throw new Error("The voice weights don't fit the network.")
  return { stem, blocks, last, dense, classify }
}

export { columnsPerAnswer, readVoiceNet, runVoiceNet }
export type { VoiceNet }
