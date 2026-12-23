// Spec: writes registry/ui/dj-booth-voice-weights.ts from the voice model beside this script: shadcn copies a registry
// file as text, so the booth ships the model's bytes in base64. Run it after the model changes, then update
// `pinned.model` in dj-booth-voice-model.ts; test/dj-booth-voice-weights.test.ts checks the two agree.
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"

const folder = new URL("./", import.meta.url)
const name = readdirSync(folder).find((file) => file.endsWith(".onnx"))
if (!name) throw new Error("No .onnx model beside tooling/dj-booth-voice/weights.mjs")
const bytes = readFileSync(new URL(name, folder))
const sha256 = createHash("sha256").update(bytes).digest("hex")
const license = readFileSync(new URL("LICENSE", folder), "utf8").trim().split(/\r?\n/)
// Spec: a `/*!` comment, which bundlers keep, and below the data, as `shadcn add` drops a file's leading comment.
const notice = [
  "/*!",
  " * License: the voice model above is EfficientAT's mn04_as (https://github.com/fschmid56/EfficientAT), cut to 21",
  " * classes and stored as int8, under its licence:",
  " *",
  ...license.map((line) => ` * ${line}`.trimEnd()),
  " */",
]
const out = new URL("../../registry/ui/dj-booth-voice-weights.ts", import.meta.url)

writeFileSync(
  out,
  [
    `// Spec: the voice model, ${name} (${String(bytes.length)} bytes), in base64, generated from the model file.`,
    `// SHA-256 ${sha256}.`,
    "// The booth imports it only while it listens for voices, and checks it against `pinned.model` as it loads.",
    `const voiceModelBase64 = "${bytes.toString("base64")}"`,
    "",
    ...notice,
    "export { voiceModelBase64 }",
    "",
  ].join("\n"),
)
console.log(`Wrote ${out.pathname} from ${name} (${String(bytes.length)} bytes, ${sha256})`)
