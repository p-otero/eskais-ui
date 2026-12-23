import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { AppKind, lineCount } from "./apps.mjs"
import { TestTier } from "./verify.mjs"

const driftAllowed = (bytes) => Math.round(Math.abs(bytes) * 0.01) + 64

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`
const signedKb = (bytes) => `${bytes > 0 ? "+" : bytes < 0 ? "−" : "±"}${(Math.abs(bytes) / 1024).toFixed(1)} KB`
const signed = (count) => `${count > 0 ? "+" : count < 0 ? "−" : "±"}${String(Math.abs(count))}`

/** A step pays off when it removes more lines than it adds, or when it costs no bytes. */
export const paysOff = (state) =>
  state.delta === undefined || state.delta.gzip <= 0 || state.lines.removed > state.lines.added

// Spec: one escape per line: "- [tag] I had to … by hand because … (`path:line`)", the path from the app's folder.
const escapeLine = /^- \[([a-z0-9-]+)\] (.+?) \(`([^`]+):(\d+)`\)$/

/** An app's `ESCAPES.md`, entry by entry, each checked against the file and line it names. */
export function readEscapes(app) {
  const path = join(app.dir, "ESCAPES.md")
  if (!existsSync(path)) return { entries: [], problems: [] }
  const entries = []
  const problems = []
  for (const [index, line] of readFileSync(path, "utf8").split("\n").entries()) {
    if (!line.startsWith("- [")) continue
    const match = escapeLine.exec(line.trim())
    if (match === null) {
      problems.push(`${app.id}/ESCAPES.md:${String(index + 1)}: write it as - [tag] what and why (\`path:line\`)`)
      continue
    }
    const [, tag, text, file, at] = match
    const target = join(app.dir, file)
    if (!existsSync(target) || lineCount(readFileSync(target, "utf8")) < Number(at))
      problems.push(`${app.id}/ESCAPES.md:${String(index + 1)}: ${file}:${at} doesn't exist`)
    entries.push({ app: app.id, tag, text, file, line: Number(at) })
  }
  return { entries, problems }
}

/** Escapes by tag: in two apps or more a candidate primitive, in one a composition. */
export function groupEscapes(entries) {
  const groups = new Map()
  for (const entry of entries) {
    const group = groups.get(entry.tag) ?? { tag: entry.tag, apps: new Set(), entries: [] }
    group.apps.add(entry.app)
    group.entries.push(entry)
    groups.set(entry.tag, group)
  }
  return [...groups.values()]
    .map((group) => ({ ...group, apps: [...group.apps].toSorted(), primitive: group.apps.size >= 2 }))
    .toSorted(
      (a, b) => b.apps.length - a.apps.length || b.entries.length - a.entries.length || a.tag.localeCompare(b.tag),
    )
}

const mean = (list, key) => Math.round(list.reduce((sum, sample) => sum + sample[key], 0) / list.length)

/**
 * What each pattern `app-sdk adopt` finds cost in the migrations: each step's change shared among its patterns, then
 * the mean of those steps.
 */
export function patternCosts(results) {
  const samples = new Map()
  for (const state of results)
    if (state.delta !== undefined)
      for (const pattern of state.patterns) {
        const share = state.patterns.length
        const list = samples.get(pattern) ?? []
        list.push({
          lines: Math.round((state.lines.added - state.lines.removed) / share),
          gzip: Math.round(state.delta.gzip / share),
          raw: Math.round(state.delta.raw / share),
          registryLines: Math.round(state.delta.registryLines / share),
          testsMoved: state.delta.testsMoved / share,
          testMs: state.delta.testMs / share,
          from: `${state.app}/${state.id}`,
        })
        samples.set(pattern, list)
      }
  return Object.fromEntries(
    [...samples.entries()]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([pattern, list]) => [
        pattern,
        {
          lines: mean(list, "lines"),
          gzip: mean(list, "gzip"),
          raw: mean(list, "raw"),
          registryLines: mean(list, "registryLines"),
          testsMoved: Math.round((list.reduce((sum, sample) => sum + sample.testsMoved, 0) / list.length) * 10) / 10,
          testMs: mean(list, "testMs"),
          samples: list.map((sample) => sample.from),
        },
      ]),
  )
}

