import { execFile } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll } from "vitest"

type Diagnostic = { line: number | undefined; message: string }
type Rules = Record<string, unknown> | ((folder: string) => Record<string, unknown>)
type Fixture = { path: string; rules: Record<string, unknown>; source: string; files: Record<string, string> }
type OxlintReport = { diagnostics: { filename: string; message: string; labels: { span: { line: number } }[] }[] }

const run = promisify(execFile)

async function oxlint(cwd: string, args: string[]) {
  try {
    return (await run(process.execPath, [resolve("node_modules/oxlint/bin/oxlint"), ...args], { cwd })).stdout
  } catch (error) {
    return (error as { stdout: string }).stdout
  }
}

function result<Value>(results: Map<string, Value>, path: string) {
  return () => {
    const value = results.get(path)
    if (value === undefined) throw new Error(`${path} wasn't linted: declare it outside the tests.`)
    return value
  }
}

/**
 * Lints fixtures with a shipped plugin and each fixture's own rules, as a consumer's oxlint would. Declare each
 * fixture outside the tests (at the top level or in a describe): `lint` and `fix` return a getter, and all of them run
 * before the first test, in one oxlint process for the lints and one for the fixes.
 */
export function eskaisLinter(prefix: string, plugin = "registry/rules/eskais-oxlint-plugin.js") {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  const linted: Fixture[] = []
  const fixed: Fixture[] = []
  const diagnostics = new Map<string, Diagnostic[]>()
  const output = new Map<string, string>()

  function add(
    list: Fixture[],
    kind: string,
    rules: Rules,
    source: string,
    file: string,
    files: Record<string, string> = {},
  ) {
    const folder = `${kind}${String(list.length)}`
    const path = `${folder}/${file}`
    const beside = Object.entries(files).map(([name, content]) => [`${folder}/${name}`, content] as const)
    list.push({
      path,
      rules: typeof rules === "function" ? rules(folder) : rules,
      source,
      files: Object.fromEntries(beside),
    })
    return path
  }

  // Perf: two oxlint processes that load the JS plugin, which take seconds to start on a loaded machine.
  beforeAll(async () => {
    const fixtures = [...linted, ...fixed]
    for (const { path, source, files } of fixtures) {
      for (const [file, content] of [[path, source], ...Object.entries(files)] as const) {
        mkdirSync(join(dir, file, ".."), { recursive: true })
        writeFileSync(join(dir, file), content)
      }
    }
    writeFileSync(
      join(dir, ".oxlintrc.json"),
      JSON.stringify({
        plugins: [],
        jsPlugins: [resolve(plugin).replaceAll("\\", "/")],
        categories: { correctness: "off" },
        overrides: fixtures.map(({ path, rules }) => ({ files: [path], rules })),
      }),
    )
    const [report] = await Promise.all([
      linted.length ? oxlint(dir, ["--format", "json", ...linted.map(({ path }) => path)]) : undefined,
      fixed.length ? oxlint(dir, ["--fix", ...fixed.map(({ path }) => path)]) : undefined,
    ])
    for (const { path } of linted) diagnostics.set(path, [])
    for (const diagnostic of report ? (JSON.parse(report) as OxlintReport).diagnostics : []) {
      diagnostics.get(diagnostic.filename.replaceAll("\\", "/"))?.push({
        line: diagnostic.labels[0]?.span.line,
        message: diagnostic.message,
      })
    }
    for (const found of diagnostics.values()) found.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
    for (const { path } of fixed) output.set(path, readFileSync(join(dir, path), "utf8"))
  }, 60_000)
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  return {
    /**
     * `files` are written beside the fixture, by their path from its folder (`{ "messages/en.json": "…" }`); `rules`
     * can be a function of that folder's path from the linter's working directory.
     */
    lint: (rules: Rules, source: string, file = "fixture.tsx", files?: Record<string, string>) =>
      result(diagnostics, add(linted, "lint", rules, source, file, files)),
    fix: (rules: Record<string, unknown>, source: string, file = "fixture.tsx") =>
      result(output, add(fixed, "fix", rules, source, file)),
  }
}
