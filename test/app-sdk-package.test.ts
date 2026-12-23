import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { appSdkVersion, pinsOf } from "../tooling/app-sdk-release.mjs"

const repo = join(import.meta.dirname, "..")
const packageDir = join(repo, "packages", "app-sdk")
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as {
  version: string
  private?: boolean
  bin: Record<string, string>
  exports: Record<string, string | Record<string, string>>
  publishConfig: Record<string, unknown>
  sideEffects: boolean
  dependencies?: Record<string, string>
  peerDependenciesMeta: Record<string, { optional?: boolean }>
}
const registry = JSON.parse(readFileSync(join(repo, "registry.json"), "utf8")) as Parameters<typeof pinsOf>[0]
const workflow = readFileSync(join(repo, ".github", "workflows", "npm.yml"), "utf8")
const skillFiles = readdirSync(join(packageDir, "skills"), { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".md"))
  .map((file) => `skills/${file.replaceAll("\\", "/")}`)
  .toSorted()

type Packed = { files: { path: string }[] }
let packed: string[] = []

function importsOf(file: string): string[] {
  const source = readFileSync(join(packageDir, file), "utf8")
  return [
    ...source.matchAll(/^(?:(?:import|export)\b[^"=(]*?\bfrom |import )"([^"\n]+)"|\bimport\("([^"]+)"\)/gmu),
  ].map((match) => match[1] ?? match[2] ?? "")
}

beforeAll(() => {
  execFileSync(process.execPath, [join(packageDir, "build.mjs")], { cwd: repo, stdio: "pipe" })
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: packageDir,
    encoding: "utf8",
    shell: process.platform === "win32",
  })
  const [result] = JSON.parse(output) as Packed[]
  packed = (result?.files ?? []).map((file) => file.path.replaceAll("\\", "/"))
}, 180_000)

describe("the @eskais/app-sdk package", () => {
  it("packs the build, its types, the API reference and the agent skill, and no source or tests", () => {
    for (const file of [
      "package.json",
      "README.md",
      "LICENSE",
      "dist/index.js",
      "dist/index.d.ts",
      "dist/react/index.js",
      "dist/react/index.d.ts",
      "dist/next/index.js",
      "dist/next/index.d.ts",
      "dist/next/server/index.js",
      "dist/next/server/index.d.ts",
      "dist/openapi/index.js",
      "dist/openapi/index.d.ts",
      "dist/query/index.js",
      "dist/query/index.d.ts",
      "dist/testing/index.js",
      "dist/testing/index.d.ts",
      "dist/cli/cli.js",
      "locales/en.json",
      "locales/es.json",
      "locales/fr.json",
      "locales/de.json",
      "locales/pt.json",
      "docs/api.md",
      "skills/eskais-app-sdk/SKILL.md",
      "skills/eskais-app-sdk/references/data-and-services.md",
    ])
      expect(packed).toContain(file)
    expect(
      packed
        .filter(
          (file) => !/^(dist\/|docs\/api\.md$|locales\/[a-z-]+\.json$|package\.json$|README\.md$|LICENSE$)/.test(file),
        )
        .toSorted(),
    ).toEqual(skillFiles)
    expect(packed.filter((file) => /\.test\.|(^|\/)test\/|\.tsx?$/.test(file) && !file.endsWith(".d.ts"))).toEqual([])
    for (const file of packed.filter((path) => path.endsWith(".js")))
      expect(packed, `${file} has no declarations`).toContain(file.replace(/\.js$/, ".d.ts"))
  })

  it("points every entry and the bin at packed files", () => {
    const targets = Object.values(manifest.exports).flatMap((target) =>
      typeof target === "string" ? [target] : Object.values(target),
    )
    for (const target of [...targets, ...Object.values(manifest.bin)])
      expect(packed).toContain(target.replace(/^\.\//, ""))
    expect(Object.keys(manifest.exports)).toEqual([
      ".",
      "./react",
      "./next",
      "./next/server",
      "./openapi",
      "./query",
      "./testing",
      "./appearance",
      "./files",
      "./files/react",
      "./live",
      "./live/react",
      "./history",
      "./history/react",
      "./features",
      "./features/react",
      "./settings",
      "./i18n",
      "./spring",
      "./settings/react",
      "./auth",
      "./auth/react",
      "./blocks",
      "./blocks/react",
      "./vite",
      "./locales/en.json",
      "./locales/es.json",
      "./locales/fr.json",
      "./locales/de.json",
      "./locales/pt.json",
      "./package.json",
    ])
  })

  it("declarations import the built JavaScript, not the source", () => {
    for (const file of packed.filter((path) => path.endsWith(".d.ts"))) {
      expect(readFileSync(join(packageDir, file), "utf8"), file).not.toMatch(/from "\.{1,2}\/[^"]+\.tsx?"/)
    }
  })

  it("keeps the core free of React, Next and TanStack, and installs nothing with the package", () => {
    const reached = new Map<string, string[]>()
    const visit = (file: string) => {
      if (reached.has(file)) return
      const imports = importsOf(file)
      reached.set(file, imports)
      for (const specifier of imports.filter((path) => path.startsWith(".")))
        visit(join(file, "..", specifier).replaceAll("\\", "/"))
    }
    for (const entry of ["dist/index.js", "dist/openapi/index.js"]) visit(entry)
    expect(reached.size).toBeGreaterThan(50)
    expect([...reached.values()].flat().filter((specifier) => !specifier.startsWith("."))).toEqual([])

    expect(manifest.dependencies).toBeUndefined()
    expect(packed.filter((file) => file.endsWith(".js") && importsOf(file).includes("rolldown"))).toEqual([])
  })

  it("keeps the test runners optional: the testing entry imports neither", () => {
    for (const runner of ["vitest", "@playwright/test"]) {
      expect(manifest.dependencies?.[runner]).toBeUndefined()
      expect(manifest.peerDependenciesMeta[runner]?.optional).toBe(true)
    }
    for (const file of packed.filter((path) => path.startsWith("dist/testing/")))
      expect(readFileSync(join(packageDir, file), "utf8"), file).not.toMatch(
        /from "(?:vitest|@playwright\/test|playwright|@ui-sdk\/[^"]+)"/,
      )
  })

  it("is public, tree-shakeable and published with provenance", () => {
    expect(manifest.private).toBeUndefined()
    expect(manifest.sideEffects).toBe(false)
    expect(manifest.publishConfig).toEqual({ access: "public", provenance: true })
  })

  it("is the version the registry items pin", () => {
    expect(appSdkVersion({ version: manifest.version, pins: pinsOf(registry) })).toBe(manifest.version)
    expect(pinsOf(registry).length).toBeGreaterThan(0)
    expect(() => appSdkVersion({ version: "0.2.0", pins: ["0.1.0"] })).toThrow(/0\.1\.0/)
  })

  it("the release builds, checks and publishes it when npm lacks its version", () => {
    expect(workflow).toContain("node tooling/app-sdk-release.mjs")
    expect(workflow).toContain("node packages/app-sdk/build.mjs")
    expect(workflow).toContain(
      'node tooling/app-sdk-package-check.mjs npm --tarball="packed/eskais-app-sdk-$VERSION.tgz"',
    )
  })
})

const tsc = join(repo, "node_modules", "typescript", "bin", "tsc")
let project = ""

const inferred = {
  "app.ts": `import { data, defineAction, defineApp, defineResource, memoryService, numberField } from "@eskais/app-sdk"
import { z } from "zod"

const order = z.object({ id: z.number(), total: z.number() })
export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order),
  title: (row) => String(row.id),
  fields: { id: data(z.number()), total: numberField({ required: true }) },
  actions: () => [markPaid],
})
const Permission = { ordersPay: "orders.pay" } as const
export const markPaid = defineAction(orders, {
  id: "orders.markPaid",
  can: ({ has }) => has(Permission.ordersPay),
  run: () => Promise.resolve({ paidAt: "2026-12-18" }),
})
export const app = defineApp({ resources: [orders], actions: [markPaid], permissions: Permission })
`,
  "screen.ts": `import { useAction, useResourceList } from "@eskais/app-sdk/react"
import { markPaid, orders } from "./app.js"

export function useOrders() {
  return { list: useResourceList(orders), pay: useAction(markPaid), actions: orders.actions() }
}
`,
}

const annotated = {
  "app.ts": `import { data, defineAction, defineResource, memoryService, numberField, type Action, type Resource, type ResourceListed } from "@eskais/app-sdk"
import { z } from "zod"

type Order = { id: number; total: number }
const order: z.ZodType<Order> = z.object({ id: z.number(), total: z.number() })
export const orders: Resource<Order, number> & ResourceListed<() => (typeof markPaid)[]> = defineResource<Order>()("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order),
  title: (row) => String(row.id),
  fields: { id: data(z.number()), total: numberField({ required: true }) },
  actions: () => [markPaid],
})
export const markPaid: Action<Order, void, { paidAt: string }> = defineAction(orders, {
  id: "orders.markPaid",
  run: () => Promise.resolve({ paidAt: "2026-12-18" }),
})
`,
  "screen.ts": `import { markPaid, orders } from "./app.js"

export const listed: (typeof markPaid)[] = orders.actions()
`,
}

const resolutions = [
  { module: "ESNext", resolution: "Bundler" },
  { module: "NodeNext", resolution: "NodeNext" },
] as const

function emit(files: Readonly<Record<string, string>>, resolution: (typeof resolutions)[number], flags: string[] = []) {
  const src = join(project, `src-${resolution.resolution}-${String(flags.length)}`)
  const out = `${src}-out`
  mkdirSync(src, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(src, name), text)
  let errors = ""
  try {
    execFileSync(
      process.execPath,
      [
        tsc,
        "--declaration",
        "--emitDeclarationOnly",
        "--outDir",
        out,
        "--module",
        resolution.module,
        "--moduleResolution",
        resolution.resolution,
        "--target",
        "ES2022",
        "--strict",
        "--skipLibCheck",
        ...flags,
        ...Object.keys(files).map((name) => join(src, name)),
      ],
      { cwd: project, encoding: "utf8", stdio: "pipe" },
    )
  } catch (error) {
    errors = error instanceof Error && "stdout" in error ? String(error.stdout) : String(error)
  }
  const declarations = readdirSync(out).map((name) => readFileSync(join(out, name), "utf8"))
  const imported = [
    ...new Set(declarations.flatMap((text) => [...text.matchAll(/import\("([^"]+)"\)/gu)].map((m) => m[1]))),
  ]
  return { errors, imported }
}

beforeAll(() => {
  project = mkdtempSync(join(tmpdir(), "app-sdk-declarations-"))
  for (const scope of ["@eskais", "@tanstack", "@types"])
    mkdirSync(join(project, "node_modules", scope), { recursive: true })
  symlinkSync(packageDir, join(project, "node_modules", "@eskais", "app-sdk"), "junction")
  for (const name of ["zod", "react", "@tanstack/react-query", "@tanstack/query-core", "@types/react"])
    symlinkSync(join(repo, "node_modules", name), join(project, "node_modules", name), "junction")
}, 180_000)

afterAll(() => {
  if (project !== "") rmSync(project, { recursive: true, force: true })
})

describe("an app's declarations from @eskais/app-sdk's types", () => {
  it.each(resolutions)(
    "name only the package's entries under $resolution resolution, never a file of its dist",
    (resolution) => {
      const { errors, imported } = emit(inferred, resolution)
      expect(errors).toBe("")
      expect(imported.filter((specifier) => !/^@eskais\/app-sdk(?:\/react)?$/u.test(specifier ?? ""))).toEqual([])
    },
    60_000,
  )

  it.each(resolutions)(
    "build under isolatedDeclarations with Resource, ResourceListed and Action as annotations ($resolution)",
    (resolution) => {
      expect(emit(annotated, resolution, ["--isolatedDeclarations"]).errors).toBe("")
    },
    60_000,
  )
})
