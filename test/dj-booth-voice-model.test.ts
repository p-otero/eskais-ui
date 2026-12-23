import { expect, test } from "vitest"

import type { Slices } from "@/components/ui/dj-booth-mel"
import { voiceModelClasses } from "@/components/ui/dj-booth-voice"
import { bytesOfBase64, loadVoiceNetwork } from "@/components/ui/dj-booth-voice-model"
import { readVoiceNet, runVoiceNet } from "@/components/ui/dj-booth-voice-net"
import { voiceWeightsBase64 } from "@/components/ui/dj-booth-voice-weights"

const tone = (seconds: number) =>
  new Float32Array(32_000 * seconds).map((_, index) => 0.1 * Math.sin(index / 7) + 0.05 * Math.sin(index / 90))

function finish<T>(work: Slices<T>) {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

test("a record longer than a chunk has a row of probabilities per 0.32 s, and digital silence hears nothing", async () => {
  const samples = tone(140)
  samples.fill(0, 32_000 * 10, 32_000 * 12)
  const { probs, frames } = await (await loadVoiceNetwork()).hear(samples, 32_000)
  expect(frames).toBe(Math.ceil(14_001 / 32))
  expect(probs.length).toBe(frames * voiceModelClasses)
  const row = (frame: number) => probs.slice(frame * voiceModelClasses, (frame + 1) * voiceModelClasses)
  expect(row(35).every((p) => p === 0)).toBe(true)
  for (const frame of [0, 20, 399, 400, 401, frames - 1]) {
    expect(row(frame).every((p) => p > 0 && p <= 1)).toBe(true)
  }
  // The second chunk starts at frame 400 on its own 3.2 s of context, so a steady tone reads the same across the seam.
  row(399).forEach((p, index) => {
    expect(Math.abs(p - row(400)[index]!)).toBeLessThan(0.02)
  })
})

test("listening stops often, so the worker reads a track that comes in meanwhile", async () => {
  const network = await loadVoiceNetwork()
  const { port1, port2 } = new MessageChannel()
  let answered = 0
  port1.addEventListener("message", () => {
    answered += 1
    port2.postMessage(null)
  })
  port1.start()
  port2.postMessage(null)
  await network.hear(tone(60), 32_000)
  expect(answered).toBeGreaterThan(3)
  port1.close()
})

test("weights that don't fit the network fail the load", () => {
  const weights = bytesOfBase64(voiceWeightsBase64)
  expect(() => readVoiceNet(weights.slice(0, -8))).toThrow("don't fit the network")
  const net = readVoiceNet(weights)
  expect(finish(runVoiceNet(net, new Float32Array(64 * 128), 64)).length).toBe(2 * voiceModelClasses)
})
