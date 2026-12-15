import { execFile } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, test } from "vitest"

import budget from "../tooling/fixed-waits.json"

type Report = { diagnostics: { filename: string }[] }
type Override = { files: string[]; rules: Record<string, unknown> }

const run = promisify(execFile)
const rule = "eskais/no-fixed-wait"
const dir = mkdtempSync(join(tmpdir(), "eskais-fixed-waits-"))
const found = new Map<string, number>()

// Spec: the rule alone, over every browser check, the ones the repo's config exempts included.
beforeAll(async () => {
  const config = join(dir, "only-fixed-waits.json")
  writeFileSync(
    config,
    JSON.stringify({
      plugins: [],
      jsPlugins: [resolve("tooling/oxlint-plugin-eskais/index.js").replaceAll("\\", "/")],
      categories: { correctness: "off" },
      rules: { [rule]: "error" },
    }),
  )
  const args = [resolve("node_modules/oxlint/bin/oxlint"), "-c", config, "--format", "json", "tooling"]
  const output = await run(process.execPath, args, { maxBuffer: 16 * 1024 * 1024 }).then(
    ({ stdout }) => stdout,
    (error: { stdout: string }) => error.stdout,
  )
  const report = JSON.parse(output) as Report
  for (const { filename } of report.diagnostics) {
    const file = relative(process.cwd(), resolve(filename)).replaceAll("\\", "/")
    found.set(file, (found.get(file) ?? 0) + 1)
  }
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test("each check waits a fixed time as often as its budget says: fewer lowers the budget, never more", () => {
  expect(Object.fromEntries([...found].toSorted(([a], [b]) => a.localeCompare(b, "en")))).toEqual(budget)
})

test("the lint exempts exactly the checks that still have a budget, so a check without one can't gain a wait", () => {
  const { overrides } = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as { overrides: Override[] }
  const exempt = overrides.find(({ rules }) => rules[rule] === "off")?.files ?? []
  expect(exempt.toSorted((a, b) => a.localeCompare(b, "en"))).toEqual(
    Object.keys(budget).toSorted((a, b) => a.localeCompare(b, "en")),
  )
})
