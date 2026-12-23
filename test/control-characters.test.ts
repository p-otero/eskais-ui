import { readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

import { filesMatching } from "./git-grep.ts"

const root = join(import.meta.dirname, "..")
const folders = ["registry", "apps", "tooling", "test"]
const binary = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|pdf|zip|gz|glb|onnx|docx|xlsx|xls)$/i
// Spec: the control characters, other than tab, LF and CR, that make git treat a file as binary.
const control = String.raw`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`

// Perf: searched before a test's clock starts.
const matching = filesMatching(["--perl-regexp"], control, folders)

test("source files hold no raw control characters other than tab, LF and CR", () => {
  const found = matching
    .filter((file) => !binary.test(file))
    .flatMap((file) =>
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .flatMap((line, index) => {
          const match = new RegExp(control).exec(line)
          if (!match) return []
          const code = match[0].codePointAt(0)!.toString(16).padStart(4, "0")
          return [`${file}:${index + 1}: U+${code}, write it as an escape sequence`]
        }),
    )
  expect(found).toEqual([])
})

test("the search finds a control character where there is one", () => {
  expect(matching.some((file) => binary.test(file))).toBe(true)
})
