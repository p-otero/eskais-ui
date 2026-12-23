import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"
import { z } from "zod"

import { adoptReport, type AdoptReport } from "../../src/cli/adopt.ts"
import { measuredOn, patternCosts } from "../../src/cli/adopt-costs.ts"
import { adoptPieces, AdoptPattern, type PatternCost } from "../../src/cli/adopt-patterns.ts"
import { main } from "../../src/cli/cli.ts"

const benchmark = join(import.meta.dirname, "..", "..", "..", "..", "tooling", "app-sdk-adoption")

const costSchema = z.object({
  lines: z.number(),
  gzip: z.number(),
  raw: z.number(),
  registryLines: z.number(),
  testsMoved: z.number(),
  testMs: z.number(),
  samples: z.array(z.string()),
})
const stateSchema = z.object({
  lines: z.object({ added: z.number(), removed: z.number() }),
  page: z.object({ gzip: z.number() }),
})
const baselineSchema = z.object({
  version: z.string(),
  states: z.record(z.string(), stateSchema),
  costs: z.partialRecord(z.enum(AdoptPattern), costSchema),
})
const appSchema = z.object({
  id: z.string(),
  steps: z.array(z.object({ id: z.string(), patterns: z.array(z.enum(AdoptPattern)) })),
})

const readJson = (...path: string[]): unknown => JSON.parse(readFileSync(join(benchmark, ...path), "utf8"))
const baseline = baselineSchema.parse(readJson("baseline.json"))
const appOf = (id: string) => appSchema.parse(readJson("apps", id, "app.json"))
const scan = (id: string) => adoptReport(["src", "index.html"], join(benchmark, "apps", id))

async function printed(cwd: string, ...args: string[]) {
  const lines: string[] = []
  const code = await main(["adopt", ...args], cwd, (line) => lines.push(line))
  return { code, text: lines.join("\n") }
}

function contents(dir: string): Record<string, number> {
  const files: Record<string, number> = {}
  for (const entry of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, entry)
    if (statSync(path).isFile()) files[entry] = statSync(path).mtimeMs
  }
  return files
}

// Spec: the benchmark's verdict on a whole migration: fewer lines, or no more bytes.
function migrationPaysOff(id: string) {
  const states = Object.entries(baseline.states).filter(([key]) => key.startsWith(`${id}/`))
  const net = states.reduce((sum, [, state]) => sum + state.lines.added - state.lines.removed, 0)
  const gzip = states.at(-1)![1].page.gzip - states[0]![1].page.gzip
  return net < 0 || gzip <= 0
}

describe("app-sdk adopt", () => {
  it("reads the costs the benchmark measured on this version", () => {
    expect(measuredOn).toBe(baseline.version)
    expect(Object.keys(patternCosts).toSorted()).toEqual(Object.keys(baseline.costs).toSorted())
    for (const pattern of Object.values(AdoptPattern)) {
      const measured = baseline.costs[pattern]
      expect(patternCosts[pattern]).toEqual(measured && { ...measured, samples: measured.samples.length })
    }
  })

  it.each(["a-fetch-crud", "b-tanstack-query", "c-aggregate-rpc"])(
    "finds in %s, before any step, the patterns its steps replace, at what they cost there",
    (id) => {
      const app = appOf(id)
      const report: AdoptReport = scan(id)
      const replaced = new Set(
        app.steps.flatMap((step) => step.patterns).filter((pattern) => pattern !== AdoptPattern.dataLayer),
      )
      const measured = report.findings.filter((finding) => finding.cost !== undefined)
      expect(measured.map((finding) => finding.pattern).toSorted()).toEqual([...replaced].toSorted())
      for (const finding of measured) {
        const steps = app.steps
          .filter((step) => step.patterns.includes(finding.pattern))
          .map((step) => `${id}/${step.id}`)
        expect(baseline.costs[finding.pattern]?.samples).toEqual(expect.arrayContaining(steps))
        expect(finding.places.length).toBeGreaterThan(0)
      }
      expect(report.adopted).toBe(false)
      expect(report.floor).toEqual(patternCosts[AdoptPattern.dataLayer])
      const costs = [report.floor!, ...measured.map((finding) => finding.cost!)]
      const sum = (of: (cost: PatternCost) => number) => costs.reduce((total, cost) => total + of(cost), 0)
      expect(report.total).toMatchObject({
        lines: sum((cost) => cost.lines),
        gzip: sum((cost) => cost.gzip),
        raw: sum((cost) => cost.raw),
        registryLines: sum((cost) => cost.registryLines),
        testMs: sum((cost) => cost.testMs),
      })
      expect(report.total.testsMoved).toBeCloseTo(
        sum((cost) => cost.testsMoved),
        1,
      )
      expect(report.paysOff).toBe(migrationPaysOff(id))
    },
  )

  it("names the piece for what no step replaced, without a cost", () => {
    const etag = scan("c-aggregate-rpc").findings.find((finding) => finding.pattern === AdoptPattern.etagRead)
    expect(etag).toMatchObject({ piece: adoptPieces.etagRead, cost: undefined, paysOff: undefined })
  })

  it("leaves an app built on App SDK alone", () => {
    expect(scan("d-back-office")).toMatchObject({ adopted: true, floor: undefined, findings: [] })
  })

  it("prints the same report as JSON, edits nothing, and answers 2 to a usage error", async () => {
    const dir = join(benchmark, "apps", "a-fetch-crud")
    const before = contents(dir)
    const json = await printed(dir, "src", "index.html", "--json")
    expect(json.code).toBe(0)
    expect(JSON.parse(json.text)).toEqual(JSON.parse(JSON.stringify(scan("a-fetch-crud"))))
    const text = await printed(dir, "src", "index.html")
    expect(text.code).toBe(0)
    expect(text.text).toContain("src/tickets-page.tsx:16")
    expect(text.text).toMatch(/^Total: .*: pays off$/mu)
    expect(contents(dir)).toEqual(before)
    expect((await printed(dir, "--fix")).code).toBe(2)
    expect((await printed(dir, "nowhere")).code).toBe(2)
  })
})
