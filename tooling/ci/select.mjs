import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { partsOf } from "../perf/parts.mjs"
import { checks } from "./checks.mjs"
import { buildGraph, globToRegExp, root } from "./graph.mjs"
import { shard } from "./shards.mjs"

/**
 * Files that change what every job does, so any of them runs everything. A shared module joins them on its own: one
 * that more than `sharedItemShare` of the registry's items import (see `derivedGlobals`).
 */
const globalTriggers = [
  "registry/styles/**",
  "package.json",
  "bun.lock",
  "bunfig.toml",
  "**/tsconfig*.json",
  "**/package.json",
  ".oxlintrc*",
  "eskais-ui.oxlintrc.json",
  ".prettierrc*",
  ".prettierignore",
  ".gitattributes",
  "components.json",
  "tooling/oxlint-*.json",
  "tooling/oxlint-plugin-eskais/**",
  "registry/rules/**",
  "vitest.config.ts",
  "test/setup.ts",
  "test/helpers/**",
  "apps/*/vite.config.ts",
  "apps/*/index.html",
  "apps/showcase/react-compiler.ts",
  "apps/showcase/src/main.tsx",
  "apps/showcase/src/index.css",
  "tooling/showcase-browser.mjs",
  "tooling/ci/**",
  ".github/**",
]
const sharedItemShare = 0.15

const docsOnlyTheSiteReads = ["docs/**", "*.md", "apps/*/README.md", "packages/*/README.md", "LICENSE"]

const usedOnlyByJobsThatAlwaysRun = [
  "tooling/check-dependency-age.*",
  "tooling/check-ref-names.mjs",
  "tooling/removed-files.*",
  "tooling/sync-*.ts",
  "tooling/generate-*.ts",
  "tooling/fixtures/**",
  "test/**",
]

const jobPaths = {
  consumer: [
    "registry/**",
    "registry.json",
    "public/r/**",
    "skills/**",
    "packages/**",
    "tooling/consumer-check.mjs",
    "tooling/fixtures/**",
  ],
  mockup: [
    "packages/mockup/**",
    "packages/mockup-name/**",
    "packages/app-sdk/**",
    "apps/next-example/**",
    "tooling/mockup-package-check.mjs",
    "tooling/app-sdk-package-check.mjs",
    "tooling/mockup-release.mjs",
    "tooling/app-sdk-release.mjs",
    "tooling/mockup-name-release.mjs",
  ],
  site: [
    "apps/site/**",
    "registry/**",
    "registry.json",
    "packages/app-sdk/**",
    "packages/mockup/**",
    "skills/**",
    "docs/**",
    "*.md",
    "tooling/site-*.mjs",
    "tooling/app-sdk-demo-check.mjs",
  ],
  next: ["packages/app-sdk/**", "apps/next-example/**", "tooling/next-check.mjs"],
  adoption: ["packages/app-sdk/**", "registry/ui/**", "registry/lib/**", "tooling/app-sdk-adoption/**"],
  screenshots: ["tooling/screenshots.mjs"],
}

const matcher = (globs) => {
  const patterns = globs.map((glob) => globToRegExp(glob))
  return (file) => patterns.some((pattern) => pattern.test(file))
}

/** The `?demo=` pages of the showcase and the modules each one loads, from `apps/showcase/src/main.tsx`. */
function showcasePages(graph, read) {
  const main = "apps/showcase/src/main.tsx"
  const source = read(main)
  const body = source.slice(source.indexOf("const pages"), source.indexOf("const loadApp"))
  const pages = new Map()
  const entries = [...body.matchAll(/^ {2}(?:"([\w-]+)"|([\w]+)): /gm)]
  for (const [index, entry] of entries.entries()) {
    const chunk = body.slice(entry.index, entries[index + 1]?.index ?? body.length)
    const modules = [...chunk.matchAll(/import\(\s*"([^"]+)"\s*\)/g)].map((match) => graph.resolveFile(main, match[1]))
    pages.set(entry[1] ?? entry[2], modules.filter(Boolean))
  }
  pages.set("perf", ["apps/showcase/src/perf/perf-page.tsx"])
  const namesFile = "apps/showcase/src/sections/git-workspace/names.ts"
  for (const [, name] of read(namesFile).matchAll(/"([\w-]+)"/g)) {
    pages.set(
      name,
      ["apps/showcase/src/sections/git-workspace/demos.tsx"].filter((file) => graph.files.includes(file)),
    )
  }
  const staticImports = [...source.matchAll(/^import\s+(?:[\w*{}\s,$]+?\s+from\s+)?"([^"]+)"/gm)]
    .map((match) => graph.resolveFile(main, match[1]))
    .filter(Boolean)

  const perfPage = "apps/showcase/src/perf/perf-page.tsx"
  const perfSource = read(perfPage)
  const loaders = new Map(
    [...perfSource.matchAll(/const (\w+) = \(\) => import\("([^"]+)"\)/g)].map((match) => [
      match[1],
      graph.resolveFile(perfPage, match[2]),
    ]),
  )
  const scenarios = new Map(
    [...perfSource.matchAll(/^ {2}(?:"([\w-]+)"|(\w+)): \(\) =>\s*(\w+)\(\)/gm)].map((match) => [
      match[1] ?? match[2],
      [loaders.get(match[3])].filter(Boolean),
    ]),
  )
  return { pages, scenarios, main, staticImports, home: "apps/showcase/src/app.tsx" }
}

