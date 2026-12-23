import { SoundState, type DjEngine, type MovingControl, type Track } from "@/components/ui/dj-booth-engine"
import {
  bandIds,
  deckIds,
  BandId,
  DeckPart,
  KnobId,
  knobIds,
  MasterControl,
  DeckLetter,
  type DeckId,
} from "@/components/ui/dj-booth-view"
import { unavailable } from "@/lib/action-refusal"
import { isOneOf, keysOf, stringOf } from "@/lib/narrow"
import { earOf, type Ear } from "@/components/ui/dj-booth-ear"
import type { TrackGenre } from "@/components/ui/dj-booth-genre"
import { summary, type EventKind, type GridFit, type SectionKind, type TrackMap } from "@/components/ui/dj-booth-map"
import type { LibraryStatus } from "@/components/ui/dj-booth-shelf"
import { voiceText } from "@/components/ui/dj-booth-voice"

/** One deck as a DJ hears it: what's on it, how fast it plays, where it is in the music. */
type DeckStatus = {
  record: string | null
  /** The record's own tempo, and the tempo it plays at now with its pitch. */
  bpm: number | null
  tempo: number | null
  /** The pitch fader, in percent of the record's speed. */
  pitch: number
  playing: boolean
  /** Bar and beat (both from 1) of the beat it plays now, null before its first beat; the record's last bar. */
  bar: number | null
  beat: number | null
  lastBar: number | null
  onAir: boolean
  cue: boolean
  /** Whether a hand holds its record, which then goes where the hand does. */
  held: boolean
  kills: BandId[]
  /** What's left of the record at its tempo now, while it plays. */
  left: { bars: number; seconds: number } | null
  /** The next bar a phrase starts on (from the record's map, or 1, 17, 33… on a 16-bar grid), and how long until it, while it plays. */
  nextPhrase: { bar: number; inBars: number; inSeconds: number } | null
  /** The section it plays now (intro, build, drop, break, outro) and the next one, from the record's map. */
  section: { kind: SectionKind; from: number; to: number } | null
  nextSection: { kind: SectionKind; from: number; inBars: number } | null
  /** The next event its map hears after the bar it plays (a riser, roll, gap, filter sweep or impact), and how far. */
  nextEvent: { kind: EventKind; bar: number; inBars: number } | null
  /** The record's key, like "A minor (8A)", where its map found one. */
  key: string | null
  /** Whether its beats sit tight on the grid or only near it (`loose`, a tempo that is approximate), once mapped. */
  grid: GridFit | null
  /**
   * Where the record has a voice, as bar ranges with sung or spoken where clear ("33–48 sung, 65–80"), "none", or
   * "not measured" before (or without) the voice model.
   */
  voice: string | null
  /** A coarse genre hint from the voice model, where one stands out. */
  genre: TrackGenre | null
}

/**
 * A record at hand: its title, tempo, key, whether its grid is tight or loose and the map of its sections and events,
 * with its genre hint and where its voice is, for an agent choosing what to play next.
 */
type CrateRecord = {
  title: string
  bpm: number
  key: string | null
  grid: GridFit | null
  map: string | null
}

/** The booth for an agent: both decks, how far apart their beats are, every control, and the records at hand. */
type BoothStatus = {
  /** Whether the sound is on, which takes a person's press. */
  powered: boolean
  A: DeckStatus
  B: DeckStatus
  /** How far B's beat is ahead of A's, in beats from -0.5 to 0.5, while both play. */
  drift: number | null
  controls: Record<string, number>
  crate: CrateRecord[]
  ear: Ear
  /** Whether the master is being recorded to a file, and for how many seconds. */
  recording: { on: boolean; seconds: number }
  /** The person's folder and the records being added or read, which join `crate` once they're read. */
  library: LibraryStatus
}

/** When a move happens: now, or on a bar (and beat) of a deck. */
type Cue = { deck: DeckId; bar: number; beat: number } | null

const beatsPerBar = 4
const phraseBars = 16
const onAirLevel = 0.05
const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places

/** A value as an agent wrote it, for a refusal: a string in quotes, anything else as it reads. */
const quoted = (value: unknown) => (typeof value === "string" ? `"${value}"` : stringOf(value))

