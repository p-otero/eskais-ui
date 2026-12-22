/* oxlint-disable no-await-in-loop -- exclusive checks run one after another, each with the whole machine */
import { spawn } from "node:child_process"
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { chromium } from "playwright"

import { serveShowcase } from "../showcase-browser.mjs"
import { checks } from "./checks.mjs"
import { buildGraph } from "./graph.mjs"
import { checkCoverage } from "./select.mjs"

const usage = `Runs browser checks from tooling/ci/checks.mjs on a shared showcase server and Chrome instance, reporting
each one's time and carrying on past a failure so one run shows them all.

  node tooling/ci/run-checks.mjs [--suite=showcase|compiler] [--checks=overlay,shell] [--concurrency=4] [--record]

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
const defaultConcurrency = Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2)))
const concurrency = Math.max(1, Number(arg("concurrency") ?? defaultConcurrency))

const unknown = ids.filter((id) => !checks.some((check) => check.id === id))
if (unknown.length > 0) throw new Error(`Unknown checks: ${unknown.join(", ")}`)

const selected = ids.map((id) => checks.find((entry) => entry.id === id))
const coverage = record ? checkCoverage(buildGraph(), (file) => readFileSync(join(root, file), "utf8")) : undefined
const logs = mkdtempSync(join(tmpdir(), "checks-"))

const needsShowcase = selected.some((check) => check.showcase !== false)
const sharedServer = needsShowcase ? await serveShowcase() : undefined
const sharedBrowser = needsShowcase ? await chromium.launchServer({ channel: "chrome" }) : undefined
const sharedEnv = {
  ...(sharedServer ? { SHOWCASE_ORIGIN: sharedServer.origin } : {}),
  ...(sharedBrowser ? { SHOWCASE_WS_ENDPOINT: sharedBrowser.wsEndpoint() } : {}),
}

function run(check, demoLog, buffered) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [check.script, ...(check.args ?? [])], {
      cwd: root,
      stdio: buffered ? ["ignore", "pipe", "pipe"] : "inherit",
      env: { ...process.env, ...sharedEnv, ...(demoLog ? { CHECK_DEMO_LOG: demoLog } : {}) },
    })
    const chunks = []
    if (buffered) {
      child.stdout?.on("data", (chunk) => chunks.push({ stream: process.stdout, chunk }))
      child.stderr?.on("data", (chunk) => chunks.push({ stream: process.stderr, chunk }))
    }
    child.on("exit", (code, signal) => done({ code: code ?? (signal ? 1 : 0), chunks }))
  })
}

function pagesOpened(file, pages) {
  if (!existsSync(file)) return { demos: [], scenarios: [] }
  const demos = new Set()
  const scenarios = new Set()
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.startsWith("http://localhost")) continue
    const url = new URL(line)
    // Spec: the showcase is one page at `/`; an `.html` address is a page the check itself serves.
    if (url.pathname.endsWith(".html")) continue
    const demo = url.searchParams.get("demo")
    demos.add(demo !== null && pages.has(demo) ? demo : "home")
    if (demo === "perf" && url.searchParams.get("scenario")) scenarios.add(url.searchParams.get("scenario"))
  }
  return { demos: [...demos], scenarios: [...scenarios] }
}

async function runOne(check, buffered) {
  const demoLog = record ? join(logs, `${check.id}.log`) : undefined
  if (!buffered) {
    if (ci) console.log(`::group::${check.id}`)
    else console.log(`\n▶ ${check.id}`)
  }
  const started = performance.now()
  const { code, chunks } = await run(check, demoLog, buffered)
  const minutes = (performance.now() - started) / 60_000
  if (buffered) {
    if (ci) console.log(`::group::${check.id}`)
    else console.log(`\n▶ ${check.id}`)
    for (const { stream, chunk } of chunks) stream.write(chunk)
  }
  if (ci) console.log("::endgroup::")
  const result = { id: check.id, ok: code === 0, minutes, estimate: check.minutes, problems: [] }
  if (code !== 0) result.problems.push(`exited with ${String(code)}`)
  if (record && code === 0) {
    const declared = coverage.coverage.get(check.id)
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
  if (!result.ok && ci) console.log(`::error title=${check.id}::${result.problems.join("; ")}`)
  return result
}

const resultsById = new Map()
try {
  const parallel = selected.filter((check) => !check.exclusive)
  const exclusive = selected.filter((check) => check.exclusive)

  const workerCount = Math.min(concurrency, parallel.length)
  if (workerCount <= 1) {
    for (const check of parallel) resultsById.set(check.id, await runOne(check, false))
  } else {
    const queue = parallel.toSorted((a, b) => b.minutes - a.minutes || a.id.localeCompare(b.id))
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        for (let check = queue.shift(); check !== undefined; check = queue.shift()) {
          resultsById.set(check.id, await runOne(check, true))
        }
      }),
    )
  }

  for (const check of exclusive) resultsById.set(check.id, await runOne(check, false))
} finally {
  if (sharedBrowser) await sharedBrowser.close()
  if (sharedServer) await sharedServer.close()
  rmSync(logs, { recursive: true, force: true })
}

const results = ids.map((id) => resultsById.get(id))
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
