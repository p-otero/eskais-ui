import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { AppProblemCode } from "../../src/app/check-app-problem.ts"
import { main } from "../../src/cli/cli.ts"
import { isRecord } from "../../src/core/guards.ts"
import { ProblemCode } from "../../src/cli/i18n-check.ts"
import { apiFetchLines, rawFetches } from "../../src/cli/source-scan.ts"
import { checkAppProject, type CheckReport } from "../../src/cli/check.ts"

const fixtures = resolve(import.meta.dirname, "..", "fixtures", "apps")

async function run(dir: string, args: readonly string[] = []) {
  const lines: string[] = []
  const code = await main(["check", ...args], dir, (line) => lines.push(line))
  return { code, output: lines.join("\n") }
}

const isReport = (value: unknown): value is CheckReport => isRecord(value) && Array.isArray(value.problems)

// Perf: each check bundles the app with Rolldown, zod included, and imports the bundle: a few hundred milliseconds, and
// seconds on a loaded machine. So a test checks each project once, through the command line, and has its own timeout.
async function report(dir: string, args: readonly string[] = []) {
  const { code, output } = await run(dir, [...args, "--json"])
  const parsed: unknown = JSON.parse(output)
  if (!isReport(parsed)) throw new Error(`check --json printed no report: ${output}`)
  return { code, ...parsed, codes: parsed.problems.map((problem) => problem.code) }
}

describe("app-sdk check", { timeout: 30_000 }, () => {
  test("passes a complete app, its catalogs and its sources", async () => {
    const { code, ok, app, problems } = await report(join(fixtures, "clean"))
    expect({ code, ok, app, problems }).toEqual({ code: 0, ok: true, app: "app.ts", problems: [] })
    expect((await run(join(fixtures, "clean"))).output).toBe("app.ts\n0 errors, 0 warnings")
  })

  test("reports the definitions, then the catalogs, then each hand fetch of the API", async () => {
    const { code, ok, errors, warnings, codes, problems } = await report(join(fixtures, "broken"))
    expect({ code, ok, errors, warnings }).toEqual({ code: 1, ok: false, errors: 11, warnings: 1 })
    expect(codes).toEqual([
      AppProblemCode.actionLabel,
      AppProblemCode.actionLabel,
      AppProblemCode.untranslatedLabel,
      AppProblemCode.navMissingResource,
      AppProblemCode.navMissingResource,
      AppProblemCode.destructiveWithoutConfirm,
      AppProblemCode.fieldLabel,
      AppProblemCode.tenantTransport,
      ProblemCode.missing,
      ProblemCode.missing,
      AppProblemCode.rawFetch,
      AppProblemCode.rawFetch,
    ])
    expect(problems.filter((problem) => problem.code === AppProblemCode.rawFetch)).toEqual([
      expect.objectContaining({ file: "src/orders-screen.ts", line: 4 }),
      expect.objectContaining({ file: "src/orders-screen.ts", line: 10 }),
    ])
    const { output } = await run(join(fixtures, "broken"))
    expect(output).toContain("warning untranslated-label")
    expect(output).toContain("at resource orders")
    expect(output).toContain("at src/orders-screen.ts:4")
    expect(output.split("\n").at(-1)).toBe("11 errors, 1 warning")
  })

  test("reads every word, also those out of the app, and warns of the ones a language lacks or gives for nothing", async () => {
    const { code, problems } = await report(join(fixtures, "scoped"))
    expect(code).toBe(0)
    expect(problems.map(({ code: said, message }) => [said, message])).toEqual([
      [AppProblemCode.untranslatedLabel, 'notes shows "Groceries" in es'],
      [AppProblemCode.untranslatedLabel, 'preferences (words.ts) shows "Per page." in es'],
      [AppProblemCode.untranslatedLabel, 'screen (words.ts) shows "My notes" in es'],
      [AppProblemCode.untranslatedLabel, 'colour (words.ts) shows "Red" in es'],
      [
        AppProblemCode.unusedTranslation,
        "notes.archive writes no success of its own, and its es translation gives one",
      ],
      [AppProblemCode.unusedTranslation, "notes writes no newRows of its own, and its es translation gives one"],
      [AppProblemCode.wordModules, expect.stringContaining("the words of broken-words.ts aren't checked")],
    ])
  })

  test("--strict fails on warnings; --app and --export pick the module and its export", async () => {
    const dir = join(fixtures, "named")
    const named = await report(dir, ["--app", "definitions.ts", "--export", "shop"])
    expect({ code: named.code, app: named.app, problems: named.problems }).toEqual({
      code: 0,
      app: "definitions.ts",
      problems: [],
    })
    const wrongName = await report(dir, ["--app", "definitions.ts", "--export", "nothing"])
    expect(wrongName.problems).toEqual([
      expect.objectContaining({
        code: AppProblemCode.appModule,
        message: "definitions.ts exports no app named nothing",
      }),
    ])
    const broken = join(fixtures, "broken")
    const strict = await run(broken, ["--strict", "--src", "src", "--json"])
    expect(strict.code).toBe(1)
    expect(JSON.parse(strict.output)).toEqual(await checkAppProject({ strict: true, src: ["src"] }, broken))
  })

  test("without an app module it says where to put one, and still reads the sources", async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-sdk-check-"))
    writeFileSync(join(dir, "screen.ts"), `export const load = () => fetch("/api/tickets")\n`)
    const { code, codes, app } = await report(dir)
    expect({ code, app, codes }).toEqual({
      code: 1,
      app: undefined,
      codes: [AppProblemCode.appModule, AppProblemCode.rawFetch],
    })
    writeFileSync(join(dir, "app.ts"), "export const app = {}\n")
    expect((await report(dir)).problems[0]).toMatchObject({ code: AppProblemCode.appModule, file: "app.ts" })
  })

  test.each(["admin", "src/admin"])("finds the app beside its definitions, in %s/", async (folder) => {
    const dir = mkdtempSync(join(tmpdir(), "app-sdk-check-"))
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, "app.ts"), "export const app = {}\n")
    expect((await report(dir)).problems[0]).toMatchObject({
      code: AppProblemCode.appModule,
      file: `${folder}/app.ts`,
    })
  })
})