/** A number from a number or a string like "1.5" or "+2 %"; null for anything else. */
function numberOf(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string" || value.trim() === "") return null
  const parsed = Number(value.trim().replace(/%$/, ""))
  return Number.isFinite(parsed) ? parsed : null
}

const deckLetter = (deck: DeckId) => DeckLetter[deck]

function deckOf(name: unknown): DeckId | null {
  if (typeof name !== "string") return null
  const lower = name.trim().toLowerCase()
  return isOneOf(deckIds, lower) ? lower : null
}

const bandWords = {
  high: BandId.hi,
  hi: BandId.hi,
  treble: BandId.hi,
  mid: BandId.mid,
  mids: BandId.mid,
  low: BandId.low,
  lows: BandId.low,
  bass: BandId.low,
} as const
const bandNames = keysOf(bandWords)

function bandOf(name: unknown): BandId | null {
  if (typeof name !== "string") return null
  const lower = name.trim().toLowerCase()
  return isOneOf(bandNames, lower) ? bandWords[lower] : null
}

const deckControls = {
  trim: KnobId.trim,
  gain: KnobId.trim,
  hi: KnobId.hi,
  high: KnobId.hi,
  mid: KnobId.mid,
  low: KnobId.low,
  bass: KnobId.low,
  filter: KnobId.filter,
  fader: DeckPart.fader,
  volume: DeckPart.fader,
} as const
const masterControls = {
  crossfader: MasterControl.crossfader,
  master: MasterControl.master,
  "cue mix": MasterControl.cueMix,
  cuemix: MasterControl.cueMix,
  phones: MasterControl.phones,
  headphones: MasterControl.phones,
} as const
const masterNames = keysOf(masterControls)
const deckNames = keysOf(deckControls)

/** A control from words like "B low", "a.fader", "crossfader" or "cue mix"; null for anything else. */
function controlOf(name: unknown): MovingControl | null {
  if (typeof name !== "string") return null
  const words = name
    .trim()
    .toLowerCase()
    .replaceAll(/[._-]+/g, " ")
    .replaceAll(/\s+/g, " ")
  if (isOneOf(masterNames, words)) return masterControls[words]
  const match = /^(?:deck )?([ab]) (\w+)$/.exec(words)
  const deck = deckOf(match?.[1])
  const part = match?.[2]
  if (!deck || !part) return null
  return isOneOf(deckNames, part) ? `${deck}.${deckControls[part]}` : null
}

/** Every control's name for an agent, in the order a mixer reads. */
const controlNames: readonly { name: string; control: MovingControl }[] = [
  ...deckIds.flatMap((deck) =>
    ([...knobIds, DeckPart.fader] as const).map((part) => ({
      name: `${deckLetter(deck)} ${part}`,
      control: `${deck}.${part}` as const,
    })),
  ),
  { name: "crossfader", control: "crossfader" },
  { name: "master", control: "master" },
  { name: "cue mix", control: "cueMix" },
  { name: "phones", control: "phones" },
]

const atOnce = "now"

/** A cue from "A:49", "A 49.3", "b49" or a bare bar of `fallback`; `undefined` when the text isn't one. */
function cueOf(at: unknown, fallback: DeckId | null): Cue | undefined {
  if (at === undefined || at === null || at === atOnce) return null
  if (typeof at === "number")
    return fallback && Number.isFinite(at) ? { deck: fallback, bar: Math.floor(at), beat: 1 } : undefined
  if (typeof at !== "string") return undefined
  const match = /^\s*([ab])?\s*[: ]?\s*(\d+)(?:\.(\d))?\s*$/i.exec(at)
  const deck = match?.[1] ? deckOf(match[1]) : fallback
  if (!match || !deck) return undefined
  const beat = match[3] ? Number(match[3]) : 1
  return beat >= 1 && beat <= beatsPerBar ? { deck, bar: Number(match[2]), beat } : undefined
}

const cueText = (cue: Cue) => (cue ? `${deckLetter(cue.deck)}:${String(cue.bar)}.${String(cue.beat)}` : "now")

