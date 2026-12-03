import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { isPublished, releaseVersion } from "../tooling/mockup-release.mjs"

const repo = join(import.meta.dirname, "..")
const workflow = readFileSync(join(repo, ".github", "workflows", "npm.yml"), "utf8")

describe("the npm release", () => {
  it("publishes the tag's own version", () => {
    expect(releaseVersion("refs/tags/v1.2.3", { root: "1.2.3", mockup: "1.2.3" })).toBe("1.2.3")
    expect(() => releaseVersion("refs/tags/v1.2.4", { root: "1.2.3", mockup: "1.2.3" })).toThrow(/v1\.2\.3/)
    expect(() => releaseVersion("refs/heads/v1.2.3", { root: "1.2.3", mockup: "1.2.3" })).toThrow(/refs\/heads/)
    expect(() => releaseVersion("refs/tags/v1.2.3", { root: "1.2.3", mockup: "1.2.2" })).toThrow(/1\.2\.2/)
  })

  it("skips a version npm has, and stops on anything but a clear answer", () => {
    expect(isPublished(200)).toBe(true)
    expect(isPublished(404)).toBe(false)
    expect(() => isPublished(503)).toThrow(/503/)
  })

  it("gives the token to the publishing step alone", () => {
    expect(workflow.match(/secrets\./g)).toHaveLength(1)
    expect(workflow).toMatch(
      /npm publish .* --provenance --access public --ignore-scripts; done\n {8}env:\n {10}NODE_AUTH_TOKEN/,
    )
  })
})
