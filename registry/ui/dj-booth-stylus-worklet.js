// @ts-check
// Spec: plain JavaScript with no imports, because `audioWorklet.addModule` fetches this file as it is: a bundler emits
// it from `new URL(..., import.meta.url)` without building it. A path's points are [seconds, position in the record].
/** @typedef {readonly [number, number]} PathPoint */
/** @typedef {{ type: "begin", fresh: boolean, at: number, position: number, speed: number, lead: number, rate: number, path: PathPoint[] }} Begin */
/** @typedef {{ type: "chunk", index: number, channels: Float32Array[] }} Chunk */
/** @typedef {{ type: "hand", path: PathPoint[] }} Hand */
/** @typedef {{ type: "letGo", id: number }} LetGo */
/** @typedef {{ type: "end", at: number }} End */
/** @typedef {{ chunkFrames: number, guardFrames: number, grip: number, playback: number[] }} Setup */
/** @typedef {{ registerProcessor: (name: string, processor: unknown) => void, AudioWorkletProcessor: new () => { readonly port: MessagePort }, sampleRate: number, currentTime: number }} Scope */

/** @param {unknown} value @returns {value is Scope} */
const isScope = (value) => typeof value === "object" && value !== null && "registerProcessor" in value

/** @type {unknown} */
const outer = globalThis
if (!isScope(outer)) throw new Error("dj-booth-stylus-worklet runs in an audio worklet")
const scope = outer

const Needle = /** @type {const} */ ({ idle: "idle", held: "held", thrown: "thrown", free: "free" })

const slowestFollow = 90
const fastestFollow = 280
const throwSeconds = 0.005
const throwWithin = 0.04
const mostTaps = 16
const warmFrames = 1024

