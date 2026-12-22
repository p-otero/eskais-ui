import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { main } from "../../src/cli/cli.ts"
import { ProblemCode } from "../../src/cli/i18n-check.ts"
import { checkProject } from "../../src/cli/i18n.ts"
import { AuditSource, placeholderProblem } from "../../src/cli/i18n-translate.ts"
import { providerLabel, ProviderTask } from "../../src/cli/provider.ts"

const script = resolve(import.meta.dirname, "..", "fixtures", "providers", "fake-provider.ts")
const provider = (mode: string) => `"${process.execPath}" "${script}" ${mode}`

function project(en: object, others: Record<string, object> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "app-sdk-translate-"))
  mkdirSync(join(dir, "messages"))
  writeFileSync(join(dir, "messages", "en.json"), `${JSON.stringify(en, null, 2)}\n`)
  for (const [code, messages] of Object.entries(others))
    writeFileSync(join(dir, "messages", `${code}.json`), `${JSON.stringify(messages, null, 4)}\n`)
  return dir
}

async function run(dir: string, args: readonly string[]) {
  const lines: string[] = []
  const code = await main(["i18n", ...args], dir, (line) => lines.push(line))
  return { code, output: lines.join("\n") }
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"))

// Perf: the provider is a shell command, a process per language, which takes seconds to start on a loaded machine.
const providerTimeout = { timeout: 60_000 }

const en = {
  orders: {
    title: "Orders",
    count: "{count, plural, one {# order} other {# orders}}",
    greeting: "Hello <b>{name}</b>",
    gender: "m",
  },
}

describe("app-sdk i18n translate", providerTimeout, () => {
  test("fills the missing keys, keeps the catalog's shape and lists each translation for review", async () => {
    const dir = project(en, { fr: { orders: { title: "Commandes" } } })
    const { code, output } = await run(dir, ["translate", "--to", "fr,de", "--provider", provider("translate")])
    expect(code).toBe(0)
    expect(output).toBe(["messages/fr.json: 2 wrote, 0 rejected", "messages/de.json: 3 wrote, 0 rejected"].join("\n"))
    expect(readJson(join(dir, "messages", "fr.json"))).toEqual({
      orders: {
        title: "Commandes",
        count: "[fr] {count, plural, one {# order} other {# orders}}",
        greeting: "[fr] Hello <b>{name}</b>",
      },
    })
    expect(readFileSync(join(dir, "messages", "fr.json"), "utf8")).toContain('\n    "orders"')
    const label = providerLabel(provider("translate"))
    expect(label).toMatch(/^node(?:\.exe)?$/u)
    expect(readJson(join(dir, "messages", "de.meta.json"))).toEqual({
      machine: {
        "orders.count": { source: en.orders.count, provider: label },
        "orders.greeting": { source: en.orders.greeting, provider: label },
        "orders.title": { source: "Orders", provider: label },
      },
    })
    const report = checkProject({}, dir)
    expect(report?.problems.map((problem) => [problem.code, problem.locale, problem.keys])).toEqual([
      [ProblemCode.machineTranslation, "de", ["orders.count", "orders.greeting", "orders.title"]],
      [ProblemCode.machineTranslation, "fr", ["orders.count", "orders.greeting"]],
    ])
    expect(report?.ok).toBe(true)
  })

  test("rejects a translation that breaks the placeholders, and writes nothing on a dry run", async () => {
    const dir = project(en, { fr: {} })
    const dry = await run(dir, ["translate", "--to", "fr", "--provider", provider("breaks"), "--dry-run", "--json"])
    expect(dry.code).toBe(1)
    expect(JSON.parse(dry.output)).toMatchObject({
      ok: false,
      dryRun: true,
      results: [
        {
          locale: "fr",
          written: ["orders.title"],
          rejected: [
            { key: "orders.count", reason: "takes no placeholder instead of {count}" },
            { key: "orders.greeting", reason: "takes no placeholder instead of {name}" },
          ],
        },
      ],
    })
    expect(readJson(join(dir, "messages", "fr.json"))).toEqual({})
    expect(existsSync(join(dir, "messages", "fr.meta.json"))).toBe(false)
  })

  test("reports keys the provider left out and a provider that fails, without writing them", async () => {
    const dir = project(en, { fr: {} })
    const partial = await run(dir, ["translate", "--to", "fr", "--provider", provider("partial")])
    expect(partial).toEqual({
      code: 0,
      output: "messages/fr.json: 2 wrote, 0 rejected, 1 unanswered\n  unanswered orders.title",
    })
    const failed = await run(dir, ["translate", "--to", "de", "--provider", provider("fail")])
    expect(failed.code).toBe(1)
    expect(failed.output).toContain("exited with 4: quota exceeded")
    expect(existsSync(join(dir, "messages", "de.json"))).toBe(false)
    expect((await run(dir, ["translate", "--to", "fr"])).code).toBe(2)
  })

  test("checks ICU syntax, placeholders and tags", () => {
    expect(placeholderProblem("{n} items", "{n} éléments")).toBeUndefined()
    expect(placeholderProblem("{a} and {b}", "{b} et {a}")).toBeUndefined()
    expect(placeholderProblem("{n, plural, one {#} other {#}}", "{n, plural, one {#}")).toBe(
      "isn't valid ICU MessageFormat",
    )
    expect(placeholderProblem("Hello <b>{name}</b>", "Bonjour {name}")).toBe("changes the tags")
    expect(providerLabel("https://translate.internal/v1?key=secret")).toBe("https://translate.internal")
    expect(providerLabel("my-translator --api-key secret")).toBe("my-translator")
    expect(ProviderTask.translate).not.toBe(ProviderTask.audit)
  })
})

describe("app-sdk i18n audit", providerTimeout, () => {
  test("prints suggestions, marks the ones that break placeholders and never writes", async () => {
    const fr = {
      orders: { title: "Liste complète des commandes", count: en.orders.count, greeting: "Bonjour <b>{name}</b>" },
    }
    const dir = project(en, { fr })
    const before = readFileSync(join(dir, "messages", "fr.json"), "utf8")
    const plain = await run(dir, ["audit"])
    expect(plain.code).toBe(0)
    expect(plain.output).toContain("messages/fr.json orders.title: 467% of the en length")
    const ai = await run(dir, ["audit", "--ai", "--provider", provider("audit"), "--json"])
    expect(ai.code).toBe(0)
    expect(JSON.parse(ai.output)).toEqual({
      ok: true,
      errors: [],
      suggestions: [
        expect.objectContaining({ key: "orders.title", source: AuditSource.length }),
        expect.objectContaining({
          key: "orders.title",
          source: AuditSource.provider,
          suggestion: "Liste complète des commandes!",
        }),
        expect.objectContaining({
          key: "orders.count",
          suggestion: "Plus court",
          breaks: "takes no placeholder instead of {count}",
        }),
        expect.objectContaining({
          key: "orders.greeting",
          suggestion: "Plus court",
          breaks: "takes no placeholder instead of {name}",
        }),
      ],
    })
    expect(readFileSync(join(dir, "messages", "fr.json"), "utf8")).toBe(before)
    expect((await run(dir, ["audit", "--ai"])).code).toBe(2)
    expect((await run(dir, ["audit", "--ai", "--provider", provider("fail")])).code).toBe(1)
  })
})