describe("the source scan", () => {
  test("finds what eskais/data-through-resource finds, and leaves the rest", () => {
    const source = [
      `const base = "/api/orders"`,
      `fetch(base)`,
      `fetch("/api")`,
      "globalThis.fetch(`${origin}/api/orders?page=1`)",
      `fetch("/apiary")`,
      `fetch("https://example.com/api/orders")`,
      `client.fetch("/api/orders")`,
      `// oxlint-disable-next-line eskais/data-through-resource -- an upload`,
      `fetch("/api/upload")`,
    ].join("\n")
    expect(apiFetchLines(source)).toEqual([2, 3, 4])
    expect(apiFetchLines(`import { restService } from "@eskais/app-sdk"\nfetch("/api/x")`)).toEqual([])
    expect(apiFetchLines(`import type { App } from "@eskais/app-sdk"\nfetch("/api/x")`)).toEqual([2])
  })

  test("a fetch function an action runs or a query reads isn't a hand fetch, as adopting's stages 0 and 1 keep it", () => {
    const dir = mkdtempSync(join(tmpdir(), "app-sdk-stage1-"))
    writeFileSync(
      join(dir, "api.ts"),
      [
        `export const fetchTickets = (signal?: AbortSignal) => fetch("/api/tickets", { signal })`,
        `export async function fetchStats(signal?: AbortSignal) {`,
        `  const response = await fetch("/api/stats", { signal })`,
        `  return response.json()`,
        `}`,
        `export const closeTicket = (id: number) =>`,
        '  fetch(`/api/tickets/${String(id)}/close`, { method: "POST" })',
      ].join("\n"),
    )
    writeFileSync(
      join(dir, "app-sdk.ts"),
      [
        `import { defineAction, defineQuery } from "@eskais/app-sdk"`,
        `import { closeTicket, fetchStats } from "./api"`,
        `export const close = defineAction({ id: "tickets.close", run: () => closeTicket(1) })`,
        `export const stats = defineQuery({ key: ["stats"], read: () => fetchStats() })`,
      ].join("\n"),
    )
    expect(rawFetches(["."], dir).map((problem) => `${problem.file ?? ""}:${String(problem.line ?? "")}`)).toEqual([
      "api.ts:1",
    ])
  })
})
