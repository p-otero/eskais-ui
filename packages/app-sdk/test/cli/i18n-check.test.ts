import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { describe, expect, test } from "vitest"

import { ProblemSeverity } from "../../src/app/check-app.ts"
import { main } from "../../src/cli/cli.ts"
import { isString } from "../../src/core/guards.ts"
import { checkI18n, ProblemCode } from "../../src/cli/i18n-check.ts"
import { checkProject, type CheckArgs } from "../../src/cli/i18n.ts"
import { findCatalogDirs, shippedCatalogs } from "../../src/cli/i18n-files.ts"
import { keysIn } from "../../src/cli/i18n-keys.ts"

function project(files: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), "app-sdk-i18n-"))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), isString(content) ? content : JSON.stringify(content, null, 2))
  }
  return dir
}

function run(dir: string, args: readonly string[] = []) {
  const lines: string[] = []
  const code = main(["i18n", "check", ...args], dir, (line) => lines.push(line))
  return { code, output: lines.join("\n") }
}

function printedReport(dir: string, argv: readonly string[] = [], check: CheckArgs = {}) {
  const { code, output } = run(dir, [...argv, "--json"])
  const parsed = checkProject(check, dir)
  if (parsed === undefined) throw new Error("no catalog")
  expect(JSON.parse(output)).toEqual(parsed)
  return { code, ...parsed, found: parsed.problems.map((problem) => [problem.code, problem.key ?? problem.keys]) }
}

const clean = {
  "messages/en.json": {
    resources: {
      orders: { one: "Order", other: "Orders", fields: { placedAt: "Placed" }, actions: { markPaid: "Mark paid" } },
    },
    orders: { reminded: "{count, plural, one {Reminder sent} other {# reminders sent}}" },
  },
  "messages/es.json": {
    resources: {
      orders: {
        one: "Pedido",
        other: "Pedidos",
        gender: "m",
        fields: { placedAt: "Fecha" },
        actions: { markPaid: "Marcar pagado" },
      },
    },
    orders: { reminded: "{count, plural, one {Recordatorio enviado} other {# recordatorios enviados}}" },
  },
  "src/orders.tsx": `export const a = msg("orders.reminded")\nexport const b = t("save")\nexport const c = msg(std.save)\n`,
}

