import type { DjEngine, Listening } from "@/components/ui/dj-booth-engine"
import type { DeckId } from "@/components/ui/dj-booth-view"
import { voicedAt } from "@/components/ui/dj-booth-voice"

/**
 * What the booth hears on the master, for an agent that can't: the peak and each band's level in dBFS, how much the
 * limiter takes off, and plain warnings of what a DJ would hear go wrong (two basslines, two voices, a squashed master,
 * beats drifting apart, a record ending with nothing ready).
 */
type Ear = Listening & { warnings: string[] }

type DeckHearing = { letter: string; onAir: boolean; playing: boolean; record: string | null; barsLeft: number | null }

const clashLow = 0.3
const clashMapLow = 0.3
const squashedDb = -3
const driftBeats = 0.03
const endingBars = 8

function lowsReachMaster(engine: DjEngine, deck: DeckId, onAir: boolean) {
  if (!onAir || engine.read(`${deck}.low`) < clashLow || engine.read(`${deck}.kill.low`) > 0.5) return false
  const track = engine.deck(deck).track
  const bar = engine.beat(deck)?.bar
  const level = track?.map && bar ? track.map.bars[bar - 1]?.low : undefined
  return level === undefined || level >= clashMapLow
}

function voiceReachesMaster(engine: DjEngine, deck: DeckId, onAir: boolean) {
  if (!onAir || engine.read(`${deck}.mid`) < clashLow || engine.read(`${deck}.kill.mid`) > 0.5) return false
  const bar = engine.beat(deck)?.bar
  return bar !== undefined && voicedAt(engine.deck(deck).track?.map, bar)
}

function earOf(engine: DjEngine, decks: Record<DeckId, DeckHearing>, drift: number | null): Ear {
  const heard = engine.listen()
  const warnings: string[] = []
  const { a, b } = decks
  if (lowsReachMaster(engine, "a", a.onAir) && lowsReachMaster(engine, "b", b.onAir)) {
    warnings.push("Both basslines are on the master: take one deck's low down or kill it.")
  }
  if (voiceReachesMaster(engine, "a", a.onAir) && voiceReachesMaster(engine, "b", b.onAir)) {
    warnings.push("Both decks' voices are on the master at once.")
  }
  if (heard.limiting <= squashedDb) {
    warnings.push(`The limiter is taking ${String(-heard.limiting)} dB off: bring a fader or the master down.`)
  }
  if (drift !== null && a.onAir && b.onAir && Math.abs(drift) >= driftBeats) {
    const ahead = drift > 0 ? b.letter : a.letter
    warnings.push(`${ahead} is ${String(Math.abs(drift))} beats ahead: nudge it back or the kicks flam.`)
  }
  for (const [deck, other] of [
    [a, b],
    [b, a],
  ] as const) {
    if (deck.onAir && deck.barsLeft !== null && deck.barsLeft <= endingBars && !other.playing) {
      const next = other.record ? `${other.record} on ${other.letter} isn't started` : `deck ${other.letter} is empty`
      warnings.push(`${deck.letter} ends in ${String(deck.barsLeft)} bars and ${next}.`)
    }
  }
  return { ...heard, warnings }
}

export { earOf }
export type { Ear }