// Spec: a failing test's time is mostly its wait running out, so only passing tests count toward a suite's time.
const sumMs = (tests) => Math.round(tests.reduce((sum, test) => sum + (test.status === "passed" ? test.ms : 0), 0))

/**
 * Where a state's tests run. A DOM test moves to the headless layer when a passing headless test of the same title
 * checks what it checks; the DOM suite stays whole, as the behaviour every state must keep. Times are of passing tests.
 */
export function testingOf(byName) {
  const tests = Object.values(byName)
  const dom = tests.filter((test) => test.tier === TestTier.dom)
  const headless = tests.filter((test) => test.tier === TestTier.headless)
  const twins = new Set(headless.filter((test) => test.status === "passed").map((test) => test.title))
  const stays = dom.filter((test) => !twins.has(test.title))
  return {
    dom: { count: dom.length, ms: sumMs(dom) },
    headless: { count: headless.length, ms: sumMs(headless) },
    moved: dom
      .filter((test) => twins.has(test.title))
      .map((test) => test.title)
      .toSorted(),
    stays: { count: stays.length, ms: sumMs(stays) },
    after: { ms: sumMs(stays) + sumMs(headless) },
  }
}

const stateKey = (state) => `${state.app}/${state.id}`

/** The baseline's form of a result: what `--check` compares. */
export function compact(state) {
  return {
    title: state.title,
    lines: state.lines,
    registryLines: state.registry.lines,
    page: state.page,
    ...(state.delta === undefined ? {} : { delta: state.delta }),
    tests: { passed: state.tests.passed, total: state.tests.total, failed: state.tests.failed },
    testing: {
      dom: state.testing.dom.count,
      headless: state.testing.headless.count,
      moved: state.testing.moved,
      ms: { dom: state.testing.dom.ms, after: state.testing.after.ms },
    },
    types: state.types.errors,
  }
}

/** What changed against the baseline: `errors` fail `--check`, `notes` are improvements to record with `--update`. */
export function compare(results, baseline, escapeProblems) {
  const errors = [...escapeProblems]
  const notes = []
  const known = baseline?.states ?? {}
  for (const state of results) {
    const key = stateKey(state)
    const before = known[key]
    if (before === undefined) {
      errors.push(`${key}: not in the baseline; measure it with --update`)
      continue
    }
    const newlyFailed = state.tests.failed.filter((name) => !before.tests.failed.includes(name))
    for (const name of newlyFailed) errors.push(`${key}: behaviour changed, "${name}" fails`)
    const fixed = before.tests.failed.filter((name) => !state.tests.failed.includes(name))
    for (const name of fixed) notes.push(`${key}: "${name}" passes now`)
    if (state.tests.total < before.tests.total)
      errors.push(`${key}: ${String(before.tests.total - state.tests.total)} tests fewer than the baseline`)
    const lost = (before.testing?.moved ?? []).filter((title) => !state.testing.moved.includes(title))
    for (const title of lost) errors.push(`${key}: "${title}" needs the DOM again; its headless test is gone or fails`)
    const gained = state.testing.moved.filter((title) => !(before.testing?.moved ?? []).includes(title))
    for (const title of gained) notes.push(`${key}: "${title}" moved to the headless layer`)
    if (state.types.errors > before.types)
      errors.push(`${key}: ${String(state.types.errors)} type errors (baseline ${String(before.types)})`)
    if (state.types.errors < before.types)
      notes.push(`${key}: ${String(state.types.errors)} type errors (baseline ${String(before.types)})`)
    if (state.delta === undefined || before.delta === undefined) continue
    const paid = paysOff({ ...before, lines: before.lines })
    if (!paysOff(state) && paid)
      errors.push(
        `${key}: adds ${signedKb(state.delta.gzip)} gzip without removing lines (${signed(state.lines.added - state.lines.removed)} lines); the baseline paid off`,
      )
    else if (!paysOff(state) && state.delta.gzip > before.delta.gzip + driftAllowed(before.delta.gzip))
      errors.push(
        `${key}: adds ${signedKb(state.delta.gzip)} gzip, more than the baseline's ${signedKb(before.delta.gzip)}`,
      )
    if (paysOff(state) && !paid) notes.push(`${key}: pays off now`)
    if (state.delta.gzip < before.delta.gzip - driftAllowed(before.delta.gzip))
      notes.push(`${key}: ${signedKb(state.delta.gzip)} gzip, down from ${signedKb(before.delta.gzip)}`)
  }
  for (const key of Object.keys(known))
    if (!results.some((state) => stateKey(state) === key)) notes.push(`${key}: in the baseline but not measured`)
  return { errors, notes }
}

