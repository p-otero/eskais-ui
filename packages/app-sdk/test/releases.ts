import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const root = resolve(import.meta.dirname, "..", "..", "..")

/** Spec: the first release with App SDK 0.13. */
const first013 = "0.5.1"
const unreleased = "Unreleased"

const parts = (version: string) => version.split(".").map(Number)
function isBefore(a: string, b: string): boolean {
  const other = parts(b)
  const at = parts(a).findIndex((part, index) => part !== other[index])
  return at !== -1 && parts(a)[at]! < other[at]!
}

/**
 * Every release with App SDK 0.13 that is out, oldest first, as the changelog lists them: with nothing under
 * Unreleased, the first version is the one being released, which has no tag yet.
 */
export function releasesIn(changelog: string): string[] {
  const headings = [...changelog.matchAll(/^## (Unreleased|\d+\.\d+\.\d+)\b/gmu)].map(([, name = ""]) => name)
  return headings
    .slice(1)
    .filter((name) => name !== unreleased && !isBefore(name, first013))
    .toReversed()
    .map((version) => `v${version}`)
}

export const releases013 = () => releasesIn(readFileSync(resolve(root, "CHANGELOG.md"), "utf8"))
