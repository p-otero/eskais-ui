/** How much a scene leaves out to keep its pace: 0 draws everything, each step up costs less. */
type Thrift = 0 | 1 | 2 | 3 | 4

const steps = [0, 1, 2, 3, 4] as const
const slowMilliseconds = 24
const pauseMilliseconds = 400
const framesPerReading = 18
const worthwhile = 0.88

/**
 * Watches how long frames take and says how much to leave out: a step more while they stay slow, and all of it back
 * when leaving things out doesn't help, as on a display that shows 30 frames a second.
 */
function createPace() {
  let thrift: Thrift = 0
  let gaps: number[] = []
  let first = 0
  let settled = false
  let last = Number.NaN
  return {
    thrift: () => thrift,
    /** Whether it still needs frames one after another to know how long they take. */
    reading: () => !settled,
    /** Starts over, as when the stage's size changes. */
    reset() {
      gaps = []
      settled = false
      last = Number.NaN
      first = 0
    },
    /**
     * Counts a frame drawn at `now` (ms), with whether it follows the last one with no rest between them; true when
     * `thrift` has just changed.
     */
    frame(now: number, following: boolean) {
      const gap = following ? now - last : Number.NaN
      last = now
      if (settled || !(gap < pauseMilliseconds)) return false
      gaps.push(gap)
      if (gaps.length < framesPerReading) return false
      const middle = gaps.toSorted((a, b) => a - b)[Math.floor(framesPerReading / 2)] ?? 0
      gaps = []
      if (thrift === 0) first = middle
      if (middle <= slowMilliseconds) {
        settled = true
        return false
      }
      const next = steps[thrift + 1]
      if (next === undefined) {
        settled = true
        if (middle < first * worthwhile) return false
        thrift = 0
        return true
      }
      thrift = next
      return true
    },
  }
}

/** Device pixels per CSS pixel to draw at, for how much is left out. */
const thriftyRatio = (thrift: Thrift, ratio: number) => Math.min(ratio, [2, 1.5, 1, 0.8, 0.62][thrift] ?? 1)

export { createPace, thriftyRatio }
export type { Thrift }
