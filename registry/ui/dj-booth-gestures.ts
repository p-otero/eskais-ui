import type { MovingControl } from "@/components/ui/dj-booth-engine"
import { MasterControl } from "@/components/ui/dj-booth-view"

/** How a hand scratches: `baby` back and forth, `tear` back in one pull and forward in two, `scribble` a fast tremble. */
export const ScratchStyle = { baby: "baby", tear: "tear", scribble: "scribble" } as const
export type ScratchStyle = (typeof ScratchStyle)[keyof typeof ScratchStyle]
const scratchStyles = Object.values(ScratchStyle)

const smooth = (progress: number) => {
  const inside = Math.min(1, Math.max(0, progress))
  return inside * inside * (3 - 2 * inside)
}

const wave = (progress: number) => (1 - Math.cos(progress * Math.PI * 2)) / 2

const strokes: Record<ScratchStyle, { perBeat: number; seconds: number; shape: (progress: number) => number }> = {
  baby: { perBeat: 2, seconds: 0.16, shape: wave },
  tear: {
    perBeat: 1,
    seconds: 0.24,
    shape: (progress) =>
      smooth(progress / 0.4) - (smooth((progress - 0.42) / 0.22) + smooth((progress - 0.72) / 0.28)) / 2,
  },
  scribble: { perBeat: 8, seconds: 0.035, shape: wave },
}

/**
 * How far a scratch holds the record behind where it would be, in seconds of its audio (0 or below), `time` seconds
 * in: a stroke starts and ends at 0, so the record comes out of a scratch in time.
 */
function scratchOffset(style: ScratchStyle, secondsPerBeat: number) {
  const { perBeat, seconds, shape } = strokes[style]
  return (time: number) => -seconds * shape(((time / secondsPerBeat) * perBeat) % 1)
}

const flickSeconds = 0.03
const faderSeconds = 0.06
const twistSeconds = 0.05
const knobSeconds = 0.22

const isFader = (control: MovingControl) => control === MasterControl.crossfader || control.endsWith(".fader")

/** How long a hand takes to bring a control `distance` of its travel: 90 ms across a fader, a quarter second a knob. */
const handSeconds = (control: MovingControl, distance: number) =>
  isFader(control) ? flickSeconds + faderSeconds * Math.abs(distance) : twistSeconds + knobSeconds * Math.abs(distance)

export { handSeconds, scratchOffset, scratchStyles }
