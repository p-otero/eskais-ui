import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { AppProblemCode } from "../../src/index.ts"
import { main } from "../../src/cli/cli.ts"
import { ProblemCode } from "../../src/cli/i18n-check.ts"
import { apiFetchLines } from "../../src/cli/source-scan.ts"
import { checkAppProject, type CheckArgs } from "../../src/cli/check.ts"

const fixtures = resolve(import.meta.dirname, "..", "fixtures", "apps")

async function run(dir: string, args: readonly string[] = []) {
  const lines: string[] = []
  const code = await main(["check", ...args], dir, (line) => lines.push(line))
  return { code, output: lines.join("\n") }
}

async function report(dir: string, args: readonly string[] = [], check: CheckArgs = {}) {
  const { code, output } = await run(dir, [...args, "--json"])
  const parsed = await checkAppProject(check, dir)
  expect(JSON.parse(output)).toEqual(parsed)
  return { code, ...parsed, codes: parsed.problems.map((problem) => problem.code) }
}

describe("app-sdk check", () => {
  test("passes a complete app, its catalogs and its sources", async () => {
    const { code, ok, app, problems } = await report(join(fixtures, "clean"))
    expect({ code, ok, app, problems }).toEqual({ code: 0, ok: true, app: "app.ts", problems: [] })
    expect((await run(join(fixtures, "clean"))).output).toBe("app.ts\n0 errors, 0 warnings")
  })

  test("reports the definitions, then the catalogs, then each hand fetch of the API", async () => {
    const { code, ok, errors, warnings, codes, problems } = await report(join(fixtures, "broken"))
    expect({ code, ok, errors, warnings }).toEqual({ code: 1, ok: false, errors: 12, warnings: 6 })
    expect(codes).toEqual([
      AppProblemCode.resourceWithoutPermissions,
      AppProblemCode.unknownRuleResource,
      AppProblemCode.actionWithoutPermission,
      AppProblemCode.actionWithoutPermission,
      AppProblemCode.actionWithoutPermission,
      AppProblemCode.actionLabel,
      AppProblemCode.actionLabel,
      AppProblemCode.literalLabel,
      AppProblemCode.refusalWithoutReason,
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
    expect(output).toContain("error   resource-without-permissions")
    expect(output).toContain("at resource orders")
    expect(output).toContain("at src/orders-screen.ts:4")
    expect(output.split("\n").at(-1)).toBe("12 errors, 6 warnings")
  })

  test("--strict fails on warnings; --app and --export pick the module and its export", async () => {
    const dir = join(fixtures, "named")
    const named = await report(dir, ["--app", "definitions.ts", "--export", "shop"], {
      app: "definitions.ts",
      export: "shop",
    })
    expect({ code: named.code, app: named.app, problems: named.problems }).toEqual({
      code: 0,
      app: "definitions.ts",
      problems: [],
    })
    const wrongName = await report(dir, ["--app", "definitions.ts", "--export", "nothing"], {
      app: "definitions.ts",
      export: "nothing",
    })
    expect(wrongName.problems).toEqual([
      expect.objectContaining({
        code: AppProblemCode.appModule,
        message: "definitions.ts exports no app named nothing",
      }),
    ])
    const strict = await report(join(fixtures, "broken"), ["--strict", "--src", "src"], { strict: true, src: ["src"] })
    expect(strict.ok).toBe(false)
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
})
