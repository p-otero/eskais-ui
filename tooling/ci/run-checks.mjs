/* oxlint-disable no-await-in-loop -- the checks run one after another, each with the whole machine */
import { spawn } from "node:child_process"
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { checks } from "./checks.mjs"
import { buildGraph } from "./graph.mjs"
import { checkCoverage } from "./select.mjs"

const usage = `Runs browser checks from tooling/ci/checks.mjs one after another and reports each one's time, carrying on
past a failure so one run shows them all.

  node tooling/ci/run-checks.mjs [--suite=showcase|compiler] [--checks=overlay,shell] [--record]

Without --checks it runs every check of the suite. --record also logs every address each check opens, and fails when
a check opens a showcase page its entry in checks.mjs doesn't cover, so what a change runs can't drift from what the
checks do.`
if (process.argv.includes("--help")) {
  console.log(usage)
  process.exit(0)
}

const root = resolve(import.meta.dirname, "..", "..")
const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const suite = arg("suite") ?? "showcase"
const ids =
  arg("checks")?.split(",").filter(Boolean) ??
  checks.filter((check) => check.suites.includes(suite)).map((check) => check.id)
const record = process.argv.includes("--record")
const ci = Boolean(process.env.GITHUB_ACTIONS)

const unknown = ids.filter((id) => !checks.some((check) => check.id === id))
if (unknown.length > 0) throw new Error(`Unknown checks: ${unknown.join(", ")}`)

const coverage = record ? checkCoverage(buildGraph(), (file) => readFileSync(join(root, file), "utf8")) : undefined
const logs = mkdtempSync(join(tmpdir(), "checks-"))

function run(check, demoLog) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [check.script, ...(check.args ?? [])], {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, ...(demoLog ? { CHECK_DEMO_LOG: demoLog } : {}) },
    })
    child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)))
  })
}

function pagesOpened(file, pages) {
  if (!existsSync(file)) return { demos: [], scenarios: [] }
  const demos = new Set()
  const scenarios = new Set()
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.startsWith("http://localhost")) continue
    const url = new URL(line)
    const demo = url.searchParams.get("demo")
    demos.add(demo !== null && pages.has(demo) ? demo : "home")
    if (demo === "perf" && url.searchParams.get("scenario")) scenarios.add(url.searchParams.get("scenario"))
  }
  return { demos: [...demos], scenarios: [...scenarios] }
}

const results = []
for (const id of ids) {
  const check = checks.find((entry) => entry.id === id)
  const demoLog = record ? join(logs, `${id}.log`) : undefined
  if (ci) console.log(`::group::${id}`)
  else console.log(`\n▶ ${id}`)
  const started = performance.now()
  const code = await run(check, demoLog)
  const minutes = (performance.now() - started) / 60_000
  if (ci) console.log("::endgroup::")
  const result = { id, ok: code === 0, minutes, estimate: check.minutes, problems: [] }
  if (code !== 0) result.problems.push(`exited with ${String(code)}`)
  if (record && code === 0) {
    const declared = coverage.coverage.get(id)
    const seen = pagesOpened(demoLog, coverage.showcase.pages)
    const pages = seen.demos.filter((demo) => demo !== "blank" && !declared.demos.includes(demo))
    const scenarios = declared.scenarios.length > 0 ? seen.scenarios.filter((s) => !declared.scenarios.includes(s)) : []
    if (pages.length + scenarios.length > 0) {
      result.ok = false
      result.problems.push(
        `opened ${[...pages, ...scenarios.map((s) => `perf scenario ${s}`)].join(", ")}, which tooling/ci/checks.mjs doesn't cover: add them to its \`demos\``,
      )
    }
  }
  if (!result.ok && ci) console.log(`::error title=${id}::${result.problems.join("; ")}`)
  results.push(result)
}
rmSync(logs, { recursive: true, force: true })

const rows = results.map(
  (result) =>
    `| ${result.ok ? "✅" : "❌"} | ${result.id} | ${result.minutes.toFixed(1)} | ${String(result.estimate)} | ${result.problems.join("; ")} |`,
)
const table = [
  `### Browser checks: ${suite}`,
  "",
  "| | Check | Minutes | Estimate | Problem |",
  "| - | - | -: | -: | - |",
  ...rows,
  "",
].join("\n")
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`)
console.log(`\n${table}`)

const failed = results.filter((result) => !result.ok)
if (failed.length > 0) {
  console.error(
    `${String(failed.length)} of ${String(results.length)} checks failed: ${failed.map((r) => r.id).join(", ")}`,
  )
  process.exitCode = 1
}
