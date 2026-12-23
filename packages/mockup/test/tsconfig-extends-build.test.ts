import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

const home = resolve(import.meta.dirname, "..")
const repo = resolve(home, "../..")
const root = mkdtempSync(join(repo, "apps", "showcase", ".mockup-extends-"))

function write(path: string, content: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), content)
}

function json(path: string, value: unknown) {
  write(path, `${JSON.stringify(value, null, 2)}\n`)
}

const engines = {
  bun: () => [process.execPath.includes("bun") ? process.execPath : "bun", join(home, "src", "cli.ts")],
  node: () => ["node", join(home, "dist", "cli.js")],
}

function run(engine: keyof typeof engines, args: string[]) {
  const [command = "", ...rest] = engines[engine]()
  const result = spawnSync(command, [...rest, ...args], { cwd: root, encoding: "utf8" })
  return { code: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

beforeAll(() => {
  const built = spawnSync("node", [join(home, "build.mjs")], { encoding: "utf8" })
  if (built.status !== 0) throw new Error(built.stderr)
  json("node_modules/@acme/tsconfig/package.json", {
    name: "@acme/tsconfig",
    exports: { "./react.json": "./react.json" },
  })
  json("node_modules/@acme/tsconfig/react.json", {
    compilerOptions: {
      jsx: "react-jsx",
      strict: true,
      paths: { "@/*": ["${configDir}/generated/*", "${configDir}/src/*"] },
    },
  })
  json("tsconfig.json", { extends: ["./tsconfig.strict.json", "@acme/tsconfig/react.json"] })
  json("tsconfig.strict.json", { compilerOptions: { noUncheckedIndexedAccess: true } })
  json("components.json", {
    tailwind: { css: "src/index.css" },
    aliases: { components: "@/components", ui: "@/components/ui" },
  })
  write("src/index.css", '@import "tailwindcss";\n')
  write(
    "src/components/ui/greeting.tsx",
    'export function Greeting({ name }: { name: string }) {\n  return <p className="text-sm">Hello {name}</p>\n}\n',
  )
  write(
    ".mockups/hello/screen.tsx",
    'import { Greeting } from "@/components/ui/greeting"\n\nexport default function Hello() {\n  return <Greeting name="Ada" />\n}\n',
  )
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("a tsconfig that takes its paths from a package", () => {
  for (const engine of ["bun", "node"] as const) {
    test(`builds with the ${engine} engine through the package's \${configDir} paths`, { timeout: 120_000 }, () => {
      const result = run(engine, ["build", "hello", "--out", `.mockups/hello/out-${engine}.html`])
      expect(result.stderr).toBe("")
      expect(result.code).toBe(0)
      expect(readFileSync(join(root, ".mockups", "hello", `out-${engine}.html`), "utf8")).toContain("Hello")
    })
  }

  test("inspect lists the components behind the aliases", () => {
    const result = run("bun", ["inspect"])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain("ui (src/components/ui)\n  greeting Greeting")
  })
})
