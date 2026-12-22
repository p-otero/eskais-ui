import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

const registry = join(import.meta.dirname, "..", "registry")

/**
 * The App SDK names the registry's files import, and the files that import any. A copied block calls a hook per part
 * and lays out; each part that moves its decisions into the package lowers these, and none may raise them.
 */
const recorded = { names: 453, files: 174 }

const fromAppSdk = /(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"@eskais\/app-sdk(?:\/[\w-]+)*"/gu

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/u.test(entry.name) ? [path] : []
  })
}

function importedNames(source: string): string[] {
  return [...source.matchAll(fromAppSdk)].flatMap((match) =>
    (match[1] ?? "")
      .split(",")
      .map((part) =>
        part
          .trim()
          .replace(/^type\s+/u, "")
          .split(/\s+as\s+/u)[0]!
          .trim(),
      )
      .filter((name) => name !== ""),
  )
}

test("the registry imports as many App SDK names, from as many files, as recorded", () => {
  const byFile = sources(registry).map((path) => importedNames(readFileSync(path, "utf8")))
  const names = new Set(byFile.flat())
  const files = byFile.filter((found) => found.length > 0).length
  expect({ names: names.size, files }).toEqual(recorded)
})
