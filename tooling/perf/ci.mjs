import { spawnSync } from "node:child_process"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"

import { countLayers, launch, openPage, serve } from "./browser.mjs"
import { measureAppSdkEntries } from "./app-sdk-entries.mjs"
import { measureBundles } from "./bundle.mjs"
import { firstScreens, measureFirstScreen } from "./first-screen.mjs"
import { withHeadroom } from "./headroom.mjs"
import { measureCounts } from "./interactions.mjs"
import { perfParts } from "./parts.mjs"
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
const part = process.argv.find((arg) => arg.startsWith("--part="))?.slice("--part=".length)
if (part !== undefined && !Object.hasOwn(perfParts, part)) {
  throw new Error(`--part=${part}: it's one of ${Object.keys(perfParts).join(", ")}`)
}
if (update && (selection || part)) {
  throw new Error("--update measures everything: run it without --select or --part")
}
const inPart = (kind) => !part || perfParts[part].includes(kind)
const selected = (kind, name) => inPart(kind) && (!selection || selection[kind].includes(name))

const labelOf = (definition) => (definition.phase ? `${definition.id}:${definition.phase}` : definition.id)

const budgets = JSON.parse(await readFile(budgetFile, "utf8"))
const measured = { keys: {}, layers: {}, firstScreens: {}, vitals: {}, bundles: {}, appSdkEntries: {} }
const vitalsRuns = 5
const costRuns = 5
const namesOf = (section, kind = section) => Object.keys(budgets[section]).filter((name) => selected(kind, name))
const labels = namesOf("keys", "labels")
const layers = namesOf("layers")
const screens = namesOf("firstScreens")
const vitals = namesOf("vitals")

function buildShowcase() {
  console.log("Building the showcase…")
  const result = spawnSync("npx", ["vite", "build", "--logLevel", "error", "--emptyOutDir"], {
    cwd: resolve(root, "apps", "showcase"),
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, SHOWCASE_OUT_DIR: build, SHOWCASE_KEEP_NAMES: "1", REACT_COMPILER: "" },
  })
  if (result.status !== 0) throw new Error("The showcase build failed")
}

