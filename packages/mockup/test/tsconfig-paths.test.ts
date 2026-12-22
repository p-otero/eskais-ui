import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"

import { componentDetail } from "../src/inspect"
import { baseUrlSource, bundleFailure, findProject, matchPaths, readTsconfigPaths } from "../src/project"

const consumer = join(process.cwd(), "apps", "showcase")
const made: string[] = []

function folder(base = tmpdir()) {
  const root = mkdtempSync(join(base, ".mockup-tsconfig-"))
  made.push(root)
  return root
}

function json(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

function project(root: string, aliases: Record<string, string>) {
  mkdirSync(join(root, "src"), { recursive: true })
  writeFileSync(join(root, "src", "index.css"), '@import "tailwindcss";\n')
  json(join(root, "components.json"), { tailwind: { css: "src/index.css" }, aliases })
}

afterAll(() => {
  for (const root of made) rmSync(root, { recursive: true, force: true })
})

describe("tsconfig paths through extends", () => {
  test("follows an extends that names a package file, through its exports", () => {
    const root = folder()
    const shared = join(root, "node_modules", "@acme", "tsconfig")
    json(join(shared, "package.json"), { name: "@acme/tsconfig", exports: { "./base.json": "./base.json" } })
    json(join(shared, "base.json"), { compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    json(join(root, "tsconfig.json"), { extends: "@acme/tsconfig/base.json" })
    const paths = readTsconfigPaths(join(root, "tsconfig.json"))
    expect(paths.entries).toEqual([
      { pattern: "@/*", target: "./src/*", base: shared, source: join(shared, "base.json") },
    ])
    expect(matchPaths(paths, "@/lib/utils")).toEqual([join(shared, "src", "lib", "utils")])
  })

  test("follows an extends that names a package, through its tsconfig field or tsconfig.json", () => {
    const root = folder()
    const named = join(root, "node_modules", "@acme", "named")
    json(join(named, "package.json"), { name: "@acme/named", tsconfig: "./configs/react.json" })
    json(join(named, "configs", "react.json"), { compilerOptions: { baseUrl: "." } })
    const plain = join(root, "node_modules", "plain-config")
    json(join(plain, "package.json"), { name: "plain-config" })
    json(join(plain, "tsconfig.json"), { compilerOptions: { paths: { "~/*": ["./app/*"] } } })
    json(join(root, "tsconfig.json"), { extends: "@acme/named" })
    json(join(root, "tsconfig.plain.json"), { extends: "plain-config" })
    expect(baseUrlSource(join(root, "tsconfig.json"))).toBe(join(named, "configs", "react.json"))
    expect(readTsconfigPaths(join(root, "tsconfig.plain.json")).entries).toEqual([
      { pattern: "~/*", target: "./app/*", base: plain, source: join(plain, "tsconfig.json") },
    ])
  })

  test("reads an extends array as TypeScript does: the last config's paths win", () => {
    const root = folder()
    json(join(root, "a.json"), { compilerOptions: { baseUrl: "./web", paths: { "@a/*": ["./a/*"] } } })
    json(join(root, "b.json"), { compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    json(join(root, "tsconfig.json"), { extends: ["./a.json", "./b.json"] })
    const paths = readTsconfigPaths(join(root, "tsconfig.json"))
    expect(paths.entries).toEqual([
      { pattern: "@/*", target: "./src/*", base: join(root, "web"), source: join(root, "b.json") },
    ])
  })

  test("adds the inherited baseUrl to the child's paths after the folder they resolved from before", () => {
    const root = folder()
    json(join(root, "tsconfig.base.json"), { compilerOptions: { baseUrl: "./web" } })
    json(join(root, "app", "tsconfig.json"), {
      extends: "../tsconfig.base.json",
      compilerOptions: { paths: { "@/*": ["./src/*"] } },
    })
    const paths = readTsconfigPaths(join(root, "app", "tsconfig.json"))
    expect(paths.base).toBe(join(root, "app"))
    expect(matchPaths(paths, "@/x")).toEqual([join(root, "app", "src", "x"), join(root, "web", "src", "x")])
  })

  test("adds the child's baseUrl to the parent's paths after the folder they resolved from before", () => {
    const root = folder()
    json(join(root, "tsconfig.base.json"), { compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    json(join(root, "app", "tsconfig.json"), { extends: "../tsconfig.base.json", compilerOptions: { baseUrl: "." } })
    const paths = readTsconfigPaths(join(root, "app", "tsconfig.json"))
    expect(paths.base).toBe(root)
    expect(matchPaths(paths, "@/x")).toEqual([join(root, "src", "x"), join(root, "app", "src", "x")])
  })

  test("reads the same paths as before for a chain of relative extends", () => {
    const root = folder()
    json(join(root, "tsconfig.base.json"), { compilerOptions: { baseUrl: ".", paths: { "@/*": ["./src/*"] } } })
    json(join(root, "tsconfig.json"), { extends: "./tsconfig.base.json", compilerOptions: { strict: true } })
    const paths = readTsconfigPaths(join(root, "tsconfig.json"))
    expect(paths.base).toBe(root)
    expect(paths.entries).toEqual([
      { pattern: "@/*", target: "./src/*", base: root, source: join(root, "tsconfig.base.json") },
    ])
  })

  test("survives an extends cycle", () => {
    const root = folder()
    json(join(root, "a.json"), { extends: "./b.json" })
    json(join(root, "b.json"), { extends: ["./a.json"], compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    expect(readTsconfigPaths(join(root, "a.json")).entries.map((entry) => entry.pattern)).toEqual(["@/*"])
  })
})

describe("aliases through paths", () => {
  test("tries every target of a pattern for a components.json alias", () => {
    const root = folder(consumer)
    project(root, { components: "@/components", ui: "@/components/ui" })
    mkdirSync(join(root, "src", "components", "ui"), { recursive: true })
    json(join(root, "tsconfig.json"), { compilerOptions: { paths: { "@/*": ["./generated/*", "./src/*"] } } })
    expect(findProject({ cwd: root }).aliases).toEqual([
      { name: "components", specifier: "@/components", dir: join(root, "src", "components") },
      { name: "ui", specifier: "@/components/ui", dir: join(root, "src", "components", "ui") },
    ])
  })

  test("names the alias and the tsconfig when a component can't be found through it", () => {
    const root = folder(consumer)
    project(root, { components: "@/components", ui: "@ui/components" })
    mkdirSync(join(root, "src", "components"), { recursive: true })
    json(join(root, "tsconfig.json"), { compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    const found = findProject({ cwd: root })
    expect(() => componentDetail(found, "Button")).toThrow(
      `components.json's "ui" alias, "@ui/components", matches no entry of compilerOptions.paths in tsconfig.json or its extends chain`,
    )
  })

  test("names the pattern, its tsconfig and the targets it tried when an aliased import doesn't resolve", () => {
    const root = folder(consumer)
    project(root, { components: "@/components", ui: "@/components/ui" })
    mkdirSync(join(root, "src", "components", "ui"), { recursive: true })
    json(join(root, "tsconfig.base.json"), { compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    json(join(root, "tsconfig.json"), { extends: "./tsconfig.base.json" })
    const failure = bundleFailure(findProject({ cwd: root }), 'error: Could not resolve: "@/components/ui/card"')
    expect(failure.message).toBe(
      [
        "the mockup bundle failed:",
        'error: Could not resolve: "@/components/ui/card"',
        'hint: "@/components/ui/card" matches "@/*" in the paths of tsconfig.base.json, which send it to src/components/ui/card, and no source file is there',
      ].join("\n"),
    )
    expect(bundleFailure(findProject({ cwd: root }), "Could not resolve 'left-pad'").message).not.toContain("hint")
  })
})