/** What each check covers: `{ demos, files }`, files being every file its run depends on. */
function checkCoverage(graph, read) {
  const showcase = showcasePages(graph, read)
  const loadedByEveryPage = graph.closure([showcase.main], { lazy: false })
  const coverage = new Map()
  for (const check of checks) {
    const source = read(check.script)
    const scripts = [...graph.closure([check.script])].filter(
      (file) => file.startsWith("tooling/") && file.endsWith(".mjs") && file !== "tooling/showcase-browser.mjs",
    )
    const literals = new Set(
      scripts.flatMap((file) => [...read(file).matchAll(/["'`/=]([\w-]+)["'`&$#]/g)].map((match) => match[1])),
    )
    const demos = new Set(check.demos ?? [])
    if (check.showcase !== false) {
      for (const name of showcase.pages.keys()) if (literals.has(name)) demos.add(name)
      if (/\bwithShowcase\(/.test(source) || /\bwithShowcaseE2E\([\s\S]*?\bhome:\s*true\b/.test(source)) {
        demos.add("home")
      }
      if (/\bwithShowcaseDemo\(/.test(source) || /\bwithShowcaseE2E\(/.test(source)) demos.add("blank")
    }
    const scenarios = demos.has("perf") ? [...showcase.scenarios.keys()].filter((id) => literals.has(id)) : []
    const entries = [check.script]
    for (const demo of demos) {
      if (demo === "home") entries.push(showcase.home)
      else if (demo !== "perf" || scenarios.length === 0) entries.push(...(showcase.pages.get(demo) ?? []))
    }
    for (const scenario of scenarios) entries.push(...showcase.scenarios.get(scenario))
    const files = graph.closure(entries)
    if (check.showcase !== false) for (const file of loadedByEveryPage) files.add(file)
    const extra = check.paths ? matcher(check.paths) : undefined
    if (extra) for (const file of graph.files) if (extra(file)) files.add(file)
    coverage.set(check.id, { demos: [...demos], scenarios, files })
  }
  return { coverage, showcase }
}

/** Registry items, the files each installs, and the items that depend on each item (registryDependencies). */
function registryItems(read) {
  const registry = JSON.parse(read("registry.json"))
  const items = new Map(
    registry.items.map((item) => [
      item.name,
      {
        files: (item.files ?? []).map((file) => file.path),
        dependencies: (item.registryDependencies ?? []).map((name) => name.replace(/^@eskais\//, "")),
        json: JSON.stringify(item),
      },
    ]),
  )
  const dependents = new Map()
  for (const [name, item] of items) {
    for (const dependency of item.dependencies) {
      if (!dependents.has(dependency)) dependents.set(dependency, new Set())
      dependents.get(dependency).add(name)
    }
  }
  return { items, dependents }
}

/**
 * The items a set of files reaches: the items that install one of them or a file that imports one, and every item
 * that depends on those through registryDependencies.
 */
function affectedItems(files, graph, registry) {
  const reached = graph.dependents(files)
  const owners = [...registry.items].filter(([, item]) => item.files.some((file) => reached.has(file)))
  return withDependents(new Set(owners.map(([name]) => name)), registry)
}

function withDependents(names, registry) {
  const all = new Set(names)
  const stack = [...all]
  while (stack.length > 0) {
    for (const dependent of registry.dependents.get(stack.pop()) ?? []) {
      if (!all.has(dependent)) {
        all.add(dependent)
        stack.push(dependent)
      }
    }
  }
  return all
}

/** Shared modules: files that more than `sharedItemShare` of the items reach, so a change to one runs everything. */
function derivedGlobals(graph, registry) {
  const limit = Math.ceil(registry.items.size * sharedItemShare)
  const candidates = graph.files.filter((file) => /^registry\/(?:lib|ui)\/.*\.(?:ts|tsx|css)$/.test(file))
  return candidates
    .map((file) => ({ file, items: affectedItems([file], graph, registry).size }))
    .filter((entry) => entry.items > limit)
    .toSorted((a, b) => b.items - a.items || a.file.localeCompare(b.file))
}

function testsThatReadFilesNoImportReaches(graph, read) {
  return graph.files.filter(
    (file) =>
      /^(?:test|packages\/[^/]+\/test)\/.*\.test\.tsx?$/.test(file) &&
      /\bfrom\s+["'](?:node:)?fs(?:\/promises)?["']|\bnode:child_process\b|import\.meta\.glob/.test(read(file)),
  )
}

/**
 * What CI runs for a change.
 *
 * `changed` lists `{ status, path }` (git's A, M, D, R…). A full run comes from `full` (a push to main, a release
 * branch, the nightly run, the `ci:full` label), a global trigger, a deleted or renamed file, or a file no rule covers.
 */
function select({
  changed,
  full: fullReason,
  read = (file) => readFileSync(resolve(root, file), "utf8"),
  graph,
  base,
}) {
  graph ??= buildGraph()
  const registry = registryItems(read)
  const { coverage, showcase } = checkCoverage(graph, read)
  const reasons = []
  if (fullReason) reasons.push(fullReason)

  const paths = changed.map((entry) => entry.path)
  const isGlobal = matcher(globalTriggers)
  const isDocs = matcher(docsOnlyTheSiteReads)
  const isAlwaysRun = matcher(usedOnlyByJobsThatAlwaysRun)
  const shared = new Map(derivedGlobals(graph, registry).map((entry) => [entry.file, entry.items]))

  for (const { status, path } of changed) {
    if (isGlobal(path)) reasons.push(`${path} is a global trigger`)
    else if (shared.has(path)) reasons.push(`${path} reaches ${String(shared.get(path))} registry items`)
    else if (status.startsWith("D") || status.startsWith("R")) reasons.push(`${path} was deleted or renamed`)
  }

  const testFiles = graph.files.filter((file) => /^(?:test|packages\/[^/]+\/test)\/.*\.test\.tsx?$/.test(file))
  const readingTests = new Set(testsThatReadFilesNoImportReaches(graph, read))
  const code = paths.filter((path) => !isDocs(path))

  const items = affectedItems(paths, graph, registry)
  if (base && paths.includes("registry.json")) {
    const before = registryItems((file) => (file === "registry.json" ? base("registry.json") : read(file)))
    for (const [name, item] of registry.items) if (before.items.get(name)?.json !== item.json) items.add(name)
    for (const name of withDependents(items, registry)) items.add(name)
  }

  const why = {}
  const hit = (key, path) => (why[key] ??= []).push(path)
  const tests = new Set()
  // Perf: the files that import a changed path, walked once per path, rather than every test's imports walked per test.
  const importersOf = new Map(paths.map((path) => [path, graph.dependents([path])]))
  for (const test of testFiles) {
    for (const path of code) {
      if (importersOf.get(path).has(test)) {
        tests.add(test)
        hit(`test ${test}`, path)
      }
    }
  }
  if (code.length > 0) for (const test of readingTests) tests.add(test)

  const selectedChecks = new Set()
  for (const [id, { files }] of coverage) {
    for (const path of code) {
      if (files.has(path)) {
        selectedChecks.add(id)
        hit(`check ${id}`, path)
      }
    }
  }

  const jobs = {}
  for (const [job, globs] of Object.entries(jobPaths)) {
    const inJob = matcher(globs)
    jobs[job] = paths.some((path) => inJob(path))
  }

  const perfFiles = new Set(graph.closure(graph.files.filter((file) => file.startsWith("tooling/perf/"))))
  const perfSelection = perfBudgetsReached(graph, read, showcase, code, items)

  const covered = (path) =>
    isDocs(path) ||
    isAlwaysRun(path) ||
    [...tests].some((test) => importersOf.get(path).has(test)) ||
    [...coverage.values()].some(({ files }) => files.has(path)) ||
    perfFiles.has(path) ||
    Object.values(jobPaths).some((globs) => matcher(globs)(path))
  for (const path of paths) if (!covered(path)) reasons.push(`no rule covers ${path}`)

  const full = reasons.length > 0
  const { all: allPerf, ...perfNames } = perfSelection
  const perfParts = partsOf(full || allPerf ? undefined : perfNames)
  jobs.perf = perfParts.length > 0
  const pick = (suite) =>
    checks.filter((check) => check.suites.includes(suite) && (full || selectedChecks.has(check.id)))
  const showcaseChecks = pick("showcase")
  const compilerChecks = pick("compiler")
  return {
    full,
    reasons,
    changed: paths,
    items: [...items].toSorted(),
    tests: full ? "all" : [...tests].toSorted(),
    checks: { showcase: showcaseChecks.map((check) => check.id), compiler: compilerChecks.map((check) => check.id) },
    shards: [...shard(showcaseChecks, "showcase"), ...shard(compilerChecks, "compiler")],
    perf: full ? "all" : perfSelection,
    perfParts,
    jobs: full
      ? { consumer: true, mockup: true, site: true, next: true, adoption: true, perf: true, screenshots: true }
      : { ...jobs, screenshots: jobs.screenshots || showcaseChecks.length > 0 },
    why,
  }
}

function perfBudgetsReached(graph, read, showcase, code, items) {
  const perfTooling = code.some((path) => path.startsWith("tooling/perf/"))
  const budgets = JSON.parse(read("tooling/perf/budgets.json"))
  const reaches = (entries) => {
    const files = graph.closure(entries)
    return code.some((path) => files.has(path))
  }
  const scenarioFiles = (id) => showcase.scenarios.get(id) ?? []
  const queriedPages = (script, budgeted = {}) => {
    const queries = new Map(
      [...read(script).matchAll(/id: "([\w-]+)",\s*query: "\?demo=([\w-]+)(?:&scenario=([\w-]+))?/g)].map((match) => [
        match[1],
        match[3] ? scenarioFiles(match[3]) : (showcase.pages.get(match[2]) ?? []),
      ]),
    )
    return Object.keys(budgeted).filter((id) => reaches(queries.get(id) ?? []))
  }
  const labels = Object.keys(budgets.keys).filter((label) => reaches(scenarioFiles(label.split(":")[0])))
  const layers = Object.keys(budgets.layers).filter((id) => reaches(scenarioFiles(id)))
  const vitalsIds = queriedPages("tooling/perf/vitals-core.mjs", budgets.vitals)
  const firstScreens = queriedPages("tooling/perf/first-screen.mjs", budgets.firstScreens)
  const bundles = [...items].toSorted()
  const appSdk = code.some(
    (path) => path.startsWith("packages/app-sdk/src/") || path === "packages/app-sdk/test/primitive-entries.ts",
  )
  const appSdkEntries = appSdk ? Object.keys(budgets.appSdkEntries ?? {}) : []
  return { all: perfTooling, labels, layers, firstScreens, vitals: vitalsIds, bundles, appSdkEntries }
}

function summary(plan) {
  const lines = ["## CI plan", ""]
  if (plan.full) {
    lines.push("**Full run.**", "", ...plan.reasons.map((reason) => `- ${reason}`))
  } else {
    lines.push("**Only what the change reaches.** Add the `ci:full` label and re-run to run everything.", "")
    lines.push("### Changed files", "", ...plan.changed.map((path) => `- \`${path}\``))
    lines.push("", `### Affected registry items (${String(plan.items.length)})`, "", plan.items.join(", ") || "none")
    lines.push("", "### Why each check runs", "")
    for (const [reason, files] of Object.entries(plan.why).filter(([key]) => key.startsWith("check "))) {
      lines.push(`- ${reason.slice(6)}: ${[...new Set(files)].map((file) => `\`${file}\``).join(", ")}`)
    }
    const skipped = checks.filter(
      (check) => !plan.checks.showcase.includes(check.id) && !plan.checks.compiler.includes(check.id),
    )
    lines.push(
      "",
      `### Skipped checks (${String(skipped.length)})`,
      "",
      skipped.map((check) => check.id).join(", ") || "none",
    )
    lines.push("", `### Unit tests: ${String(plan.tests.length)} files`)
    const perf = plan.perf
    lines.push(
      "",
      `### Perf: ${perf.all ? "all" : `${String(perf.labels.length)} key scenarios, ${String(perf.layers.length)} layer counts, ${String(perf.firstScreens.length)} first screens, ${String(perf.vitals.length)} vitals, ${String(perf.bundles.length)} bundles, ${String(perf.appSdkEntries.length)} App SDK entries`}`,
    )
  }
  lines.push(
    "",
    "### Jobs",
    "",
    ...Object.entries(plan.jobs).map(
      ([job, run]) =>
        `- ${job}: ${run ? "runs" : "skipped"}${run && job === "perf" ? ` (${plan.perfParts.join(", ")})` : ""}`,
    ),
  )
  lines.push(
    "",
    "### Browser shards",
    "",
    ...plan.shards.map((entry) => `- ${entry.shard} (~${String(entry.minutes)} min): ${entry.checks}`),
  )
  return `${lines.join("\n")}\n`
}

function gitChanged(base) {
  const output = execFileSync("git", ["diff", "--name-status", "--find-renames", base, "HEAD"], {
    cwd: root,
    encoding: "utf8",
  })
  return output
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const [status, ...files] = line.split("\t")
      return status.startsWith("R")
        ? [
            { status, path: files[1] },
            { status: "D", path: files[0] },
          ]
        : [{ status, path: files[0] }]
    })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const env = process.env
  if (process.argv.includes("--globals")) {
    const graph = buildGraph()
    const registry = registryItems((file) => readFileSync(resolve(root, file), "utf8"))
    console.log("Global triggers:", globalTriggers.join(", "))
    for (const entry of derivedGlobals(graph, registry)) console.log(`${entry.file}: ${String(entry.items)} items`)
    process.exit(0)
  }
  const event = env.GITHUB_EVENT_NAME ?? "local"
  const branch = env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || ""
  const labels = JSON.parse(env.CI_LABELS || "[]")
  const baseArg = process.argv.find((arg) => arg.startsWith("--base="))?.slice(7) ?? (env.CI_BASE || "origin/main")
  const full = process.argv.includes("--full")
    ? "asked for a full run"
    : event === "push" && !/^(?!0{40})[0-9a-f]{40}$/.test(env.CI_BASE ?? "")
      ? "a push to main without the commit it follows"
      : event === "schedule"
        ? "the nightly run"
        : event === "workflow_dispatch"
          ? "a manual run"
          : branch.startsWith("release-")
            ? `the release branch ${branch}`
            : labels.includes("ci:full")
              ? "the ci:full label"
              : undefined
  const base = full
    ? undefined
    : execFileSync("git", ["merge-base", baseArg, "HEAD"], { cwd: root, encoding: "utf8" }).trim()
  const plan = select({
    changed: base ? gitChanged(base) : [],
    full,
    base: base
      ? (file) =>
          execFileSync("git", ["show", `${base}:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      : undefined,
  })
  const text = summary(plan)
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text)
  else console.log(text)
  const out = process.argv.find((arg) => arg.startsWith("--out="))?.slice(6)
  if (out) writeFileSync(out, JSON.stringify(plan, null, 2))
  if (env.GITHUB_OUTPUT) {
    const outputs = {
      full: String(plan.full),
      tests: plan.tests === "all" ? "all" : plan.tests.join(" "),
      shards: JSON.stringify({ include: plan.shards }),
      browser: String(plan.shards.length > 0),
      compiler: String(plan.shards.some((entry) => entry.suite === "compiler")),
      perf: !plan.jobs.perf ? "" : plan.perf === "all" || plan.perf.all ? "all" : JSON.stringify(plan.perf),
      "perf-parts": JSON.stringify(plan.perfParts),
      ...Object.fromEntries(Object.entries(plan.jobs).map(([job, run]) => [`run-${job}`, String(run)])),
    }
    appendFileSync(
      env.GITHUB_OUTPUT,
      Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
    )
  }
}

export {
  affectedItems,
  checkCoverage,
  derivedGlobals,
  globalTriggers,
  registryItems,
  select,
  shard,
  showcasePages,
  summary,
}