const verdict = (state) => (state.delta === undefined ? "" : paysOff(state) ? "pays off" : "**doesn't pay off**")

const testsCell = (state) => `${String(state.tests.passed)}/${String(state.tests.total)}`

const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`

const domCell = (state) => `${String(state.testing.stays.count)} of ${String(state.testing.dom.count)}`

const timeCell = (state) => `${seconds(state.testing.dom.ms)} → ${seconds(state.testing.after.ms)}`

function appTable(app, states) {
  const rows = states.map((state) =>
    [
      state.id,
      state.piece ?? "",
      state.delta === undefined ? "" : `+${String(state.lines.added)} / −${String(state.lines.removed)}`,
      String(state.lines.own),
      String(state.registry.lines),
      kb(state.page.raw),
      kb(state.page.gzip),
      state.delta === undefined ? "" : signedKb(state.delta.gzip),
      testsCell(state),
      domCell(state),
      String(state.testing.headless.count),
      state.delta === undefined ? String(state.testing.moved.length) : signed(state.delta.testsMoved),
      timeCell(state),
      state.types.errors === 0 ? "ok" : `${String(state.types.errors)} errors`,
      verdict(state),
    ].join(" | "),
  )
  const failed = states.flatMap((state) => state.tests.failed.map((name) => `- \`${state.id}\`: ${name}`))
  return [
    `### ${app.id}: ${app.title}`,
    "",
    app.summary,
    "",
    "| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row} |`),
    ...(failed.length === 0 ? [] : ["", "Behaviour that changed (tests that fail):", "", ...failed]),
    "",
  ].join("\n")
}

/** The apps side by side: first and last state. */
export function summaryRows(apps, results, escapes) {
  return apps.map((app) => {
    const states = results.filter((state) => state.app === app.id)
    const first = states[0]
    const last = states.at(-1)
    const steps = states.slice(1)
    return {
      app: app.id,
      kind: app.kind,
      lines:
        app.kind === AppKind.migration
          ? `${String(first.lines.own)} → ${String(last.lines.own)}`
          : String(last.lines.own),
      registry: String(last.registry.lines),
      gzip: app.kind === AppKind.migration ? `${kb(first.page.gzip)} → ${kb(last.page.gzip)}` : kb(last.page.gzip),
      tests: states.map(testsCell).join(", "),
      dom: `${domCell(first)} → ${domCell(last)}`,
      time: `${seconds(first.testing.dom.ms)} → ${seconds(last.testing.after.ms)}`,
      paying: app.kind === AppKind.migration ? `${String(steps.filter(paysOff).length)}/${String(steps.length)}` : "",
      escapes: String(escapes.filter((entry) => entry.app === app.id).length),
    }
  })
}

