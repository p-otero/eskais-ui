import { execFileSync, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { describe, expect, test } from "vitest"

import { shadcn, shadcnVersion } from "../apps/site/src/release"
import { shadcnVersion as mockupShadcnVersion } from "../packages/mockup/src/version"
import { pinnedShadcnFiles, pinShadcn, SHADCN_COMMAND } from "../tooling/shadcn-pin.mjs"

const repo = resolve(import.meta.dirname, "..")
const { devDependencies } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as {
  devDependencies: { shadcn: string }
}
const pin = devDependencies.shadcn

const tracked = execFileSync("git", ["ls-files"], { cwd: repo, encoding: "utf8" }).split("\n")
const shipped = [
  ...pinnedShadcnFiles(),
  ...tracked.filter((file) => /^(?:apps\/site\/src|packages\/mockup\/(?:src|npm))\/.+\.(?:tsx?|md)$/.test(file)),
  // Spec: the landing page block's install line is sample copy for the consumer's own product, not a command of ours.
  ...tracked.filter((file) => /^public\/r\/.+\.json$/.test(file) && file !== "public/r/landing-page.json"),
]

describe("shadcn in the docs", () => {
  test("the repository pins one exact shadcn", () => {
    expect(pin).toMatch(/^\d+\.\d+\.\d+$/)
    expect(shadcnVersion).toBe(pin)
    expect(shadcn).toBe(`shadcn@${pin}`)
    expect(mockupShadcnVersion).toBe(pin)
  })

  test("no README, skill, item doc, site page or mockup message runs shadcn@latest", () => {
    // Perf: one git grep instead of reading some 850 files here; under the full suite those reads took 3 to 5 s.
    const grep = spawnSync("git", ["grep", "-l", "-F", "shadcn@latest"], { cwd: repo, encoding: "utf8" })
    expect(grep.status, grep.stderr).not.toBe(2)
    const latest = new Set(grep.stdout.split("\n"))
    expect(shipped.filter((file) => latest.has(file))).toEqual([])
  })

  test("every pinned command names the repository's version", () => {
    const stale = pinnedShadcnFiles().flatMap((file) =>
      [...readFileSync(join(repo, file), "utf8").matchAll(SHADCN_COMMAND)]
        .filter((match) => match[0] !== `shadcn@${pin}`)
        .map((match) => `${file}: ${match[0]}`),
    )
    expect(stale).toEqual([])
  })

  test("the sync rewrites latest and an older pin, and leaves other packages alone", () => {
    expect(pinShadcn("npx shadcn@latest add x; bunx --bun shadcn@4.1.0.", "4.23.0")).toBe(
      "npx shadcn@4.23.0 add x; bunx --bun shadcn@4.23.0.",
    )
    expect(pinShadcn('"@shadcn/lint": "0.2.5", shadcn@latest-ish', "4.23.0")).toBe(
      '"@shadcn/lint": "0.2.5", shadcn@latest-ish',
    )
  })
})