/** Whether a deck is heard on the master: playing with its needle down, its fader up and its side of the crossfader open. */
function onAir(engine: DjEngine, deck: DeckId) {
  const side = engine.read("crossfader")
  const open = deck === "a" ? 1 - side : side
  return (
    engine.deck(deck).needleDown &&
    engine.read(`${deck}.motor`) > 0.5 &&
    engine.read(`${deck}.fader`) * Math.min(1, open * 2) > onAirLevel
  )
}

/** The deck a bare bar counts on: the one on air (the louder if both are), else the one playing. */
function clockDeck(engine: DjEngine): DeckId | null {
  const heard = deckIds.filter((deck) => onAir(engine, deck))
  if (heard.length > 0)
    return heard.reduce((loud, deck) => (engine.read(`${deck}.fader`) > engine.read(`${loud}.fader`) ? deck : loud))
  return deckIds.find((deck) => engine.read(`${deck}.motor`) > 0.5) ?? null
}

/** When a cue falls on the audio clock, or why it can't. */
function timeOf(engine: DjEngine, cue: Cue): number | string {
  if (!cue) return engine.now()
  const beat = engine.beat(cue.deck)
  if (!beat || engine.read(`${cue.deck}.motor`) < 0.5)
    return `deck ${deckLetter(cue.deck)} isn't playing, so it can't count bars`
  const target = (cue.bar - 1) * beatsPerBar + (cue.beat - 1)
  if (target < beat.beat)
    return `deck ${deckLetter(cue.deck)} is already past ${cueText(cue)} (it's on ${String(beat.bar)}.${String(beat.beatInBar)})`
  return (
    engine.timeOfBeat(cue.deck, target) ?? `${cueText(cue)} is past the end of deck ${deckLetter(cue.deck)}'s record`
  )
}

/** The cue `bars` bars after another, on the same deck and beat. */
const playing = (engine: DjEngine, deck: DeckId) => engine.read(`${deck}.motor`) > 0.5 && engine.deck(deck).needleDown

function deckFor(action: string, deck: unknown) {
  const found = deckOf(deck)
  return found ?? unavailable(action, `takes deck "A" or "B", not ${quoted(deck)}`)
}
function when(action: string, engine: DjEngine, at: unknown, fallback: Cue = null) {
  const cue = at === undefined ? fallback : cueOf(at, clockDeck(engine))
  if (cue === undefined) {
    return unavailable(action, `takes a time like "A:49" (bar 49 of deck A), "B:17.3" or "now", not ${quoted(at)}`)
  }
  const time = timeOf(engine, cue)
  return typeof time === "string" ? unavailable(action, `can't happen then: ${time}`) : { cue, time }
}

const later = (cue: { deck: DeckId; bar: number; beat: number }, bars: number) => ({ ...cue, bar: cue.bar + bars })

/** The first bar a phrase starts on after `bar`: from the record's map where it has one, else on the 16-bar grid from bar 1. */
const phraseAfter = (bar: number, map?: TrackMap) =>
  map?.phrases.find((start) => start > bar) ?? Math.floor((bar - 1) / phraseBars + 1) * phraseBars + 1

const keyText = (map: TrackMap | undefined) => (map?.key ? `${map.key.name} (${map.key.camelot})` : null)

function sectionsAt(map: TrackMap | undefined, bar: number | null) {
  if (!map || bar === null) return { section: null, nextSection: null }
  const index = map.sections.findIndex((each) => bar >= each.from && bar <= each.to)
  const now = map.sections[index]
  const next = map.sections.find((each) => each.from > bar)
  return {
    section: now ? { kind: now.kind, from: now.from, to: now.to } : null,
    nextSection: next ? { kind: next.kind, from: next.from, inBars: next.from - bar } : null,
  }
}

function eventAfter(map: TrackMap | undefined, bar: number | null) {
  const next = bar === null ? undefined : map?.events.find((event) => event.bar > bar)
  return next && bar !== null ? { kind: next.kind, bar: next.bar, inBars: next.bar - bar } : null
}

/** Seconds that `bars` bars last on a deck at its tempo now. */
const barsToSeconds = (engine: DjEngine, deck: DeckId | null, bars: number) =>
  (bars * beatsPerBar * 60) / ((deck ? engine.beat(deck)?.bpm : undefined) ?? 120)

