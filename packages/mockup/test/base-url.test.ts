import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { afterAll, describe, expect, test } from "vitest"

import { baseUrlSource, findProject, installedMajor } from "../src/project"

const repo = resolve(import.meta.dirname, "../../..")
const cli = join(repo, "packages", "mockup", "src", "cli.ts")
const root = mkdtempSync(join(repo, "apps", "showcase", ".mockup-base-url-"))

function json(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

mkdirSync(join(root, "src", "components", "ui"), { recursive: true })
writeFileSync(join(root, "src", "index.css"), '@import "tailwindcss";\n')
writeFileSync(join(root, "src", "main.tsx"), "export default function App() {\n  return null\n}\n")
json(join(root, "components.json"), {
  tailwind: { css: "src/index.css" },
  aliases: { components: "@/components", ui: "@/components/ui" },
})
json(join(root, "tsconfig.base.json"), { compilerOptions: { baseUrl: "." } })
json(join(root, "tsconfig.json"), {
  extends: "./tsconfig.base.json",
  compilerOptions: { jsx: "react-jsx", paths: { "@/*": ["./src/*"] } },
})
mkdirSync(join(root, ".mockups", "account"), { recursive: true })
writeFileSync(
  join(root, ".mockups", "account", "screen.tsx"),
  "export default function Account() {\n  return <p>Account</p>\n}\n",
)

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("baseUrl with TypeScript 7", () => {
  test("finds the tsconfig in the extends chain that sets it", () => {
    expect(baseUrlSource(join(root, "tsconfig.json"))).toBe(join(root, "tsconfig.base.json"))
    expect(baseUrlSource(join(repo, "tsconfig.json"))).toBeNull()
  })

  test("reads the installed TypeScript's major version", () => {
    expect(installedMajor(findProject({ cwd: root }), "typescript")).toBeGreaterThanOrEqual(7)
  })

  // Perf: validate runs in Bun, a process of its own, and type-checks the mockup: seconds on a loaded machine.
  test(
    "validate stops with exit 2 and names the file instead of a type error in a generated config",
    { timeout: 120_000 },
    () => {
      const result = spawnSync("bun", [cli, "validate", "account", "--no-agent"], { cwd: root, encoding: "utf8" })
      expect(result.status).toBe(2)
      expect(result.stderr).toContain('tsconfig.base.json sets "baseUrl", which TypeScript 7 removed (TS5102)')
      expect(result.stdout).not.toContain("TS5102")
    },
  )
})