/** `report.md`: the summary, each app's steps, the escapes grouped, and the costs `app-sdk adopt` reads. */
export function writeReport({ apps, results, escapes, costs, version }) {
  const groups = groupEscapes(escapes)
  const summary = summaryRows(apps, results, escapes)
  return [
    "# App SDK adoption benchmark",
    "",
    `Measured on \`@eskais/app-sdk\` ${version} by \`node tooling/app-sdk-adoption/run.mjs\`. Written by the runner: don't edit it.`,
    "",
    "Lines are `src/` as `git diff --numstat` counts them. Registry lines are every file `shadcn add` would copy for the",
    "registry modules the build reached, with their `registryDependencies`. Page bytes are the production build that loads",
    "first (HTML, entry chunk and its static imports, stylesheets), minified and gzipped at level 9 per file, as",
    "`tooling/perf/bundle.mjs` does. A step pays off when it removes more lines than it adds, or costs no bytes.",
    "",
    "Tests: every state keeps its DOM suite (Testing Library in jsdom, standing for the browser tests a team writes) as",
    "the behaviour it must keep. Headless tests (`*.node.test.ts`, `createAppTest` over App SDK's controllers in Node) are",
    "added where a step moves logic into App SDK; a DOM test moves when a passing headless test of the same title checks",
    'what it checks. "Need a DOM" counts the DOM tests no headless test replaces; the test time is the DOM suite\'s,',
    "then what is left of it plus the headless tests, from Vitest's per-test durations.",
    "",
    "## The apps",
    "",
    "| App | Kind | Our lines | Registry lines | Page gzip | Tests per state | Need a DOM | Test time | Steps that pay off | Escapes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...summary.map(
      (row) =>
        `| ${[row.app, row.kind, row.lines, row.registry, row.gzip, row.tests, row.dom, row.time, row.paying, row.escapes].join(" | ")} |`,
    ),
    "",
    "## Each app, state by state",
    "",
    ...apps.map((app) =>
      appTable(
        app,
        results.filter((state) => state.app === app.id),
      ),
    ),
    "## Escapes, grouped",
    "",
    "Every place an app had to leave a `define*`, from each app's `ESCAPES.md`. A need in two apps or more is a candidate",
    "primitive; in one, a composition of what exists.",
    "",
    "| Rank | Need | Apps | Entries | Verdict |",
    "| --- | --- | --- | --- | --- |",
    ...groups.map(
      (group, index) =>
        `| ${String(index + 1)} | \`${group.tag}\` | ${group.apps.join(", ")} | ${String(group.entries.length)} | ${group.primitive ? "candidate primitive" : "composition"} |`,
    ),
    "",
    ...groups.flatMap((group) => [
      `### \`${group.tag}\``,
      "",
      ...group.entries.map((entry) => `- ${entry.app}: ${entry.text} (\`${entry.file}:${String(entry.line)}\`)`),
      "",
    ]),
    "## What each pattern cost",
    "",
    "`app-sdk adopt` estimates from these: lines and bytes per occurrence, the mean of the steps that replaced it.",
    "",
    "| Pattern | Lines | Gzip | Raw | Registry lines | DOM tests moved | Test time saved | Measured in |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...Object.entries(costs).map(
      ([pattern, cost]) =>
        `| \`${pattern}\` | ${signed(cost.lines)} | ${signedKb(cost.gzip)} | ${signedKb(cost.raw)} | ${signed(cost.registryLines)} | ${String(cost.testsMoved)} | ${String(cost.testMs)} ms | ${cost.samples.join(", ")} |`,
    ),
    "",
  ].join("\n")
}

/** The console's table. */
export function printable(results) {
  return results.map((state) => ({
    state: `${state.app}/${state.id}`,
    lines:
      state.delta === undefined ? state.lines.own : `+${String(state.lines.added)}/−${String(state.lines.removed)}`,
    registry: state.registry.lines,
    gzipKB: Math.round(state.page.gzip / 102.4) / 10,
    deltaKB: state.delta === undefined ? "" : Math.round(state.delta.gzip / 102.4) / 10,
    tests: testsCell(state),
    dom: domCell(state),
    headless: state.testing.headless.count,
    testS: `${(state.testing.dom.ms / 1000).toFixed(2)}→${(state.testing.after.ms / 1000).toFixed(2)}`,
    types: state.types.errors,
    verdict: verdict(state).replaceAll("*", ""),
  }))
}
