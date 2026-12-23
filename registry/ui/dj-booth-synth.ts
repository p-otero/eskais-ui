import {
  addSound,
  clip,
  compress,
  createBus,
  duck,
  mixInto,
  normalize,
  pingPong,
  room,
  type Bus,
} from "@/components/ui/dj-booth-press"
import {
  bassNote,
  chord,
  clap,
  createSheet,
  hat,
  kick,
  random,
  type KickCharacter,
  type Sound,
} from "@/components/ui/dj-booth-voices"

/**
 * A loop to press: its tempo, length in bars, root note (MIDI), a seed that varies its sound and patterns, and the
 * sample rate to press at (the playback context's, so it isn't resampled twice).
 */
type LoopRecipe = { bpm: number; bars: number; root: number; seed: number; sampleRate?: number }

/** What plays in a bar of the arrangement. */
type Section = {
  kick: boolean
  hats: boolean
  open: boolean
  clap: boolean
  bass: boolean
  stab: boolean
  pad: boolean
}

// Spec: every record is pressed to the same peak, -3 dBFS.
const pressedPeak = 10 ** (-3 / 20)
const intro: Section = { kick: true, hats: true, open: false, clap: false, bass: false, stab: false, pad: false }
const groove: Section = { ...intro, open: true, bass: true }
const full: Section = { ...groove, clap: true, stab: true }
const breakdown: Section = { kick: false, hats: false, open: false, clap: false, bass: false, stab: true, pad: true }

/** The arrangement in 8-bar phrases: an intro to mix in on, the groove, a breakdown, the peak and an outro to mix out. */
function sectionOf(bar: number, bars: number): Section {
  const phrase = Math.floor((bar / bars) * 8)
  if (phrase === 0) return intro
  if (phrase === 1) return groove
  if (phrase === 4) return breakdown
  if (phrase === 7) return intro
  return full
}

const variants = 8
const kickCharacters: readonly KickCharacter[] = [
  { click: 3800, decay: 0.32 },
  { click: 2600, decay: 0.27 },
]
const bassRhythms: readonly (readonly number[])[] = [[2], [2, 3]]
const bassLines: readonly (readonly number[])[] = [
  [0, 0, 12, 0],
  [0, 7, 0, 10],
  [0, 0, 3, 5],
]
const minorChord = [0, 3, 7, 10]
const chords = [0, 5, -2]
const swingShare = 0.12
const roomLevel = 0.6

const chordNotes = (base: number) => minorChord.map((interval) => base + interval)
const chordOf = (bar: number) => (bar % 8 < 4 ? 0 : bar % 8 < 6 ? 5 : -2)
const range = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index))
const panOf = (index: number) => (index % 2 === 0 ? -0.5 : 0.5)

function soundsFor(sheet: ReturnType<typeof createSheet>, recipe: LoopRecipe) {
  const beat = 60 / recipe.bpm
  const line = bassLines[recipe.seed % bassLines.length] ?? [0]
  const bass = new Map<number, Sound>()
  for (const shift of chords)
    for (const step of line) {
      const note = recipe.root - 24 + step + shift
      if (!bass.has(note)) bass.set(note, bassNote(sheet, note, 0.48))
    }
  return {
    line,
    rhythm: bassRhythms[recipe.seed % bassRhythms.length] ?? [2],
    kick: kick(sheet, recipe.root, kickCharacters[recipe.seed % kickCharacters.length] ?? kickCharacters[0]!),
    hats: range(variants, (index) => hat(sheet, 0.16, 0.05, index, panOf(index))),
    open: range(variants, (index) => hat(sheet, 0.12, 0.24, index, -panOf(index))),
    ghost: range(variants, (index) => hat(sheet, 0.06, 0.03, index, panOf(index + 1))),
    claps: range(4, (index) => clap(sheet, 0.32, index)),
    bass,
    stab: new Map(
      chords.map((shift) => [
        shift,
        chord(sheet, chordNotes(recipe.root + shift), beat * 0.6, 1600, 0.12, { cents: 9, centre: 0.3 }),
      ]),
    ),
    pad: new Map(
      chords.map((shift) => [
        shift,
        chord(sheet, chordNotes(recipe.root - 12 + shift), beat * 7.5, 700, 0.12, { sustained: true }),
      ]),
    ),
  }
}

