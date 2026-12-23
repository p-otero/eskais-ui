import type { Automation } from "@/components/ui/dj-booth-automation"
import { meterLevel } from "@/components/ui/dj-booth-curves"
import { meterSize, peakOf, type Output, type Strip } from "@/components/ui/dj-booth-graph"
import type { Over, Platter } from "@/components/ui/dj-booth-platter"
import { recordSpeed, type BandId, type BoothView, type DeckId } from "@/components/ui/dj-booth-view"

const meterRelease = 1.6
const longestOutputSeconds = 1

/**
 * The time on the audio clock that the speakers play at `wall`, the page's milliseconds. The clock moves in render
 * blocks, so the browser's output timestamp says which of its times plays; one that is far off, as before the first
 * sound or on a new output device, is held to what has been rendered.
 */
function heardTime({ contextTime, performanceTime }: AudioTimestamp, now: number, wall: number) {
  if (contextTime === undefined || performanceTime === undefined) return now
  return Math.min(now, Math.max(now - longestOutputSeconds, contextTime + (wall - performanceTime) / 1000))
}

type DrawnDeck = {
  /** The record's length in seconds, or null with none on the deck. */
  duration: number | null
  needleDown: boolean
  platter: Platter
  /** The platter's own speed, which the record leaves while a hand holds it. */
  rate: Over
}

type DrawnSetup = {
  automation: Automation
  output: Output
  strips: Record<DeckId, Strip>
  deck: (deck: DeckId) => DrawnDeck
  kill: (deck: DeckId, band: BandId) => string
}

/** Reads an engine into what the booth shows: the records, the arms and every control, with the meters' levels. */
function createDrawn({ automation, output, strips, deck, kill }: DrawnSetup) {
  const meters = { a: 0, b: 0, left: 0, right: 0 }
  const block = new Float32Array(meterSize)
  let meteredAt = Number.NaN

  const meter = (wall: number) => {
    const seconds = Number.isNaN(meteredAt) ? 0 : Math.max(0, (wall - meteredAt) / 1000)
    meteredAt = wall
    const fall = (previous: number, peak: number) => Math.max(meterLevel(peak), previous - meterRelease * seconds)
    meters.a = fall(meters.a, peakOf(strips.a.meter, block))
    meters.b = fall(meters.b, peakOf(strips.b.meter, block))
    meters.left = fall(meters.left, peakOf(output.meters[0], block))
    meters.right = fall(meters.right, peakOf(output.meters[1], block))
  }

  const deckView = (id: DeckId, time: number, at: number) => {
    const { duration, needleDown, platter, rate } = deck(id)
    platter.trim(time)
    const position = platter.shown(time)
    return {
      turn: position * recordSpeed,
      speed: platter.turning(time) * recordSpeed,
      platter: { turn: platter.platterAt(time) * recordSpeed, speed: rate(time) * recordSpeed },
      at,
      pitch: automation.read(`${id}.pitch`, time),
      groove: duration !== null && needleDown ? Math.min(1, position / duration) : null,
    }
  }

  const channel = (id: DeckId, time: number) => {
    const read = (name: string) => automation.read(`${id}.${name}`, time)
    const killed = (band: BandId) => automation.read(kill(id, band), time) > 0.5
    return {
      trim: read("trim"),
      hi: read("hi"),
      mid: read("mid"),
      low: read("low"),
      filter: read("filter"),
      kill: { hi: killed("hi"), mid: killed("mid"), low: killed("low") },
      cue: read("cue") > 0.5,
      fader: read("fader"),
      level: meters[id],
    }
  }

  return {
    /** The booth at the time `heardAt` gives for this moment: what the speakers play now. */
    view(heardAt: Over): Omit<BoothView, "camera" | "touched"> {
      const wall = performance.now()
      const time = heardAt(wall)
      meter(wall)
      const at = performance.timeOrigin + wall
      return {
        decks: { a: deckView("a", time, at), b: deckView("b", time, at) },
        channels: { a: channel("a", time), b: channel("b", time) },
        crossfader: automation.read("crossfader", time),
        master: automation.read("master", time),
        cueMix: automation.read("cueMix", time),
        phones: automation.read("phones", time),
        masterLevel: [meters.left, meters.right],
      }
    },
  }
}

export { createDrawn, heardTime }