// Spec: a phono cartridge's voltage follows the stylus' speed, not its place, and the RIAA playback curve shapes it. So
// a record held still is silent, a slow one is dark and quiet, one pulled back plays in reverse, and at its own speed it
// is the recording itself, to the sample.
class Stylus extends scope.AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "rate", defaultValue: 0 }]
  }

  /** @param {{ processorOptions: Setup }} options */
  constructor({ processorOptions }) {
    super()
    this.setup = processorOptions
    /** @type {Map<number, Float32Array[]>} */
    this.chunks = new Map()
    /** @type {(typeof Needle)[keyof typeof Needle]} */
    this.phase = Needle.idle
    this.position = 0
    this.speed = 0
    this.lead = 0
    this.frameRate = scope.sampleRate
    this.startsAt = 0
    this.endsAt = Number.POSITIVE_INFINITY
    /** @type {PathPoint[]} */
    this.path = []
    this.slope = 0
    /** @type {number | null} */
    this.letGoAs = null
    this.thrownUntil = 0
    this.filters = [new Float64Array(2), new Float64Array(2)]
    this.port.addEventListener(
      "message",
      (/** @type {MessageEvent<Begin | Chunk | Hand | LetGo | End>} */ { data }) => {
        this.receive(data)
      },
    )
    this.port.start()
  }

  /** @param {Begin | Chunk | Hand | LetGo | End} message */
  receive(message) {
    const now = scope.currentTime
    if (message.type === "chunk") this.chunks.set(message.index, message.channels)
    else if (message.type === "begin") this.begin(message, now)
    else if (message.type === "hand") {
      this.path = [
        [now, this.target(now)],
        ...message.path.map(
          (/** @type {PathPoint} */ [after, position]) => /** @type {const} */ ([now + after, position]),
        ),
      ]
    } else if (message.type === "letGo") this.letGoAs = message.id
    else this.endsAt = message.at
  }

  /** @param {Begin} message @param {number} now */
  begin(message, now) {
    const { fresh, at, position, speed, lead, rate, path } = message
    this.lead = lead
    this.frameRate = rate
    this.letGoAs = null
    this.endsAt = Number.POSITIVE_INFINITY
    this.path = path
    if (!fresh) {
      this.phase = Needle.held
      return
    }
    this.chunks.clear()
    this.phase = Needle.held
    this.startsAt = Math.max(at, now)
    this.position = position + speed * (this.startsAt - at)
    this.speed = speed
    this.warm = true
  }

  /** Where the hand has the record at `time`. @param {number} time */
  target(time) {
    const { path } = this
    while ((path.at(1)?.[0] ?? Number.POSITIVE_INFINITY) <= time) path.shift()
    const from = path.at(0)
    const to = path.at(1)
    if (!from) return this.position
    if (!to || time < from[0]) {
      if (!to && time - from[0] > throwWithin) this.slope = 0
      return from[1]
    }
    this.slope = (to[1] - from[1]) / (to[0] - from[0])
    return from[1] + this.slope * (time - from[0])
  }

  /** One frame of the hand, the throw or the felt. @param {number} time @param {number} rate */
  move(time, rate) {
    const step = 1 / scope.sampleRate
    if (this.phase === Needle.held) {
      const target = this.target(time)
      const follow = slowestFollow + (fastestFollow - slowestFollow) * Math.min(1, Math.abs(this.speed))
      const moving = this.path.length > 1 ? this.slope * this.lead : 0
      this.speed += (follow * follow * (target - this.position) + 2 * follow * (moving - this.speed)) * step
      if (this.letGoAs !== null && this.path.length < 2) {
        this.phase = Needle.thrown
        this.thrownUntil = time + throwSeconds
      }
    } else if (this.phase === Needle.thrown) {
      if (this.slope !== 0) this.speed += (this.slope - this.speed) * Math.min(1, (step * 4) / throwSeconds)
      if (time >= this.thrownUntil) {
        this.phase = Needle.free
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- MessagePort.postMessage takes no origin
        this.port.postMessage({ type: "free", id: this.letGoAs, time, position: this.position, speed: this.speed })
        this.behind = this.speed < rate
      }
    } else {
      const pulled = this.speed + (this.behind ? this.setup.grip : -this.setup.grip) * step
      this.speed = this.behind ? Math.min(rate, pulled) : Math.max(rate, pulled)
    }
    this.position += this.speed * step
  }

  /** The groove at a frame of the record, between its samples. @param {number} channel @param {number} frame */
  groove(channel, frame) {
    const { chunkFrames, guardFrames } = this.setup
    const index = Math.floor(frame / chunkFrames)
    const chunk = this.chunks.get(index)
    const samples = chunk?.at(Math.min(channel, chunk.length - 1))
    if (!samples) return 0
    const inside = frame - index * chunkFrames + guardFrames
    const whole = Math.floor(inside)
    const part = inside - whole
    const { [whole - 1]: before = 0, [whole]: here = 0, [whole + 1]: next = 0, [whole + 2]: after = 0 } = samples
    const bend = before - 2.5 * here + 2 * next - 0.5 * after
    const twist = 0.5 * (after - before) + 1.5 * (here - next)
    return here + part * (0.5 * (next - before) + part * (bend + part * twist))
  }

  /** What the cartridge gives at `position`, moving at `speed`. @param {number} channel @param {number} position @param {number} speed */
  read(channel, position, speed) {
    const [b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0] = this.setup.playback
    const state = this.filters.at(channel)
    if (!state) return 0
    const { 0: one = 0, 1: two = 0 } = state
    let voltage = 0
    if (speed !== 0) {
      const frame = position * this.frameRate
      const step = (speed * this.frameRate) / scope.sampleRate
      const taps = Math.min(mostTaps, Math.max(1, Math.round(Math.abs(step))))
      for (let tap = 0; tap < taps; tap += 1) voltage += this.groove(channel, frame + step * ((tap + 0.5) / taps - 0.5))
      voltage = (voltage / taps) * speed
    }
    const heard = b0 * voltage + one
    state[0] = b1 * voltage - a1 * heard + two
    state[1] = b2 * voltage - a2 * heard
    return heard
  }

  /** Runs the playback curve over the groove just played, so taking over from the record's own playback is seamless. */
  warmUp() {
    this.warm = false
    for (const state of this.filters) state.fill(0)
    for (let frame = warmFrames; frame > 0; frame -= 1) {
      const position = this.position - (this.speed * frame) / scope.sampleRate
      this.read(0, position, this.speed)
      this.read(1, position, this.speed)
    }
  }

  /** @param {Float32Array[][]} _inputs @param {Float32Array[][]} outputs @param {{ rate: Float32Array }} parameters */
  process(_inputs, outputs, { rate: rates }) {
    const left = outputs.at(0)?.at(0)
    const right = outputs.at(0)?.at(1)
    if (!left || this.phase === Needle.idle) return true
    const { 0: steady = 0 } = rates
    for (let frame = 0; frame < left.length; frame += 1) {
      const time = scope.currentTime + frame / scope.sampleRate
      if (time < this.startsAt) continue
      if (time >= this.endsAt) {
        this.phase = Needle.idle
        this.chunks.clear()
        return true
      }
      if (this.warm) this.warmUp()
      left[frame] = this.read(0, this.position, this.speed)
      if (right) right[frame] = this.read(1, this.position, this.speed)
      const { [frame]: rate = steady } = rates
      this.move(time, rate)
    }
    return true
  }
}

scope.registerProcessor("dj-booth-stylus", Stylus)
