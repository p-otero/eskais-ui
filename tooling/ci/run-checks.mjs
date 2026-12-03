/* oxlint-disable no-await-in-loop -- the checks run one after another, each with the whole machine */
import { spawn } from "node:child_process"
import { appendFileSync } from "node:fs"
import { resolve } from "node:path"

import { checks } from "./checks.mjs"

const usage = `Runs browser checks from tooling/ci/checks.mjs one after another and reports each one's time, carrying on
past a failure so one run shows them all.

  node tooling/ci/run-checks.mjs [--suite=showcase|compiler] [--checks=overlay,shell]

Without --checks it runs every check of the suite.`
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
const ci = Boolean(process.env.GITHUB_ACTIONS)

const unknown = ids.filter((id) => !checks.some((check) => check.id === id))
if (unknown.length > 0) throw new Error(`Unknown checks: ${unknown.join(", ")}`)

function run(check) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [check.script, ...(check.args ?? [])], {
      cwd: root,
      stdio: "inherit",
    })
    child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)))
  })
}

const results = []
for (const id of ids) {
  const check = checks.find((entry) => entry.id === id)
  if (ci) console.log(`::group::${id}`)
  else console.log(`\n▶ ${id}`)
  const started = performance.now()
  const code = await run(check)
  const minutes = (performance.now() - started) / 60_000
  if (ci) console.log("::endgroup::")
  const result = { id, ok: code === 0, minutes, estimate: check.minutes, problems: [] }
  if (code !== 0) result.problems.push(`exited with ${String(code)}`)
  if (!result.ok && ci) console.log(`::error title=${id}::${result.problems.join("; ")}`)
  results.push(result)
}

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