const lastBarOf = (track: Track) =>
  Math.floor(((track.buffer.duration - track.firstBeat) * track.bpm) / 60 / beatsPerBar)

function deckStatus(engine: DjEngine, deck: DeckId, pitchRange: number): DeckStatus {
  const track = engine.deck(deck).track
  const beat = engine.beat(deck)
  const turning = engine.read(`${deck}.motor`) > 0.5
  const lastBar = track ? lastBarOf(track) : null
  const bar = beat && beat.beat >= 0 ? beat.bar : null
  const secondsPerBar = beat && turning ? (beatsPerBar * 60) / beat.bpm : null
  const phrase = bar === null ? null : phraseAfter(bar, track?.map)
  return {
    record: track?.title ?? null,
    bpm: track ? round(track.bpm) : null,
    tempo: beat && turning ? round(beat.bpm) : null,
    pitch: round(engine.read(`${deck}.pitch`) * pitchRange * 100),
    playing: turning,
    bar,
    beat: beat && beat.beat >= 0 ? beat.beatInBar : null,
    lastBar,
    onAir: onAir(engine, deck),
    cue: engine.read(`${deck}.cue`) > 0.5,
    held: engine.deck(deck).held,
    kills: bandIds.filter((band) => engine.read(`${deck}.kill.${band}`) > 0.5),
    left:
      bar !== null && lastBar !== null && secondsPerBar !== null
        ? { bars: Math.max(0, lastBar - bar), seconds: round(Math.max(0, lastBar - bar) * secondsPerBar, 1) }
        : null,
    nextPhrase:
      phrase !== null && bar !== null && secondsPerBar !== null && lastBar !== null && phrase <= lastBar
        ? { bar: phrase, inBars: phrase - bar, inSeconds: round((phrase - bar) * secondsPerBar, 1) }
        : null,
    ...sectionsAt(track?.map, bar),
    nextEvent: eventAfter(track?.map, bar),
    key: keyText(track?.map),
    grid: track?.map?.grid ?? null,
    voice: track?.map ? voiceText(track.map) : null,
    genre: track?.map?.genre ?? null,
  }
}

const hearing = (deck: DeckStatus, letter: string) => ({
  letter,
  onAir: deck.onAir,
  playing: deck.playing,
  record: deck.record,
  barsLeft: deck.left?.bars ?? null,
})

const notRecording = { on: false, seconds: 0 }
const noLibrary: LibraryStatus = { folder: null, unread: 0, unreadTitles: [], reading: [] }

function boothStatus(
  engine: DjEngine,
  crate: readonly Track[],
  pitchRange: number,
  recording: BoothStatus["recording"] = notRecording,
  library: LibraryStatus = noLibrary,
): BoothStatus {
  const a = deckStatus(engine, "a", pitchRange)
  const b = deckStatus(engine, "b", pitchRange)
  const drift = a.playing && b.playing ? engine.offset("b", "a") : null
  const rounded = drift === null ? null : round(drift, 3)
  return {
    powered: engine.context.state === SoundState.running,
    A: a,
    B: b,
    drift: rounded,
    controls: Object.fromEntries(controlNames.map(({ name, control }) => [name, round(engine.read(control))])),
    crate: crate.map((track) => ({
      title: track.title,
      bpm: round(track.bpm),
      key: keyText(track.map),
      grid: track.map?.grid ?? null,
      map: track.map ? summary(track.map) : null,
    })),
    ear: earOf(engine, { a: hearing(a, "A"), b: hearing(b, "B") }, rounded),
    recording,
    library,
  }
}

export {
  barsToSeconds,
  boothStatus,
  clockDeck,
  controlNames,
  controlOf,
  cueOf,
  cueText,
  bandOf,
  deckFor,
  deckLetter,
  deckOf,
  keyText,
  lastBarOf,
  later,
  numberOf,
  onAir,
  phraseAfter,
  playing,
  quoted,
  timeOf,
  when,
}
export type { BoothStatus, CrateRecord, Cue, DeckStatus }
