import { spawnSync } from "node:child_process"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"

import { countLayers, launch, openPage, serve } from "./browser.mjs"
import { measureBundles } from "./bundle.mjs"
import { measureCounts } from "./interactions.mjs"
import { keyScenarios } from "./scenarios.mjs"
import { measure as measureVitals, showcaseTargets, summarize } from "./vitals-core.mjs"

const here = import.meta.dirname
const root = resolve(here, "..", "..")
const budgetFile = resolve(here, "budgets.json")
const update = process.argv.includes("--update")
const dirArg = process.argv.find((arg) => arg.startsWith("--dir="))
const build = dirArg ? resolve(root, dirArg.slice(6)) : resolve(here, ".builds", "ci")

const selectArg = process.argv.find((arg) => arg.startsWith("--select="))
const selection = selectArg ? JSON.parse(selectArg.slice("--select=".length)) : undefined
const selected = (kind, name) => !selection || selection[kind].includes(name)

const labelOf = (definition) => (definition.phase ? `${definition.id}:${definition.phase}` : definition.id)

if (!dirArg) {
  console.log("Building the showcase…")
  const result = spawnSync("npx", ["vite", "build", "--logLevel", "error"], {
    cwd: resolve(root, "apps", "showcase"),
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, SHOWCASE_OUT_DIR: build, SHOWCASE_KEEP_NAMES: "1", REACT_COMPILER: "" },
  })
  if (result.status !== 0) throw new Error("The showcase build failed")
}

const budgets = JSON.parse(await readFile(budgetFile, "utf8"))
const measured = { keys: {}, layers: {}, vitals: {}, bundles: {} }
const vitalsRuns = 5
const latencyRuns = 5
const server = await serve(build)
let browser = await launch()
try {
  for (const label of Object.keys(budgets.keys).filter((name) => selected("labels", name))) {
    const definition = keyScenarios.find((entry) => labelOf(entry) === label)
    if (!definition) throw new Error(`budgets.json names an unknown scenario: ${label}`)
    process.stdout.write(`  ${label}…`)
    measured.keys[label] = await measureCounts(browser, server.origin, definition, {
      latencyRuns: budgets.keys[label].paintP95 === undefined ? 0 : latencyRuns,
    })
    const { rendersMax, forcedLayoutsPerPress, paintP95, paintP95Runs } = measured.keys[label]
    const latency =
      paintP95Runs.length > 0
        ? `, key to paint p95 ${String(paintP95)} ms (runs ${String(Math.min(...paintP95Runs))} to ${String(Math.max(...paintP95Runs))})`
        : ""
    console.log(` ${String(rendersMax)} renders, ${String(forcedLayoutsPerPress)} forced${latency}`)
  }
  for (const scenario of Object.keys(budgets.layers).filter((name) => selected("layers", name))) {
    const { page, context, cdp } = await openPage(browser)
    try {
      await page.goto(`${server.origin}?demo=perf&scenario=${scenario}`)
      await page.waitForFunction(() => globalThis.perfFixture?.mounted !== undefined, undefined, { timeout: 60_000 })
      await page.waitForTimeout(budgets.layersSettleMs ?? 4000)
      measured.layers[scenario] = (await countLayers(page, cdp)).count
    } finally {
      await context.close()
    }
  }
  // Perf: the loads right after the key presses ran slower in the same browser (an LCP 50% over its median once), so
  // the cold loads get a browser of their own.
  await browser.close()
  browser = await launch()
  for (const id of Object.keys(budgets.vitals ?? {}).filter((name) => selected("vitals", name))) {
    const target = showcaseTargets.find((entry) => entry.id === id)
    if (!target) throw new Error(`budgets.json names an unknown vitals target: ${id}`)
    process.stdout.write(`  vitals ${id}…`)
    const runs = []
    for (let run = 0; run < vitalsRuns; run += 1) {
      runs.push(await measureVitals(browser, `${server.origin}${target.query}`, target, { cpu: 1, network: "4g" }))
    }
    const { cls, lcp, inputShift } = summarize(runs)
    measured.vitals[id] = { cls, lcp, inputShift }
    const lcps = runs.map((run) => Math.round(run.lcp ?? Number.NaN))
    console.log(
      ` CLS ${String(cls)}, after input ${String(inputShift)}, LCP ${String(lcp)} ms (runs ${String(Math.min(...lcps))} to ${String(Math.max(...lcps))})`,
    )
  }
} finally {
  await browser.close()
  await server.close()
}
console.log("Measuring bundles…")
measured.lazyBundles = {}
for (const row of await measureBundles({ uiSdkShare: false, items: selection?.bundles })) {
  measured.bundles[row.item] = row.gzipKB
  if (row.lazyKB > 0) measured.lazyBundles[row.item] = row.lazyKB
}

