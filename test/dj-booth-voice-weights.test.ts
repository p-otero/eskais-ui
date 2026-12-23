import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { bytesOfBase64 } from "@/components/ui/dj-booth-voice-model"
import { voiceWeightsBase64 } from "@/components/ui/dj-booth-voice-weights"

import { weightsOf } from "../tooling/dj-booth-voice/weights.mjs"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const words = (text: string) => text.replace(/^ \*(?:\/)?/gm, "").replace(/\s+/g, " ")

test("the weights the booth ships are the voice model's, byte for byte", () => {
  const model = readFileSync(new URL("../tooling/dj-booth-voice/dj-booth-voice-6808121e.onnx", import.meta.url))
  expect(Buffer.from(bytesOfBase64(voiceWeightsBase64)).equals(weightsOf(model))).toBe(true)
})

test("the weights ship with their authors' licence, below the data so `shadcn add` keeps it", () => {
  const [, notice = ""] = read("../registry/ui/dj-booth-voice-weights.ts").split(/^\/\*!$/m)
  expect(words(notice)).toContain(words(read("../tooling/dj-booth-voice/LICENSE")).trim())
})

test("only the voice model imports the weights, and only on demand", () => {
  const source = readFileSync(new URL("../registry/ui/dj-booth-voice-model.ts", import.meta.url), "utf8")
  expect(source).toContain('await import("@/components/ui/dj-booth-voice-weights")')
  expect(source).not.toMatch(/^import .*dj-booth-voice-weights/m)
})
