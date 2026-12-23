import { readFileSync } from "node:fs"

import type * as Ort from "onnxruntime-web/wasm"
import { afterEach, expect, test, vi } from "vitest"

import {
  bundledRuntime,
  createVoiceNetwork,
  loadVoiceNetwork,
  ortVersion,
  pinned,
} from "@/components/ui/dj-booth-voice-model"
import { voiceModelClasses } from "@/components/ui/dj-booth-voice"

const created = vi.hoisted(() => ({ options: [] as unknown[] }))

vi.mock("onnxruntime-web/wasm", () => ({
  env: { wasm: {} },
  Tensor: class {
    readonly fake = true
  },
  InferenceSession: {
    create: (_model: Uint8Array, options: unknown) => {
      created.options.push(options)
      return Promise.resolve({ run: () => Promise.resolve({}) })
    },
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  created.options.length = 0
})

const root = new URL("../", import.meta.url)
const files = {
  model: readFileSync(new URL("tooling/dj-booth-voice/dj-booth-voice-6808121e.onnx", root)),
  wasm: readFileSync(new URL("node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", root)),
}

const runtime = "https://runtime.test/ort/"
const hosted = "https://models.test/voice.onnx"

function serve(model: Uint8Array = files.model, wasm: Uint8Array = files.wasm) {
  const fetched: string[] = []
  vi.stubGlobal("fetch", (url: string) => {
    fetched.push(url)
    return Promise.resolve(new Response(new Uint8Array(url.endsWith(".wasm") ? wasm : model)))
  })
  return fetched
}

test("the pinned sizes are the files' own, from the onnxruntime-web release the item pins", () => {
  expect(files.model.length).toBe(pinned.model.bytes)
  expect(files.wasm.length).toBe(pinned.wasm.bytes)
  const manifest = readFileSync(new URL("package.json", root), "utf8")
  expect(/"onnxruntime-web": "([^"]+)"/.exec(manifest)?.[1]).toBe(ortVersion)
  const registry = readFileSync(new URL("registry.json", root), "utf8")
  expect(registry.includes(`"onnxruntime-web@${ortVersion}"`)).toBe(true)
})

test("by default the model comes from the booth itself and the runtime from the app's build", async () => {
  const fetched = serve()
  const loads: number[] = []
  const network = await loadVoiceNetwork({}, (load) => loads.push(load.loaded))
  expect(network.hear).toBeTypeOf("function")
  expect(fetched).toEqual([bundledRuntime()])
  expect(fetched.join(" ")).not.toMatch(/jsdelivr|eskais\.com/)
  expect(loads.at(-1)).toBe(pinned.model.bytes + pinned.wasm.bytes)
  expect(created.options[0]).toMatchObject({
    executionProviders: ["wasm"],
    extra: { session: { disable_quant_qdq: "1" } },
  })
})

test("an app serves both files itself with `model` and `runtime`", async () => {
  const fetched = serve()
  await loadVoiceNetwork({ model: hosted, runtime: "https://runtime.test/ort" }, () => undefined)
  expect(fetched).toEqual([hosted, `${runtime}ort-wasm-simd-threaded.wasm`])
})

test("a file that isn't the pinned one fails the load, so the booth mixes on without voices", async () => {
  const tampered = new Uint8Array(files.model)
  tampered[100] = tampered[100]! ^ 0xff
  serve(tampered)
  await expect(loadVoiceNetwork({ model: hosted, runtime }, () => undefined)).rejects.toThrow("isn't the pinned file")
  const runtimeTampered = new Uint8Array(files.wasm)
  runtimeTampered[100] = runtimeTampered[100]! ^ 0xff
  serve(files.model, runtimeTampered)
  await expect(loadVoiceNetwork({}, () => undefined)).rejects.toThrow("isn't the pinned file")
  expect(created.options).toEqual([])
})

test("a kept copy that no longer matches is fetched again", async () => {
  const kept = new Map<string, Response>([[hosted, new Response(new Uint8Array([1, 2, 3]))]])
  const deleted: string[] = []
  vi.stubGlobal("caches", {
    open: () =>
      Promise.resolve({
        match: (url: string) => Promise.resolve(kept.get(url)),
        delete: (url: string) => {
          deleted.push(url)
          return Promise.resolve(kept.delete(url))
        },
        put: (url: string, response: Response) => {
          kept.set(url, response)
          return Promise.resolve()
        },
      }),
  })
  const fetched = serve()
  await loadVoiceNetwork({ model: hosted, runtime }, () => undefined)
  expect(deleted).toEqual([hosted])
  expect(fetched).toContain(hosted)
  expect(kept.has(`${runtime}ort-wasm-simd-threaded.wasm`)).toBe(true)
})

test("the network runs a long record in chunks, keeps each chunk's own frames and silences digital silence", async () => {
  const widths: number[] = []
  const fakeOrt = {
    Tensor: class {
      constructor(
        readonly type: string,
        readonly data: Float32Array,
        readonly dims: number[],
      ) {}
    },
  } as unknown as typeof Ort
  const session = {
    run: (feeds: { mel: { dims: number[] } }) => {
      const width = feeds.mel.dims[3]!
      widths.push(width)
      const rows = Math.ceil(width / 32)
      const data = new Float32Array(rows * voiceModelClasses)
      for (let row = 0; row < rows; row++) data.fill(row + 1, row * voiceModelClasses, (row + 1) * voiceModelClasses)
      return Promise.resolve({ probs: { type: "float32", data } })
    },
  } as unknown as Ort.InferenceSession
  const seconds = 140
  const samples = new Float32Array(32_000 * seconds).map((_, index) => 0.1 * Math.sin(index / 7))
  samples.fill(0, 32_000 * 10, 32_000 * 12)
  const { probs, frames } = await createVoiceNetwork(fakeOrt, session).hear(samples, 32_000)
  expect(widths).toEqual([12_800 + 320, 14_001 - 12_800 + 320])
  expect(frames).toBe(Math.ceil(14_001 / 32))
  // The second chunk starts 320 columns (10 frames) early, so its first own frame is its 11th row.
  expect(probs[400 * voiceModelClasses]).toBe(11)
  expect(probs[399 * voiceModelClasses]).toBe(400)
  expect(probs[35 * voiceModelClasses]).toBe(0)
  expect(probs[20 * voiceModelClasses]).toBe(21)
})