describe("app-sdk i18n check", () => {
  test("passes a clean project: a gender only one language has, shipped keys and std constants", () => {
    const { code, ok, errors, warnings, catalogs } = printedReport(project(clean))
    expect({ code, ok, errors, warnings }).toEqual({ code: 0, ok: true, errors: 0, warnings: 0 })
    expect(catalogs).toEqual([{ dir: "messages", reference: "en", locales: ["en", "es"] }])
  })

  test("fails on missing, orphan and unknown keys, ICU syntax and placeholders that differ", () => {
    const dir = project({
      "messages/en.json": {
        orders: { onlyPending: "Only pending orders", count: "{count} orders", broken: "{count, plural, one {x}" },
      },
      "messages/es.json": { orders: { count: "{total} pedidos", broken: "x", extra: "Sobra" } },
      "src/a.tsx": `export const a = <Button>{t("orders.nowhere")}</Button>\nconst dynamic = t(\`orders.\${kind}\`)\n`,
    })
    const { code, ok, found, problems } = printedReport(dir)
    expect({ code, ok }).toEqual({ code: 1, ok: false })
    expect(found).toEqual([
      [ProblemCode.missing, "orders.onlyPending"],
      [ProblemCode.orphan, "orders.extra"],
      [ProblemCode.syntax, "orders.broken"],
      [ProblemCode.placeholders, "orders.count"],
      [ProblemCode.unknownKey, "orders.nowhere"],
    ])
    expect(problems.find((problem) => problem.code === ProblemCode.placeholders)?.message).toBe(
      "orders.count takes {total} in es and {count} in en",
    )
    expect(problems.find((problem) => problem.code === ProblemCode.unknownKey)).toMatchObject({
      file: "src/a.tsx",
      line: 1,
    })
  })

  test("warns about words the package ships and short texts worded in several places, and --strict fails on them", () => {
    const dir = project({
      "messages/en.json": {
        resources: {
          customers: { one: "Customer", fields: { name: "Name", status: "Status", taxId: "Tax id" } },
          orders: { one: "Order", fields: { name: "Order name" }, actions: { export: "Export" } },
        },
        dialogs: { keep: "Save" },
        nav: { reports: "Monthly reports" },
        dashboard: { title: "Monthly reports" },
        scopes: { pending: "Pending" },
        values: { pending: "Pending" },
      },
      "messages/es.json": {
        resources: {
          customers: { one: "Cliente", fields: { name: "Nombre", status: "Situación", taxId: "NIF" } },
          orders: { one: "Pedido", fields: { name: "Nombre del pedido" }, actions: { export: "Exportar" } },
        },
        dialogs: { keep: "Guardar" },
        nav: { reports: "Informes mensuales" },
        dashboard: { title: "Informes mensuales" },
        scopes: { pending: "Pendientes" },
        values: { pending: "Pendiente" },
      },
    })
    const { code, warnings, found, problems } = printedReport(dir)
    expect({ code, warnings }).toEqual({ code: 0, warnings: 4 })
    expect(found).toEqual([
      [ProblemCode.standardDuplicate, "resources.customers.fields.name"],
      [ProblemCode.standardDuplicate, "resources.orders.actions.export"],
      [ProblemCode.standardDuplicate, "dialogs.keep"],
      [ProblemCode.repeated, ["nav.reports", "dashboard.title"]],
    ])
    expect(problems.map((problem) => problem.suggestion)).toEqual([
      "delete it: a resource's field falls back to fields.name",
      "delete it and give the action label: msg(std.export)",
      "delete it and use msg(std.save)",
      "keep one key and use it from every place, so a translator words it once",
    ])
    expect(printedReport(dir, ["--strict"], { strict: true }).code).toBe(1)
  })

  test("--max-action-words fails on long action labels in any language", () => {
    const dir = project({
      "messages/en.json": { resources: { orders: { actions: { remind: "Remind {name}" } } } },
      "messages/es.json": { resources: { orders: { actions: { remind: "Enviar un recordatorio a {name}" } } } },
    })
    expect(printedReport(dir).code).toBe(0)
    const { code, found, problems } = printedReport(dir, ["--max-action-words", "3"], { maxActionWords: 3 })
    expect(code).toBe(1)
    expect(found).toEqual([[ProblemCode.longAction, "resources.orders.actions.remind"]])
    expect(problems[0]).toMatchObject({ severity: ProblemSeverity.error, locale: "es" })
    expect(run(dir, ["--max-action-words", "none"]).code).toBe(2)
  })

  test("finds catalog folders outside dependencies and builds, takes --messages and --default, and reads bad JSON as an error", () => {
    const dir = project({
      "app/i18n/en.json": { a: "A" },
      "node_modules/x/locales/en.json": { b: "B" },
      "dist/messages/en.json": { c: "C" },
      "copy/fr.json": { a: "A", d: "D" },
      "copy/en.json": "{ not json",
    })
    expect(findCatalogDirs(dir).map((found) => found.slice(dir.length + 1).replaceAll("\\", "/"))).toEqual(["app/i18n"])
    const { found, catalogs } = printedReport(dir, ["--messages", "copy", "--default", "fr"], {
      messages: ["copy"],
      reference: "fr",
    })
    expect(catalogs).toEqual([{ dir: "copy", reference: "fr", locales: ["fr"] }])
    expect(found).toEqual([[ProblemCode.invalidCatalog, undefined]])
    expect(run(project({ "src/a.ts": "" })).output).toMatch(/No catalog found/u)
    expect(run(project({ "src/a.ts": "" })).code).toBe(0)
  })

  test("prints a readable report", () => {
    const dir = project({ ...clean, "src/b.tsx": `t("orders.gone")` })
    const { code, output } = run(dir)
    expect(code).toBe(1)
    expect(output).toContain("messages/ (en, es)")
    expect(output).toContain(
      "  error   unknown-key        orders.gone is used in code and no catalog has it\n    at src/b.tsx:1",
    )
    expect(output).toMatch(/1 error, 0 warnings, 3 keys in code$/u)
  })
})

test("reads the literal keys of msg() and t(), and not other calls or dynamic keys", () => {
  const source = `msg("a.b")\nconst x = i18n.t('c')\nformat("no")\nt(\`d\`)\nt(\`e.\${f}\`)\nsplit("g")`
  expect(keysIn(source, "x.ts").uses.map((use) => [use.key, use.line])).toEqual([
    ["a.b", 1],
    ["c", 2],
    ["d", 4],
  ])
})

