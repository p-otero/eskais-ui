import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { bytesOfBase64, pinned } from "@/components/ui/dj-booth-voice-model"
import { voiceModelBase64 } from "@/components/ui/dj-booth-voice-weights"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const words = (text: string) => text.replace(/^ \*(?:\/)?/gm, "").replace(/\s+/g, " ")

test("the weights the booth ships are the voice model, byte for byte", () => {
  const model = readFileSync(new URL("../tooling/dj-booth-voice/dj-booth-voice-6808121e.onnx", import.meta.url))
  const shipped = bytesOfBase64(voiceModelBase64)
  expect(shipped.length).toBe(pinned.model.bytes)
  expect(createHash("sha256").update(shipped).digest("hex")).toBe(pinned.model.sha256)
  expect(createHash("sha256").update(model).digest("hex")).toBe(pinned.model.sha256)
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
