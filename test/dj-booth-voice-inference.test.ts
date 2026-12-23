import { existsSync, readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { voiceModelClasses } from "@/components/ui/dj-booth-voice"
import { createVoiceNetwork, openSession } from "@/components/ui/dj-booth-voice-model"

const model = new URL("../tooling/dj-booth-voice/dj-booth-voice-6808121e.onnx", import.meta.url)
const reference = JSON.parse(
  readFileSync(new URL("fixtures/dj-booth-voice-reference.json", import.meta.url), "utf8"),
) as { probs: number[][] }

/** The same test signal as `dj-booth-voice.test.ts`, at 32 kHz. */
function signal(rate: number, seconds = 6) {
  const out = new Float32Array(Math.floor(rate * seconds))
  let state = 12_345
  for (let index = 0; index < out.length; index++) {
    state = (Math.imul(1_664_525, state) + 1_013_904_223) >>> 0
    const t = index / rate
    out[index] =
      0.3 * Math.sin(2 * Math.PI * 220 * t) +
      0.2 * Math.sin(2 * Math.PI * 1000 * t) +
      0.1 * Math.sin(2 * Math.PI * 5000 * t) +
      0.05 * Math.sin(2 * Math.PI * 12_000 * t) +
      0.1 * Math.sin(2 * Math.PI * (200 * t + 900 * t * t)) +
      0.05 * (state / 4_294_967_296 - 0.5)
  }
  out.fill(0, Math.floor(rate * 4.5), Math.floor(rate * 5.2))
  return out
}

test.skipIf(!existsSync(model))("the voice model hears in onnxruntime-web what it heard in Python", async () => {
  const ort = await import("onnxruntime-web")
  ort.env.wasm.numThreads = 1
  const network = createVoiceNetwork(ort, await openSession(ort, readFileSync(model)))
  const { probs, frames } = await network.hear(signal(32_000), 32_000)
  expect(frames).toBe(reference.probs.length)
  let worst = 0
  reference.probs.forEach((row, frame) => {
    // Python's reference keeps digital silence; the booth zeroes it, as the research scored it.
    if (probs.slice(frame * voiceModelClasses, (frame + 1) * voiceModelClasses).every((p) => p === 0)) return
    row.forEach((p, index) => {
      worst = Math.max(worst, Math.abs(probs[frame * voiceModelClasses + index]! - p))
    })
  })
  expect(worst).toBeLessThan(2e-3)
})