const failures = []
const rows = []
// Perf: a forced layout is an average over 20 presses: one stray layout moves it by 0.05, so it gets that much slack twice.
// A virtualized list measures the rows a scroll brings in when its scroll event lands, which varies by a frame from
// run to run: such a scenario declares its own `forcedSlack`. A large render count gets 5% for the same reason; a
// small one, like the two rows of a roving move, stays exact.
const slack = {
  "forced layouts per press": (_budget, name) => budgets.keys[name]?.forcedSlack ?? 0.1,
  "renders per press": (budget) => (budget > 20 ? Math.floor(budget * 0.05) : 0),
}
const floatingPointRoundingSlack = 1e-9

const check = (kind, name, value, budget) => {
  const ok =
    budget === undefined ? null : value <= budget + (slack[kind]?.(budget, name) ?? 0) + floatingPointRoundingSlack
  rows.push({ kind, name, value, budget: budget ?? "none", ok: ok === null ? "new" : ok ? "ok" : "OVER" })
  if (ok === false) failures.push(`${kind} ${name}: ${String(value)} over the budget of ${String(budget)}`)
}
for (const [label, counts] of Object.entries(measured.keys)) {
  check("renders per press", label, counts.rendersMax, budgets.keys[label].renders)
  check("forced layouts per press", label, counts.forcedLayoutsPerPress, budgets.keys[label].forcedLayouts)
  if (budgets.keys[label].paintP95 !== undefined)
    check("key to next paint ms, p95", label, counts.paintP95, budgets.keys[label].paintP95)
}
for (const [scenario, count] of Object.entries(measured.layers))
  check("layers", scenario, count, budgets.layers[scenario])
for (const [id, { cls, lcp, inputShift }] of Object.entries(measured.vitals)) {
  check("CLS", id, cls, budgets.vitals[id].cls)
  if (budgets.vitals[id].inputShift !== undefined)
    check("layout shift after input", id, inputShift, budgets.vitals[id].inputShift)
  check("LCP ms, slow 4G", id, lcp, budgets.vitals[id].lcp)
}
for (const [item, kb] of Object.entries(measured.bundles)) check("gzip KB", item, kb, budgets.bundles[item])
for (const [item, kb] of Object.entries(budgets.lazyBundles ?? {}).filter(([name]) => selected("bundles", name)))
  check("lazy gzip KB", item, measured.lazyBundles[item] ?? 0, kb)
for (const item of Object.keys(budgets.bundles).filter((name) => selected("bundles", name))) {
  if (!(item in measured.bundles)) failures.push(`gzip KB ${item}: in budgets.json but no longer a registry item`)
}
console.table(rows.filter((row) => row.kind !== "gzip KB" || row.ok !== "ok"))
console.log(`${String(rows.filter((row) => row.kind === "gzip KB" && row.ok === "ok").length)} bundles within budget`)

await mkdir(resolve(here, "results"), { recursive: true })
await writeFile(resolve(here, "results", "ci.json"), JSON.stringify(measured, null, 2))

if (update && selection) {
  throw new Error("--update measures everything: run it without --select")
} else if (update) {
  for (const [label, counts] of Object.entries(measured.keys)) {
    const { forcedSlack, paintP95 } = budgets.keys[label] ?? {}
    budgets.keys[label] = {
      renders: counts.rendersMax,
      forcedLayouts: counts.forcedLayoutsPerPress,
      forcedSlack,
      paintP95,
    }
  }
  for (const [scenario, count] of Object.entries(measured.layers)) budgets.layers[scenario] = count
  for (const [id, { lcp }] of Object.entries(measured.vitals)) {
    const target = showcaseTargets.find((entry) => entry.id === id)
    budgets.vitals[id] = {
      cls: 0.01,
      ...(target?.interactions ? { inputShift: 0.01 } : {}),
      lcp: Math.ceil((lcp * 1.15) / 100) * 100,
    }
  }
  budgets.bundles = Object.fromEntries(
    Object.entries(measured.bundles)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([item, kb]) => [item, Math.ceil(kb * 1.05 * 10) / 10]),
  )
  await writeFile(budgetFile, `${JSON.stringify(budgets, null, 2)}\n`)
  console.log(`Wrote ${budgetFile}`)
} else if (failures.length > 0) {
  console.error(`\nOver budget:\n${failures.join("\n")}`)
  console.error("Make it fit, or raise the budget in tooling/perf/budgets.json and say why in the commit.")
  process.exitCode = 1
} else if (rows.some((row) => row.ok === "new")) {
  console.error("\nNew items have no budget: run `bun run perf:ci --update` and commit tooling/perf/budgets.json.")
  process.exitCode = 1
}
