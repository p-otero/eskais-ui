import { execFileSync, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { beforeAll, describe, expect, it } from "vitest"

import { mockupNamePackage } from "../tooling/mockup-name-release.mjs"

const repo = join(import.meta.dirname, "..")
const packageDir = join(repo, "packages", "mockup-name")
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as Record<string, unknown>
const rootManifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { repository: { url: string } }
const mockupManifest = JSON.parse(readFileSync(join(repo, "packages", "mockup", "package.json"), "utf8")) as {
  engines: Record<string, string>
}
const workflow = readFileSync(join(repo, ".github", "workflows", "npm.yml"), "utf8")

type Packed = { files: { path: string }[] }
let packed: string[] = []

beforeAll(() => {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: packageDir,
    encoding: "utf8",
    shell: process.platform === "win32",
  })
  const [result] = JSON.parse(output) as Packed[]
  packed = (result?.files ?? []).map((file) => file.path.replaceAll("\\", "/"))
}, 60_000)

describe("the unscoped eskais-mockup placeholder", () => {
  it("packs its bin, README, licence and manifest only", () => {
    expect(packed.toSorted()).toEqual(["LICENSE", "README.md", "cli.js", "package.json"])
  })

  it("keeps the name with its own version, no dependencies and no install scripts", () => {
    expect(manifest.name).toBe("eskais-mockup")
    expect(mockupNamePackage.version).toBe(manifest.version)
    expect(manifest.bin).toEqual({ "eskais-mockup": "cli.js" })
    expect(manifest).not.toHaveProperty("private")
    expect(manifest).not.toHaveProperty("dependencies")
    expect(manifest).not.toHaveProperty("scripts")
    expect(manifest.engines).toEqual(mockupManifest.engines)
    expect(manifest.repository).toEqual({
      type: "git",
      url: rootManifest.repository.url,
      directory: "packages/mockup-name",
    })
    expect(manifest.publishConfig).toEqual({ access: "public", provenance: true })
  })

  it("ships the repository's licence", () => {
    expect(readFileSync(join(packageDir, "LICENSE"), "utf8")).toBe(readFileSync(join(repo, "LICENSE"), "utf8"))
  })

  it("prints how to install @eskais/mockup and exits with 1, running nothing else", () => {
    const source = readFileSync(join(packageDir, "cli.js"), "utf8")
    expect(source).not.toMatch(/\bimport\b|\brequire\(|child_process|fetch\(/u)
    const result = spawnSync(process.execPath, [join(packageDir, "cli.js")], { encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stdout).toBe("")
    expect(result.stderr).toContain("npm install -D -E @eskais/mockup@<version>")
    expect(result.stderr).toContain("npx eskais-mockup")
  }, 30_000)

  it("is packed and published by the release workflow when npm lacks its version", () => {
    expect(workflow).toContain("node tooling/mockup-name-release.mjs")
    expect(workflow).toMatch(
      /cd packages\/mockup-name\n {10}npm pack --ignore-scripts --pack-destination \.\.\/\.\.\/packed/u,
    )
    expect(workflow).toContain("steps.name.outputs.published == 'false' }}")
  })
})
