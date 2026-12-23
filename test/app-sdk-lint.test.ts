import { readdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join, relative, sep } from "node:path"

import { expect, test } from "vitest"

import oxlintrc from "../.oxlintrc.json"
import rootPackage from "../package.json"
import packageTsconfig from "../packages/app-sdk/tsconfig.json"
import strict from "../tooling/oxlint-type-aware-app-sdk.json"

const root = join(import.meta.dirname, "..")

type Override = { files: string[]; rules: Record<string, unknown> }
const overrides: Override[] = oxlintrc.overrides

const ruleFor = (files: string, rule: string) =>
  overrides.find((override) => override.files.includes(files) && rule in override.rules)?.rules[rule]

test("the App SDK runs no-loose-semantic-literals over its own folder", () => {
  expect(ruleFor("packages/app-sdk/**", "p-otero/no-loose-semantic-literals")).toEqual([
    "error",
    { roots: ["packages/app-sdk"] },
  ])
  expect(ruleFor("packages/app-sdk/**", "typescript/no-explicit-any")).toBe("error")
  expect(ruleFor("packages/app-sdk/**", "eskais/comment-tags")).toBe("error")
})

test("import boundaries keep the layers apart", () => {
  const rule = ruleFor("packages/app-sdk/**", "p-otero/import-boundaries")
  expect(Array.isArray(rule) && rule[0]).toBe("error")
  const options = Array.isArray(rule)
    ? (rule[1] as { boundaries: { id: string; from: string; to: string }[] })
    : undefined
  const byId = new Map(options?.boundaries.map((boundary) => [boundary.id, boundary]))
  const core = byId.get("app-sdk-core")
  expect(new RegExp(core?.to ?? "^$", "u").test("react")).toBe(true)
  expect(new RegExp(core?.to ?? "^$", "u").test("@tanstack/react-query")).toBe(true)
  expect(new RegExp(core?.to ?? "^$", "u").test("@ui-sdk/core")).toBe(true)
  expect(new RegExp(core?.from ?? "^$", "u").test("packages/app-sdk/src/react/hooks/use-nav.ts")).toBe(false)
  expect(new RegExp(byId.get("app-sdk-react")?.to ?? "^$", "u").test("@/lib/narrow")).toBe(true)
  expect(new RegExp(core?.from ?? "^$", "u").test("packages/app-sdk/src/testing/index.ts")).toBe(false)
  expect(new RegExp(byId.get("app-sdk-testing")?.to ?? "^$", "u").test("next/navigation")).toBe(true)
  const eskais = byId.get("eskais-ui-below-app-sdk")
  expect(new RegExp(eskais?.to ?? "^$", "u").test("@eskais/app-sdk/react")).toBe(true)
  expect(
    new RegExp((eskais as { fromNot?: string } | undefined)?.fromNot ?? "^$", "u").test(
      "registry/ui/resource-table.tsx",
    ),
  ).toBe(true)
  expect(
    new RegExp((eskais as { fromNot?: string } | undefined)?.fromNot ?? "^$", "u").test("registry/ui/shell.tsx"),
  ).toBe(false)
})

test("the strict type-aware config keeps every rule, and bun run lint runs it on the package and the blocks", () => {
  const required = [
    "typescript/restrict-template-expressions",
    "typescript/no-unsafe-type-assertion",
    "typescript/no-explicit-any",
    "typescript/no-floating-promises",
    "typescript/no-misused-promises",
    "typescript/switch-exhaustiveness-check",
    "typescript/strict-boolean-expressions",
    "typescript/no-unsafe-argument",
    "typescript/no-unsafe-assignment",
    "typescript/no-unsafe-call",
    "typescript/no-unsafe-member-access",
    "typescript/no-unsafe-return",
  ]
  const rules: Record<string, unknown> = strict.rules
  for (const rule of required) expect([rule, rules[rule]]).toEqual([rule, expect.anything()])
  for (const rule of required) expect(String(Array.isArray(rules[rule]) ? rules[rule][0] : rules[rule])).toBe("error")
  expect(rootPackage.scripts.lint).toContain("bun run lint:app-sdk")
  const script = rootPackage.scripts["lint:app-sdk"]
  for (const target of ["packages/app-sdk", "registry/ui/resource-*.tsx", "registry/ui/nav-*.tsx", "--deny-warnings"])
    expect(script).toContain(target)
  expect(rootPackage.scripts.typecheck).toContain("tsc -p packages/app-sdk/tsconfig.json")
})

test("the package's tsconfig is strict", () => {
  expect(packageTsconfig.compilerOptions).toMatchObject({
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noImplicitOverride: true,
    verbatimModuleSyntax: true,
  })
})

const built = new Set(["dist", "node_modules"])

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return built.has(entry.name) ? [] : sources(path)
    return /\.tsx?$/u.test(entry.name) ? [path] : []
  })
}

test("every assumeType in the package says why, and there are few", async () => {
  // Perf: each file is read once, all of them at a time; one by one, a busy disk took over 5 s.
  const files = await Promise.all(
    sources(join(root, "packages/app-sdk")).map(async (path) => ({ path, text: await readFile(path, "utf8") })),
  )
  const src = join(root, "packages/app-sdk/src", sep)
  const calls = files.flatMap(({ path, text }) => {
    if (!path.startsWith(src) || !text.includes("assumeType")) return []
    const lines = text.split("\n")
    return lines.flatMap((line, index) =>
      /\bassumeType\s*[<(]/u.test(line) && !line.includes("function assumeType") && !line.trimStart().startsWith("//")
        ? [
            {
              where: `${relative(root, path)}:${String(index + 1)}`,
              context: lines.slice(Math.max(0, index - 5), index),
            },
          ]
        : [],
    )
  })
  const unexplained = calls.filter(({ context }) => !context.some((line) => line.includes("Workaround:")))
  expect(unexplained.map((call) => call.where)).toEqual([])
  expect(calls.length).toBeGreaterThan(0)
  expect(calls.length).toBeLessThanOrEqual(52)
  const disables = files.flatMap(({ path, text }) =>
    text.includes("oxlint-disable")
      ? text
          .split("\n")
          .filter((line) => line.includes("oxlint-disable") && !/ -- \S/u.test(line))
          .map((line) => `${relative(root, path)}: ${line.trim()}`)
      : [],
  )
  expect(disables).toEqual([])
})
