import { expect, test } from "vitest"

import { estimateKey } from "@/components/ui/dj-booth-key"

const sampleRate = 22050

/** Seven-note chords held one after another, each a second, as sines with a weaker third and fifth harmonic. */
function chords(progression: number[][]) {
  const samples = new Float32Array(progression.length * sampleRate * 2)
  progression.forEach((notes, index) => {
    for (let at = 0; at < sampleRate * 2; at++) {
      const t = at / sampleRate
      let value = 0
      for (const midi of notes) {
        const hz = 440 * 2 ** ((midi - 69) / 12)
        value +=
          Math.sin(2 * Math.PI * hz * t) + 0.3 * Math.sin(6 * Math.PI * hz * t) + 0.2 * Math.sin(10 * Math.PI * hz * t)
      }
      samples[index * sampleRate * 2 + at] = value / notes.length / 2
    }
  })
  return { samples, sampleRate }
}

const minorSeventh = (root: number) => [root, root + 3, root + 7, root + 10]

test("the Camelot number follows the notes played, whichever chord feels like home", () => {
  const onA = estimateKey(chords([minorSeventh(57), minorSeventh(62), minorSeventh(55), minorSeventh(57)]))
  expect(onA?.camelot).toMatch(/^7[AB]$/)
  const onF = estimateKey(chords([minorSeventh(53), minorSeventh(58), minorSeventh(51), minorSeventh(53)]))
  expect(onF?.camelot).toMatch(/^3[AB]$/)
})