/** The beat the record starts on, in seconds: a short lead-in before the first kick, as a run-in groove. */
const leadIn = 0.25

/**
 * Presses a loop: four-to-the-floor at `bpm` in 8-bar phrases (an intro, the groove, a breakdown, the peak, an outro).
 * Each sound is drawn in a few variants with oscillators and noise in an OfflineAudioContext, laid out bar by bar
 * with a little swing and a player's looseness, the bass and chords ducked under the kick, a ping-pong echo on the
 * chords, a small room on the hats and claps, then glued, soft-clipped and pressed to -3 dBFS.
 */
async function pressLoop(recipe: LoopRecipe) {
  const rate = recipe.sampleRate ?? 44100
  const beat = 60 / recipe.bpm
  const length = Math.ceil((leadIn + recipe.bars * 4 * beat + 1) * rate)
  const sheet = createSheet(rate)
  const sounds = soundsFor(sheet, recipe)
  const rendered = await sheet.context.startRendering()
  const paper: Bus = { left: rendered.getChannelData(0), right: rendered.getChannelData(1), rate }
  const drums = createBus(length, rate)
  const music = createBus(length, rate)
  const send = createBus(length, rate)
  const roomSend = createBus(length, rate)
  const pick = random(recipe.seed + 1)
  const velocity = () => 10 ** (((pick() * 2 - 1) * 1.5) / 20)
  const loose = () => ((3 + pick() * 5) / 1000) * (pick() > 0.5 ? 1 : -1)
  const one = (list: readonly Sound[]) => list[Math.floor(pick() * list.length)] ?? list[0]!
  const swing = (beat / 4) * swingShare
  const kicks: number[] = []
  const lay = (sound: Sound | undefined, at: number, gain = 1, until?: number) => {
    if (!sound) return
    addSound(sound.ducked ? music : drums, paper, sound, at, gain, until)
    if (sound.wet) addSound(send, paper, sound, at, gain)
    if (sound.roomy) addSound(roomSend, paper, sound, at, gain, until)
  }

  for (let bar = 0; bar < recipe.bars; bar++) {
    const at = leadIn + bar * 4 * beat
    const section = sectionOf(bar, recipe.bars)
    const shift = chordOf(bar)
    for (let step = 0; step < 4; step++) {
      const time = at + step * beat
      if (section.kick) {
        lay(sounds.kick, time)
        kicks.push(time)
      }
      if (section.hats) {
        const offbeat = time + beat / 2 + loose()
        const ghost = pick() > 0.55 ? time + (beat * 3) / 4 + swing + loose() : null
        if (section.open) lay(one(sounds.open), offbeat, velocity(), ghost ?? offbeat + beat)
        else lay(one(sounds.hats), offbeat, velocity())
        if (ghost !== null) lay(one(sounds.ghost), ghost, velocity())
      }
      if (section.clap && step % 2 === 1) lay(one(sounds.claps), time + loose() / 2, velocity())
      if (section.bass)
        for (const sixteenth of sounds.rhythm)
          lay(
            sounds.bass.get(recipe.root - 24 + (sounds.line[step] ?? 0) + shift),
            time + (sixteenth * beat) / 4 + (sixteenth % 2 === 1 ? swing : 0),
          )
    }
    if (section.stab) for (const offset of [1.5, 3.5]) lay(sounds.stab.get(shift), at + offset * beat)
    if (section.pad && bar % 2 === 0) lay(sounds.pad.get(shift), at)
  }

  duck(music, kicks, 0.45, 0.12)
  mixInto(drums, music)
  mixInto(drums, pingPong(send, beat * 0.75, 0.3))
  mixInto(drums, room(roomSend), roomLevel)
  normalize(drums, pressedPeak)
  compress(drums)
  clip(drums, 2)
  normalize(drums, pressedPeak)
  const record = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate })
  record.copyToChannel(drums.left, 0)
  record.copyToChannel(drums.right, 1)
  return record
}

export { leadIn, pressLoop, sectionOf }
export type { LoopRecipe, Section }
