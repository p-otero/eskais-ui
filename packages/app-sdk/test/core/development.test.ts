import { readFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { resolve } from "node:path"
import { runInNewContext } from "node:vm"

import { expect, test, vi } from "vitest"

const source = readFileSync(resolve(import.meta.dirname, "..", "..", "src", "core", "development.ts"), "utf8")

// Spec: the module as a bundler leaves it: `define` swaps the literal `process.env.NODE_ENV`, in a page with no `process`.
function bundled(nodeEnv: string | undefined) {
  const outputText = `${stripTypeScriptTypes(source).replaceAll("export ", "")}\nexports.warnInDevelopment = warnInDevelopment`
  const code =
    nodeEnv === undefined ? outputText : outputText.replaceAll("process.env.NODE_ENV", JSON.stringify(nodeEnv))
  const warn = vi.fn()
  const exports: Record<string, unknown> = {}
  runInNewContext(code, { exports, console: { warn } })
  const warnInDevelopment: unknown = exports.warnInDevelopment
  if (typeof warnInDevelopment !== "function") throw new Error("development.ts exports no warnInDevelopment")
  Reflect.apply(warnInDevelopment, undefined, ["slow read"])
  return warn.mock.calls.length
}

test("a production bundle says nothing; a development one, and a page nothing bundled, warn", () => {
  expect(bundled("production")).toBe(0)
  expect(bundled("development")).toBe(1)
  expect(bundled(undefined)).toBe(1)
})
