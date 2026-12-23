// Spec: the App SDK adoption benchmark: existing apps moved onto App SDK step by step, and apps built on it alone. Each
// state is materialized, tested, type-checked and built; the table goes to the console and `report.md`. `--check`
// fails on a step that adds bytes without removing lines or changes behaviour against `baseline.json`; `--update`
// records the run as the baseline and writes the costs `app-sdk adopt` reads. See README.md.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"

import { here, loadApps, materialize, ownLines, root, stateDir, statesOf } from "./lib/apps.mjs"
import { lineDiff, measureBuild, registryCopied } from "./lib/measure.mjs"
import { compact, compare, patternCosts, printable, readEscapes, testingOf, writeReport } from "./lib/report.mjs"
import { costsModule, costsPath } from "./lib/costs.mjs"
import { serve } from "./lib/serve.mjs"
import { runTests, typecheck } from "./lib/verify.mjs"

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    check: { type: "boolean", default: false },
    update: { type: "boolean", default: false },
    serve: { type: "string" },
    json: { type: "boolean", default: false },
  },
})

const log = (line) => process.stderr.write(`${line}\n`)
const saved = (of) => of.dom.ms - of.after.ms

const baselinePath = join(here, "baseline.json")
const version = JSON.parse(readFileSync(join(root, "packages", "app-sdk", "package.json"), "utf8")).version

if (values.serve !== undefined) {
  const [appId, stateId] = values.serve.split(":")
  const app = loadApps([appId])[0]
  if (app === undefined) throw new Error(`No app named ${appId}`)
  const states = statesOf(app)
  const state = stateId === undefined ? states.at(-1) : states.find((candidate) => candidate.id === stateId)
  if (state === undefined) throw new Error(`${appId} has no state ${stateId}: ${states.map((s) => s.id).join(", ")}`)
  materialize(state)
  await serve(stateDir(state), { tailwind: app.tailwind === true })
} else {
  const apps = loadApps(positionals)
  const states = apps.flatMap(statesOf)
  for (const state of states) materialize(state)

  log(`Testing and type-checking ${String(states.length)} states of ${String(apps.length)} apps…`)
  const [tests, types] = await Promise.all([runTests(states), Promise.all(states.map(typecheck))])

  const results = []
  for (const [index, state] of states.entries()) {
    const app = apps.find((candidate) => candidate.id === state.app)
    log(`Building ${state.app}/${state.id}…`)
    const dir = stateDir(state)
    // oxlint-disable-next-line no-await-in-loop -- one build at a time: each Vite build uses every core already
    const build = await measureBuild(dir, { tailwind: app.tailwind === true })
    const registry = registryCopied(build.modules)
    const byName = tests.get(`${state.app}/${state.id}`) ?? {}
    const names = Object.keys(byName).toSorted()
    const previous = results.at(-1)
    const first = previous === undefined || previous.app !== state.app
    const diff = first ? { added: 0, removed: 0 } : lineDiff(stateDir(states[index - 1]), dir)
    const testing = testingOf(byName)
    results.push({
      ...state,
      lines: { own: ownLines(dir), ...diff },
      registry,
      page: build.page,
      lazy: build.lazy,
      ...(first
        ? {}
        : {
            delta: {
              raw: build.page.raw - previous.page.raw,
              gzip: build.page.gzip - previous.page.gzip,
              registryLines: registry.lines - previous.registry.lines,
              testsMoved: testing.moved.length - previous.testing.moved.length,
              testMs: saved(testing) - saved(previous.testing),
            },
          }),
      tests: {
        total: names.length,
        passed: names.filter((name) => byName[name].status === "passed").length,
        failed: names.filter((name) => byName[name].status !== "passed"),
        messages: Object.fromEntries(
          names.filter((name) => byName[name].message).map((name) => [name, byName[name].message]),
        ),
      },
      testing,
      types: types[index],
    })
  }

  const escapeReads = apps.map(readEscapes)
  const escapes = escapeReads.flatMap((read) => read.entries)
  const costs = patternCosts(results)
  const whole = positionals.length === 0
  if (whole) writeFileSync(join(here, "report.md"), writeReport({ apps, results, escapes, costs, version }))

  if (values.json) process.stdout.write(`${JSON.stringify({ results, escapes, costs }, undefined, 2)}\n`)
  else console.table(printable(results))
  for (const state of results)
    for (const [name, message] of Object.entries(state.tests.messages))
      log(`  ${state.app}/${state.id} ✗ ${name}\n    ${message.replaceAll("\n", "\n    ")}`)
  for (const state of results) for (const line of state.types.first) log(`  ${state.app}/${state.id} ${line}`)

  const baseline = (() => {
    try {
      return JSON.parse(readFileSync(baselinePath, "utf8"))
    } catch {
      return undefined
    }
  })()

  if (values.update) {
    if (!whole) throw new Error("--update measures every app: run it without naming apps")
    const next = {
      version,
      states: Object.fromEntries(results.map((state) => [`${state.app}/${state.id}`, compact(state)])),
      costs,
    }
    writeFileSync(baselinePath, `${JSON.stringify(next, undefined, 2)}\n`)
    writeFileSync(costsPath, costsModule(costs, version))
    log(`Wrote baseline.json, report.md and ${costsPath.slice(root.length + 1)}.`)
  }

  const { errors, notes } = compare(
    results,
    baseline === undefined
      ? undefined
      : {
          ...baseline,
          states: Object.fromEntries(
            Object.entries(baseline.states).filter(([key]) => whole || positionals.includes(key.split("/")[0])),
          ),
        },
    escapeReads.flatMap((read) => read.problems),
  )
  if (!values.update) {
    if (
      whole &&
      baseline !== undefined &&
      readFileSync(costsPath, "utf8") !== costsModule(baseline.costs, baseline.version)
    )
      errors.push(`${costsPath.slice(root.length + 1)} isn't what baseline.json gives: run with --update`)
    for (const note of notes) log(`note: ${note}`)
    for (const error of errors) log(`${values.check ? "error" : "warning"}: ${error}`)
    if (values.check && errors.length > 0) {
      log(
        `${String(errors.length)} change(s) against the baseline. If they're intended, run with --update and commit baseline.json.`,
      )
      process.exitCode = 1
    }
  }
}
