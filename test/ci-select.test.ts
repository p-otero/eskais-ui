import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { checks } from "../tooling/ci/checks.mjs"
import { buildGraph, root } from "../tooling/ci/graph.mjs"
import { partsOf, perfParts } from "../tooling/perf/parts.mjs"
import { checkCoverage, derivedGlobals, registryItems, select } from "../tooling/ci/select.mjs"

const graph = buildGraph()
// Perf: every selection reads the same few hundred files; the tests read each once.
const contents = new Map<string, string>()
const read = (file: string) => {
  const known = contents.get(file)
  if (known !== undefined) return known
  const text = readFileSync(resolve(root, file), "utf8")
  contents.set(file, text)
  return text
}
const modified = (...paths: string[]) => select({ graph, read, changed: paths.map((path) => ({ status: "M", path })) })
const allChecks = (suite: "showcase" | "compiler") =>
  checks.filter((check) => check.suites.includes(suite)).map((check) => check.id)

describe("CI selection", () => {
  it("runs everything for a theme change", () => {
    const plan = modified("registry/styles/theme.css")
    expect(plan.full).toBe(true)
    expect(plan.reasons).toEqual(["registry/styles/theme.css is a global trigger"])
    expect(plan.tests).toBe("all")
    expect(plan.perf).toBe("all")
    expect(plan.checks.showcase).toEqual(allChecks("showcase"))
    expect(plan.checks.compiler).toEqual(allChecks("compiler"))
    expect(Object.values(plan.jobs).every(Boolean)).toBe(true)
  })

  it.each([
    "package.json",
    "bun.lock",
    "tsconfig.json",
    ".oxlintrc.json",
    "tooling/oxlint-plugin-eskais/index.js",
    "vitest.config.ts",
    ".github/workflows/ci.yml",
    "tooling/showcase-browser.mjs",
    "apps/showcase/src/main.tsx",
  ])("runs everything for %s", (path) => {
    expect(modified(path).full).toBe(true)
  })

  it("runs a check for the demo its script opens on a hash route", () => {
    const { coverage } = checkCoverage(graph, read)
    expect(coverage.get("page-copilot")?.demos).toContain("page-copilot")
  })

  it("runs everything for a module most items import, found from the graph", () => {
    const registry = registryItems(read)
    const shared = derivedGlobals(graph, registry).map((entry) => entry.file)
    expect(shared).toContain("registry/lib/utils.ts")
    expect(shared).toContain("registry/ui/button.tsx")
    expect(shared).not.toContain("registry/ui/prism-picker.tsx")
    expect(modified("registry/ui/button.tsx").full).toBe(true)
  })

  it("runs everything when asked, for a deleted file and for a file no rule covers", () => {
    expect(select({ graph, read, changed: [], full: "a push to main" }).full).toBe(true)
    expect(select({ graph, read, changed: [{ status: "D", path: "registry/ui/kbd.tsx" }] }).full).toBe(true)
    expect(modified("tooling/some-new-script.mjs").reasons).toEqual(["no rule covers tooling/some-new-script.mjs"])
  })

  it("runs a component's checks, tests, perf scenarios and bundles, and nothing unrelated", () => {
    const plan = modified("registry/ui/prism-picker.tsx")
    expect(plan.full).toBe(false)
    expect(plan.checks.showcase).toEqual(["prism"])
    expect(plan.checks.compiler).toEqual(["prism"])
    expect(plan.tests).toContain("test/prism-picker.test.tsx")
    expect(plan.tests).not.toContain("test/button.test.tsx")
    expect(plan.perf).toMatchObject({ labels: ["prism-picker"], bundles: ["prism-picker"], vitals: [] })
    expect(plan.jobs).toMatchObject({ consumer: true, site: true, mockup: false, next: false, perf: true })
  })

  it("runs the checks of the items that depend on a component", () => {
    const plan = modified("registry/ui/tabs.tsx")
    expect(plan.items).toEqual(expect.arrayContaining(["tabs", "markdown-view", "code-block", "diff-view"]))
    expect(plan.checks.showcase).toEqual(expect.arrayContaining(["document-workspace", "find", "contrast"]))
    expect(plan.checks.showcase).not.toContain("prism")
    expect(plan.checks.showcase).not.toContain("markdown")
    expect(plan.perf).toMatchObject({ bundles: expect.arrayContaining(["markdown-view", "code-block"]) })
  })

  it("runs a check whose script changed, and only that one", () => {
    const plan = modified("tooling/live-sky-check.mjs")
    expect(plan.checks).toEqual({ showcase: ["live-sky"], compiler: [] })
    expect(plan.jobs).toMatchObject({ consumer: false, site: false, perf: false })
  })

  it("runs only the site and the formatter for docs", () => {
    const plan = modified("README.md", "docs/perf/REPORT.md")
    expect(plan.full).toBe(false)
    expect(plan.tests).toEqual([])
    expect(plan.shards).toEqual([])
    expect(plan.jobs).toEqual({
      consumer: false,
      mockup: false,
      site: true,
      next: false,
      adoption: false,
      perf: false,
      screenshots: false,
    })
  })

  it("runs the package jobs, on Linux and Windows, only for the packages", () => {
    expect(modified("packages/mockup/src/cli.ts").jobs).toMatchObject({ mockup: true, consumer: true })
    expect(modified("packages/app-sdk/src/index.ts").jobs).toMatchObject({ mockup: true, next: true })
    expect(modified("registry/ui/prism-picker.tsx").jobs.mockup).toBe(false)
  })

  it("runs the adoption benchmark for App SDK, the registry's modules and the benchmark", () => {
    expect(modified("packages/app-sdk/src/index.ts").jobs.adoption).toBe(true)
    expect(modified("registry/ui/prism-picker.tsx").jobs.adoption).toBe(true)
    expect(modified("tooling/app-sdk-adoption/lib/report.mjs").jobs.adoption).toBe(true)
    expect(modified("apps/site/src/guides/app-sdk.tsx").jobs.adoption).toBe(false)
  })

  it("runs a changed test and the tests that read the repository's files", () => {
    const plan = modified("test/prism-picker.test.tsx")
    expect(plan.tests).toContain("test/prism-picker.test.tsx")
    expect(plan.tests).toContain("test/unsafe-casts.test.ts")
    expect(plan.shards).toEqual([])
  })

  it("adds the items whose registry.json entry changed", () => {
    const current = read("registry.json")
    const before = current.replace('"name": "prism-picker"', '"name": "prism-picker", "title": "Before"')
    const plan = select({ graph, read, changed: [{ status: "M", path: "registry.json" }], base: () => before })
    expect(plan.items).toContain("prism-picker")
    expect(plan.perf).toMatchObject({ bundles: expect.arrayContaining(["prism-picker"]) })
  })

  it("runs the perf budgets in parts that add up to the whole", () => {
    const kinds = Object.values(perfParts).flat()
    expect(new Set(kinds).size).toBe(kinds.length)
    const sections: Record<string, unknown> = JSON.parse(read("tooling/perf/budgets.json"))
    const kindOf: Record<string, string> = { keys: "labels", lazyBundles: "bundles" }
    const budgeted = Object.keys(sections)
      .filter((section) => typeof sections[section] === "object")
      .map((section) => kindOf[section] ?? section)
    expect(new Set(budgeted)).toEqual(new Set(kinds))
    const { perf } = modified("registry/ui/prism-picker.tsx")
    const selected = Object.entries(perf).flatMap(([kind, names]) => (Array.isArray(names) ? [kind] : []))
    expect(new Set(selected)).toEqual(new Set(kinds))
    expect(modified("registry/styles/theme.css").perfParts).toEqual(["keys", "loads", "sizes"])
    expect(modified("tooling/perf/scenarios.mjs").perfParts).toEqual(["keys", "loads", "sizes"])
  })

  it("starts only the perf parts with something to measure", () => {
    expect(modified("registry/ui/prism-picker.tsx").perfParts).toEqual(["keys", "sizes"])
    const docs = modified("docs/testing.md")
    expect(docs.perfParts).toEqual([])
    expect(docs.jobs.perf).toBe(false)
    expect(partsOf({ labels: [], vitals: ["shell"], bundles: [] })).toEqual(["loads"])
    expect(() => partsOf({ frames: ["board"] })).toThrow("No part of perf:ci measures frames")
  })

  it("has a job per perf part, which the required check waits for", () => {
    const workflow = read(".github/workflows/ci.yml")
    expect(workflow).toContain("part: ${{ fromJSON(needs.plan.outputs.perf-parts) }}")
    expect(workflow).toContain("name: perf-ci-${{ matrix.part }}")
    expect(workflow).toMatch(/needs: \[plan,[^\]]*\bperf\b[^\]]*\]/)
    expect(workflow).toContain('if [ -n "$PERF_PLANNED" ] && [ "$PERF" != success ]; then exit 1; fi')
  })
})
