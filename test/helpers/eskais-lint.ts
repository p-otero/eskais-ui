import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterAll } from "vitest"

type Diagnostic = { line: number | undefined; message: string }

/** Lints a fixture with the shipped eskais plugin and only the given rules, as a consumer's oxlint would. */
export function eskaisLinter(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  function configure(rules: Record<string, unknown>) {
    writeFileSync(
      join(dir, ".oxlintrc.json"),
      JSON.stringify({
        plugins: [],
        jsPlugins: [resolve("registry/rules/eskais-oxlint-plugin.js").replaceAll("\\", "/")],
        categories: { correctness: "off" },
        rules,
      }),
    )
  }

  function run(args: string[]) {
    try {
      return execFileSync(process.execPath, [resolve("node_modules/oxlint/bin/oxlint"), ...args], {
        cwd: dir,
        encoding: "utf8",
      })
    } catch (error) {
      return (error as { stdout: string }).stdout
    }
  }

  function lint(rules: Record<string, unknown>, source: string, file = "fixture.tsx"): Diagnostic[] {
    configure(rules)
    writeFileSync(join(dir, file), source)
    const { diagnostics } = JSON.parse(run(["--format", "json", file])) as {
      diagnostics: { message: string; labels: { span: { line: number } }[] }[]
    }
    return diagnostics
      .map((diagnostic) => ({ line: diagnostic.labels[0]?.span.line, message: diagnostic.message }))
      .toSorted((a, b) => (a.line ?? 0) - (b.line ?? 0))
  }

  function fix(rules: Record<string, unknown>, source: string): string {
    configure(rules)
    writeFileSync(join(dir, "fixture.tsx"), source)
    run(["--fix", "fixture.tsx"])
    return readFileSync(join(dir, "fixture.tsx"), "utf8")
  }

  return { lint, fix }
}
