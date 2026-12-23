/** Whether a section's voice is sung or spoken: a spoken sample over a sung vocal often works, two sung lines clash. */
export const Vocal = { sung: "sung", spoken: "spoken" } as const
export type Vocal = (typeof Vocal)[keyof typeof Vocal]

const sungClasses = [5, 6, 8, 9, 10, 11] as const
const spokenClasses = [0, 1, 2, 3, 4] as const
const minVoicedBars = 4
const margin = 0.02
const voiced = 0.5

const loudest = (row: Float64Array, classes: readonly number[]) => Math.max(...classes.map((index) => row[index]!))

// Spec: per bar the model tells sung from spoken voice with an AUC of 0.82 but gets the sign right only 70 % of the
// time, so it is read per section, from the mean over at least four voiced bars.
/**
 * Each section's voice, sung or spoken, from the loudest frame of each class in its voiced bars; null where it has
 * too few voiced bars or the two are too close to call.
 */
function readVocals(
  peaks: readonly Float64Array[],
  voice: readonly number[],
  sections: readonly { from: number; to: number }[],
): (Vocal | null)[] {
  return sections.map((section) => {
    let sum = 0
    let count = 0
    for (let bar = section.from - 1; bar < section.to; bar++) {
      const row = peaks[bar]
      if (!row || (voice[bar] ?? 0) < voiced) continue
      sum += loudest(row, sungClasses) - loudest(row, spokenClasses)
      count += 1
    }
    if (count < minVoicedBars) return null
    const lean = sum / count
    return lean > margin ? Vocal.sung : lean < -margin ? Vocal.spoken : null
  })
}

export { readVocals }