async function measureShowcase() {
  const server = await serve(build)
  let browser = await launch()
  try {
    for (const label of labels) {
      const definition = keyScenarios.find((entry) => labelOf(entry) === label)
      if (!definition) throw new Error(`budgets.json names an unknown scenario: ${label}`)
      process.stdout.write(`  ${label}…`)
      measured.keys[label] = await measureCounts(browser, server.origin, definition, {
        costRuns: budgets.keys[label].pressCpuShare === undefined ? 0 : costRuns,
        label,
      })
      const { rendersMax, rendersSettledMax, idleCommits, forcedLayoutsPerPress, pressCpuShare, pressCpuShareRuns } =
        measured.keys[label]
      const cost =
        pressCpuShareRuns.length > 0
          ? `, a press's CPU p95 ${String(pressCpuShare)} of the reference render (runs ${String(Math.min(...pressCpuShareRuns))} to ${String(Math.max(...pressCpuShareRuns))})`
          : ""
      console.log(
        ` ${String(rendersMax)} renders, ${String(rendersSettledMax)} until settled, ${String(idleCommits)} idle commits, ${String(forcedLayoutsPerPress)} forced${cost}`,
      )
    }
    for (const scenario of layers) {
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
    for (const id of screens) {
      const target = firstScreens.find((entry) => entry.id === id)
      if (!target) throw new Error(`budgets.json names an unknown first screen: ${id}`)
      process.stdout.write(`  first screen ${id}…`)
      const { headerCommits, nodes } = await measureFirstScreen(browser, server.origin, target)
      measured.firstScreens[id] = { headerCommits, nodes }
      console.log(` header ${String(headerCommits)} commits after the frame, ${String(nodes)} nodes`)
    }
    for (const id of vitals) {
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
}

if (labels.length + layers.length + screens.length + vitals.length > 0) {
  if (!dirArg) buildShowcase()
  await measureShowcase()
}
measured.lazyBundles = {}
if (inPart("bundles")) {
  console.log("Measuring bundles…")
  for (const row of await measureBundles({ uiSdkShare: false, items: selection?.bundles })) {
    measured.bundles[row.item] = row.gzipKB
    if (row.lazyKB > 0) measured.lazyBundles[row.item] = row.lazyKB
  }
}
const appSdkEntries = Object.keys(budgets.appSdkEntries ?? {}).filter((name) => selected("appSdkEntries", name))
if (inPart("appSdkEntries") && (!selection || appSdkEntries.length > 0)) {
  console.log("Measuring App SDK entries…")
  for (const row of await measureAppSdkEntries()) {
    if (selected("appSdkEntries", row.entry)) measured.appSdkEntries[row.entry] = row.gzipKB
  }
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
  // Perf: a part that arrives a commit later than in another run draws its place first, a few nodes of thousands.
  "nodes made by a cold load": (budget) => Math.floor(budget * 0.05),
  "renders per press until settled": (budget) => (budget > 20 ? Math.floor(budget * 0.05) : 0),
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
  check("renders per press until settled", label, counts.rendersSettledMax, budgets.keys[label].rendersSettled)
  check(
    "commits in the idle second after the last press",
    label,
    counts.idleCommits,
    budgets.keys[label].idleCommits ?? 0,
  )
  check("forced layouts per press", label, counts.forcedLayoutsPerPress, budgets.keys[label].forcedLayouts)
  if (budgets.keys[label].pressCpuShare !== undefined)
    check("press CPU p95 / reference render", label, counts.pressCpuShare, budgets.keys[label].pressCpuShare)
}
for (const [scenario, count] of Object.entries(measured.layers))
  check("layers", scenario, count, budgets.layers[scenario])
for (const [id, { headerCommits, nodes }] of Object.entries(measured.firstScreens)) {
  check("commits from the app's frame to a screen's header", id, headerCommits, budgets.firstScreens[id].headerCommits)
  check("nodes made by a cold load", id, nodes, budgets.firstScreens[id].nodes)
}
for (const [id, { cls, lcp, inputShift }] of Object.entries(measured.vitals)) {
  check("CLS", id, cls, budgets.vitals[id].cls)
  if (budgets.vitals[id].inputShift !== undefined)
    check("layout shift after input", id, inputShift, budgets.vitals[id].inputShift)
  // Spec: LCP on the slow 4G profile is the transfer, which the gzip budgets hold exactly, and the render, whose wall
  // time a busy machine stretches without the page doing more. It is shown, not judged.
  rows.push({ kind: "LCP ms, slow 4G (shown)", name: id, value: lcp, budget: "none", ok: "shown" })
}
for (const [item, kb] of Object.entries(measured.bundles)) check("gzip KB", item, kb, budgets.bundles[item])
for (const [item, kb] of Object.entries(measured.lazyBundles))
  check("lazy gzip KB", item, kb, budgets.lazyBundles[item])
for (const [entry, kb] of Object.entries(measured.appSdkEntries))
  check("App SDK entry gzip KB", entry, kb, budgets.appSdkEntries?.[entry])
for (const entry of appSdkEntries) {
  if (!(entry in measured.appSdkEntries)) failures.push(`App SDK entry gzip KB ${entry}: no longer measured`)
}
for (const item of Object.keys(budgets.bundles).filter((name) => selected("bundles", name))) {
  if (!(item in measured.bundles)) failures.push(`gzip KB ${item}: in budgets.json but no longer a registry item`)
}
const sizeBudgets = (sizes) =>
  Object.fromEntries(
    Object.entries(sizes)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([item, kb]) => [item, withHeadroom(kb)]),
  )
const isQuiet = ({ kind, ok }) => ok === "ok" && (kind === "gzip KB" || kind === "lazy gzip KB")
console.table(rows.filter((row) => !isQuiet(row)))
console.log(`${String(rows.filter(isQuiet).length)} bundle sizes within budget`)

await mkdir(resolve(here, "results"), { recursive: true })
await writeFile(resolve(here, "results", "ci.json"), JSON.stringify(measured, null, 2))

if (update) {
  for (const [label, counts] of Object.entries(measured.keys)) {
    const { forcedSlack, pressCpuShare } = budgets.keys[label] ?? {}
    budgets.keys[label] = {
      renders: counts.rendersMax,
      rendersSettled: counts.rendersSettledMax,
      forcedLayouts: counts.forcedLayoutsPerPress,
      forcedSlack,
      pressCpuShare,
    }
  }
  for (const [scenario, count] of Object.entries(measured.layers)) budgets.layers[scenario] = count
  budgets.firstScreens = measured.firstScreens
  for (const id of Object.keys(measured.vitals)) {
    const target = showcaseTargets.find((entry) => entry.id === id)
    budgets.vitals[id] = { cls: 0.01, ...(target?.interactions ? { inputShift: 0.01 } : {}) }
  }
  budgets.bundles = sizeBudgets(measured.bundles)
  budgets.lazyBundles = sizeBudgets(measured.lazyBundles)
  budgets.appSdkEntries = Object.fromEntries(
    Object.entries(measured.appSdkEntries).map(([entry, kb]) => [entry, withHeadroom(kb)]),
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
