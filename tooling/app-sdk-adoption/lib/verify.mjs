import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

import { here, root, stateDir, workDir } from "./apps.mjs"
import { aliases } from "./measure.mjs"

const posix = (path) => path.replaceAll("\\", "/")

function run(command, args, options = {}) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: root, ...options })
    let output = ""
    child.stdout.on("data", (chunk) => (output += chunk))
    child.stderr.on("data", (chunk) => (output += chunk))
    child.on("close", (status) => done({ status, output }))
  })
}

/** Where a test runs: in a DOM, for what a person sees, or headless over App SDK's controllers. */
export const TestTier = Object.freeze({ dom: "dom", headless: "headless" })

// Spec: a headless test is a `*.node.test.ts` file, in Node with no DOM; every other test file renders in jsdom.
const headlessFiles = "test/**/*.node.test.ts"

/**
 * Runs every state's own tests in one Vitest run, two projects per state (its DOM tests and its headless ones), and
 * answers each state's results by test name: `passed` or `failed`, the tier and the time it took.
 */
export async function runTests(states) {
  mkdirSync(workDir, { recursive: true })
  const config = join(workDir, "vitest.config.mjs")
  const report = join(workDir, "vitest-report.json")
  const alias = aliases.map(
    ({ find, replacement }) => `{ find: ${String(find)}, replacement: ${JSON.stringify(replacement)} }`,
  )
  const setup = JSON.stringify(posix(join(here, "harness", "setup.ts")))
  const projects = states.flatMap((state) => {
    const name = `${state.app}/${state.id}`
    const dir = JSON.stringify(posix(stateDir(state)))
    return [
      `{
      extends: true,
      test: {
        name: ${JSON.stringify(name)},
        root: ${dir},
        environment: "jsdom",
        setupFiles: [${setup}],
        include: ["test/**/*.test.{ts,tsx}"],
        exclude: [${JSON.stringify(headlessFiles)}],
      },
    }`,
      `{
      extends: true,
      test: {
        name: ${JSON.stringify(`${name}:headless`)},
        root: ${dir},
        environment: "node",
        include: [${JSON.stringify(headlessFiles)}],
        passWithNoTests: true,
      },
    }`,
    ]
  })
  writeFileSync(
    config,
    `// Written by run.mjs.
export default {
  resolve: { alias: [${alias.join(", ")}] },
  test: {
    css: false,
    maxWorkers: "50%",
    testTimeout: 20000,
    passWithNoTests: true,
    projects: [${projects.join(", ")}],
  },
}
`,
  )
  const vitest = join(root, "node_modules", "vitest", "vitest.mjs")
  const { output } = await run(process.execPath, [
    vitest,
    "run",
    "--config",
    config,
    "--reporter=json",
    `--outputFile=${report}`,
  ])
  let parsed
  try {
    parsed = JSON.parse(readFileSync(report, "utf8"))
  } catch {
    throw new Error(`Vitest wrote no report:\n${output}`)
  }
  const results = new Map(states.map((state) => [`${state.app}/${state.id}`, {}]))
  const dirs = states.map((state) => ({ key: `${state.app}/${state.id}`, dir: `${posix(stateDir(state))}/` }))
  for (const file of parsed.testResults) {
    const path = posix(file.name)
    const owner = dirs.filter((entry) => path.startsWith(entry.dir)).toSorted((a, b) => b.dir.length - a.dir.length)[0]
    const tests = owner === undefined ? undefined : results.get(owner.key)
    if (owner === undefined || tests === undefined) continue
    const name = path.slice(owner.dir.length)
    const tier = name.endsWith(".node.test.ts") ? TestTier.headless : TestTier.dom
    if (file.assertionResults.length === 0)
      tests[`${name} (file)`] = { status: "failed", tier, title: name, ms: 0, message: file.message }
    for (const test of file.assertionResults)
      tests[`${name} > ${test.fullName}`] = {
        status: test.status === "passed" ? "passed" : "failed",
        tier,
        title: test.title,
        ms: test.duration ?? 0,
        ...(test.status === "passed"
          ? {}
          : { message: (test.failureMessages ?? []).join("\n").split("\n").slice(0, 4).join("\n") }),
      }
  }
  return results
}

/** Type-checks a state with the TypeScript the repository pins: the number of errors and their first lines. */
export async function typecheck(state) {
  const dir = stateDir(state)
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify(
      {
        extends: posix(relative(dir, join(here, "harness", "tsconfig.base.json"))),
        include: ["src", "test", "server"],
      },
      undefined,
      2,
    ),
  )
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc")
  const { status, output } = await run(process.execPath, [tsc, "-p", join(dir, "tsconfig.json"), "--pretty", "false"])
  const errors = output.split("\n").filter((line) => / error TS\d+:/.test(line))
  return {
    ok: status === 0,
    errors: errors.length,
    first: errors.slice(0, 5).map((line) => posix(line.replace(dir, ""))),
  }
}
