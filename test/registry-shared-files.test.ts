import { basename } from "node:path"

import { expect, test } from "vitest"

import registry from "../registry.json"
import { matchesByFile } from "./git-grep.ts"

type Item = { name: string; registryDependencies?: string[]; files?: { path: string; target?: string }[] }

const items: Item[] = registry.items
const byName = new Map(items.map((item) => [item.name, item]))

function destination(file: { path: string; target?: string }) {
  return file.target ?? file.path
}

test("every file is shipped by one item", () => {
  const owners = new Map<string, string[]>()
  for (const item of items) {
    for (const file of item.files ?? [])
      owners.set(destination(file), [...(owners.get(destination(file)) ?? []), item.name])
  }
  const shared = [...owners]
    .filter(([, names]) => names.length > 1)
    .map(([file, names]) => `${file}: ${names.join(", ")}`)
  expect(shared).toEqual([])
})

function installs(name: string, seen = new Set<string>()): Set<string> {
  if (seen.has(name)) return seen
  seen.add(name)
  for (const dependency of byName.get(name)?.registryDependencies ?? []) {
    if (dependency.startsWith("@eskais/")) installs(dependency.slice("@eskais/".length), seen)
  }
  return seen
}

const shippedBy = new Map<string, string>()
for (const item of items) {
  for (const file of item.files ?? []) {
    const match = /^registry\/(ui|lib)\/(.+)\.tsx?$/.exec(file.path)
    if (match) shippedBy.set(`${match[1] === "ui" ? "@/components/ui" : "@/lib"}/${match[2] ?? ""}`, item.name)
  }
}

// Perf: read before a test's clock starts.
const imports = matchesByFile(["--extended-regexp"], 'from +"@/(components/ui|lib)/[^"]+"', [
  "registry",
  "packages/mockup/src",
])

test("an item's registry imports come from the item or its registry dependencies", () => {
  expect(imports.size).toBeGreaterThan(100)
  const missing: string[] = []
  for (const item of items) {
    const reach = installs(item.name)
    for (const file of item.files ?? []) {
      for (const statement of imports.get(file.path) ?? []) {
        const owner = shippedBy.get(statement.slice(statement.indexOf('"') + 1, -1))
        if (owner !== undefined && !reach.has(owner)) missing.push(`${item.name} (${basename(file.path)}) → ${owner}`)
      }
    }
  }
  expect(missing).toEqual([])
})
