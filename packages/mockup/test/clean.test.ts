import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { afterAll, beforeEach, describe, expect, test } from "vitest"

import { EnvironmentError, findProject, mockupDirectory } from "../src/project"

const repo = resolve(import.meta.dirname, "../../..")
const cli = join(repo, "packages", "mockup", "src", "cli.ts")
const root = mkdtempSync(join(repo, "apps", "showcase", ".mockup-clean-"))
const mockups = join(root, ".mockups")
const source = join(root, "src")

function clean(...names: string[]) {
  return spawnSync("bun", [cli, "clean", ...names], { cwd: root, encoding: "utf8" })
}

beforeEach(() => {
  mkdirSync(join(source, "ui"), { recursive: true })
  writeFileSync(join(source, "index.css"), '@import "tailwindcss";\n')
  writeFileSync(join(source, "main.tsx"), "export default function App() {\n  return null\n}\n")
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }, null, 2),
  )
  writeFileSync(
    join(root, "components.json"),
    JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { components: "@/components", ui: "@/ui" } }),
  )
  mkdirSync(join(mockups, "account"), { recursive: true })
  writeFileSync(join(mockups, "account", "screen.tsx"), "export default function Account() {\n  return null\n}\n")
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

// Perf: each test starts the CLI in Bun, a process of its own, which takes seconds on a loaded machine.
describe("clean", { timeout: 60_000 }, () => {
  test.each(["..", ".", "../src", "account/..", "a/b"])("refuses %s and deletes nothing", (name) => {
    const result = clean(name)
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("is not a mockup name")
    expect(existsSync(join(source, "main.tsx"))).toBe(true)
    expect(existsSync(join(mockups, "account", "screen.tsx"))).toBe(true)
  })

  test("removes the named mockup and nothing else", () => {
    const result = clean("account")
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("removed")
    expect(existsSync(join(mockups, "account"))).toBe(false)
    expect(existsSync(mockups)).toBe(true)
    expect(existsSync(join(source, "main.tsx"))).toBe(true)
  })

  test("takes one name", () => {
    expect(clean("account", "other").status).toBe(2)
    expect(existsSync(join(mockups, "account"))).toBe(true)
  })
})

describe("mockupDirectory", () => {
  test("keeps every name inside .mockups", () => {
    const project = findProject({ cwd: root })
    expect(mockupDirectory(project, "account.v2")).toBe(join(mockups, "account.v2"))
    for (const name of ["..", ".", "...", "../src", "../..", "..\\src", "", "/etc", "C:\\"]) {
      expect(() => mockupDirectory(project, name)).toThrow(EnvironmentError)
    }
  })
})