const unknown = (files: Record<string, unknown>) => {
  const catalog = {
    app: { orders: { title: "Orders", taken: "Taken" }, signedOut: { at: "Left at {when}" } },
    eskais: { orders: { approved: "Approved" } },
  }
  const report = checkProject({}, project({ "messages/en.json": catalog, ...files }))
  return report?.problems.filter(({ code }) => code === ProblemCode.unknownKey).map(({ key, line }) => [key, line])
}

describe("keys of a catalog with sections", () => {
  test("a next-intl key counts with its namespace, however its `t` is made", () => {
    expect(
      unknown({
        "src/orders.tsx": `import { useTranslations } from "next-intl"
export function Orders() {
  const t = useTranslations("app.orders")
  return <p>Don't {t("title")} {t.rich("taken", {})}</p>
}
export function All() {
  const words = useTranslations()
  return <p>{words("app.orders.title")}</p>
}
`,
        "src/page.tsx": `import { getTranslations as translations } from "next-intl/server"
export async function generateMetadata() {
  const t = await translations({ locale: "en", namespace: "app.orders" })
  return { title: t("title") }
}
export default async function Page() {
  const [t, left] = await Promise.all([translations("app.orders"), translations("app.signedOut")])
  return <p>{t("taken")}{left("at", { when: 1 })}</p>
}
`,
      }),
    ).toEqual([])
  })

  test("a next-intl key its namespace lacks is reported by its whole name, though another section or the package has it", () => {
    expect(
      unknown({
        "src/orders.tsx": `import { useTranslations } from "next-intl"
export function Orders() {
  const t = useTranslations("app.orders")
  return <p>{t("titel")}{t("at")}{t("close")}</p>
}
export function Left() {
  const t = useTranslations("app.signedOut")
  return <p>{t("title")}</p>
}
`,
      }),
    ).toEqual([
      ["app.orders.titel", 4],
      ["app.orders.at", 4],
      ["app.orders.close", 4],
      ["app.signedOut.title", 8],
    ])
  })

  test("a `t` whose namespace isn't in sight is reported only when no section has the key", () => {
    expect(
      unknown({
        "src/label.ts": `import type { Translator } from "next-intl"
export const label = (t: Translator) => [t("title"), t("titel")]
`,
      }),
    ).toEqual([["titel", 2]])
  })

  test("App SDK's keys are the ones of the sections its languages are given", () => {
    const definitions = `export const words = [msg("orders.approved"), msg("signedOut.at"), msg("orders.title"), msg("close")]\n`
    const locale = `export const localeOf = (code) =>
  defineLocale(code, { base: messages[code].eskais, messages: { signedOut: messages[code].app.signedOut } })
`
    expect(unknown({ "src/a.ts": definitions, "src/locale.ts": locale })).toEqual([["orders.title", 1]])
    const adapted = `import { useTranslations } from "next-intl"
export function useLocaleOfApp() {
  const t = useTranslations("eskais")
  return fromNextIntl(t, { locale: "en" })
}
`
    expect(unknown({ "src/a.ts": definitions, "src/locale.ts": adapted })).toEqual([
      ["signedOut.at", 1],
      ["orders.title", 1],
    ])
    const merged = `import { useTranslations } from "next-intl"
export function SignIn() {
  const t = useTranslations("eskais.session")
  return <p>{t("signIn")}{t("signInn")}</p>
}
`
    expect(unknown({ "src/sign-in.tsx": merged, "src/locale.ts": locale })).toEqual([["eskais.session.signInn", 4]])
  })
})

test("compares with the shipped catalogs of the language, or of its base language", () => {
  const shipped = shippedCatalogs()
  expect([...shipped.keys()].toSorted()).toEqual(["de", "en", "es", "fr", "pt"])
  const problems = checkI18n({
    sets: [
      {
        dir: "messages",
        locales: [
          { code: "es-MX", file: "messages/es-MX.json", messages: { "forms.ok": "Guardar" } },
          { code: "fr-CA", file: "messages/fr-CA.json", messages: { "forms.ok": "Enregistrer" } },
        ],
      },
    ],
    uses: [],
    shipped,
  })
  expect(problems.map((problem) => [problem.code, problem.key])).toEqual([[ProblemCode.standardDuplicate, "forms.ok"]])
})
