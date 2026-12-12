import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

import rootPackage from "../../../package.json"
import packageJson from "../package.json"
import { findBrowser } from "../src/agent-check"
import { pageProblems } from "../src/checks"
import { version } from "../src/version"

const home = resolve(import.meta.dirname, "..")
const repo = resolve(home, "../..")
const cli = join(home, "dist", "cli.js")
const mockup = join(repo, ".mockups", "zz-test-node")
const broken = join(repo, ".mockups", "zz-test-node-broken")

function run(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync("node", [cli, ...args], { cwd: repo, encoding: "utf8", env: { ...process.env, ...env } })
  return { code: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

describe("the package", () => {
  test("has the release's version everywhere", () => {
    expect(packageJson.version).toBe(rootPackage.version)
    expect(version).toBe(rootPackage.version)
  })

  test("ships the repository's licence and pins its one dependency", () => {
    expect(readFileSync(join(home, "LICENSE"), "utf8")).toBe(readFileSync(join(repo, "LICENSE"), "utf8"))
    expect(packageJson.license).toBe("MIT")
    expect(Object.entries(packageJson.dependencies)).toEqual([["rolldown", expect.stringMatching(/^\d+\.\d+\.\d+$/)]])
    expect(packageJson).not.toHaveProperty("private")
  })

  test("names the repository npm's provenance checks", () => {
    expect(packageJson.repository).toEqual({
      type: "git",
      url: rootPackage.repository.url,
      directory: "packages/mockup",
    })
  })
})

describe("the CLI on Node", () => {
  beforeAll(() => {
    const built = spawnSync("node", [join(home, "build.mjs")], { encoding: "utf8" })
    if (built.status !== 0) throw new Error(built.stderr)
    mkdirSync(mockup, { recursive: true })
    mkdirSync(broken, { recursive: true })
    writeFileSync(
      join(mockup, "screen.tsx"),
      'import { Badge } from "@/components/ui/badge"\nimport { Button } from "@/components/ui/button"\n\nimport type { ScreenProps } from "./fixtures"\n\nexport default function Screen({ plan = "Team" }: ScreenProps) {\n  return (\n    <main className="p-4">\n      <Badge tone="success">{plan}</Badge>\n      <Button>Open</Button>\n    </main>\n  )\n}\n',
    )
    writeFileSync(
      join(mockup, "fixtures.ts"),
      'export type ScreenProps = { plan?: string }\n\nexport const states = { starter: { plan: "Starter" } } satisfies Record<string, ScreenProps>\n',
    )
    writeFileSync(
      join(mockup, "gaps.ts"),
      'import { states } from "./fixtures"\n\nexport const gaps = [{ component: "Badge", missing: states.starter.plan, reason: "none" }]\n',
    )
    writeFileSync(
      join(broken, "screen.tsx"),
      'import { Button } from "@/components/ui/button"\n\nexport default function Broken() {\n  return (\n    <div>\n      <input />\n      <Button tone="loud">Save</Button>\n    </div>\n  )\n}\n',
    )
  })

  afterAll(() => {
    for (const path of [mockup, broken]) rmSync(path, { recursive: true, force: true })
  })

  test("prints the release and how npm users run it", () => {
    expect(run(["--version"]).stdout.trim()).toBe(`eskais-mockup ${version}`)
    expect(run(["--help"]).stdout).toContain("  npx eskais-mockup build <name>")
  })

  test("builds one self-contained page with the gaps and the bundled components", { timeout: 120_000 }, () => {
    const result = run(["build", "zz-test-node"])
    expect(result.stderr).toBe("")
    expect(result.stdout).toMatch(/^\.mockups\/zz-test-node\/out\.html /)
    expect(result.code).toBe(0)
    const page = readFileSync(join(mockup, "out.html"), "utf8")
    expect(pageProblems(page)).toEqual([])
    expect(page).toContain("data:font/woff2")
    const manifest = JSON.parse(readFileSync(join(mockup, "manifest.json"), "utf8")) as {
      components: string[]
      gaps: { missing: string }[]
    }
    expect(manifest.components).toContain("@/components/ui/badge")
    expect(manifest.components).toContain("@/components/ui/button")
    expect(manifest.gaps.map(({ missing }) => missing)).toEqual(["Starter"])
  })

  test("validates every state with the project's TypeScript and a server render", { timeout: 120_000 }, () => {
    const result = run(["validate", "zz-test-node", "--state", "all"])
    expect(result.stdout).toMatch(/^ok \.mockups\/zz-test-node\/out-starter-system\.html/)
    expect(result.stdout).toContain("states 1: starter")
    expect(result.code).toBe(0)
  })

  test.skipIf(findBrowser() === null)("runs the agent check in a headless browser", { timeout: 120_000 }, () => {
    const result = run(["validate", "zz-test-node-broken"])
    expect(result.stdout, result.stderr).toContain(
      ".mockups/zz-test-node-broken/screen.tsx:1:1 agent <input> isn't in the agent tree: agents can't see or operate it.",
    )
    expect(result.stdout).toMatch(/^agent \d+ components?, 2 controls \(1 page\)$/m)
  })

  test("reports the source rules and the type checker at their places", { timeout: 120_000 }, () => {
    const result = run(["validate", "zz-test-node-broken"])
    expect(result.code).toBe(1)
    expect(result.stdout).toContain(".mockups/zz-test-node-broken/screen.tsx:6:7 bare-control ")
    expect(result.stdout).toMatch(/\.mockups\/zz-test-node-broken\/screen\.tsx:7:\d+ type TS2322/)
  })

  test("a bundle that fails is exit code 2, naming what didn't resolve", { timeout: 120_000 }, () => {
    writeFileSync(
      join(broken, "screen.tsx"),
      'import "./nothing"\n\nexport default function Broken() {\n  return <p />\n}\n',
    )
    const result = run(["build", "zz-test-node-broken"])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("Could not resolve './nothing' in .mockups/zz-test-node-broken/screen.tsx")
    writeFileSync(
      join(broken, "screen.tsx"),
      'import "https://example.com/a.js"\n\nexport default function Broken() {\n  return <p />\n}\n',
    )
    expect(run(["build", "zz-test-node-broken"]).stderr).toContain("the page loads nothing from the network")
  })

  test("ignores the store that pnpm's shim puts on NODE_PATH", { timeout: 60_000 }, () => {
    expect(run(["inspect", "Button"], { NODE_PATH: join(repo, "nowhere") }).code).toBe(0)
  })
})
