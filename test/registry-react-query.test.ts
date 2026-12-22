import { readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

import rootPackage from "../package.json"
import registry from "../registry.json"

type Item = {
  name: string
  dependencies?: string[]
  registryDependencies?: string[]
  files?: { path: string }[]
}

const items: Item[] = registry.items
const byName = new Map(items.map((item) => [item.name, item]))
const root = join(import.meta.dirname, "..")
const pin = `@tanstack/react-query@${rootPackage.dependencies["@tanstack/react-query"]}`
const needsQuery = /from "(?:@eskais\/app-sdk\/react|@tanstack\/react-query)"/

const nameOf = (dependency: string) => dependency.replace(/^@eskais\//, "")

function closure(name: string, seen = new Set<string>()) {
  if (seen.has(name)) return seen
  seen.add(name)
  for (const dependency of byName.get(name)?.registryDependencies ?? []) closure(nameOf(dependency), seen)
  return seen
}

const importsQuery = (item: Item | undefined) =>
  (item?.files ?? [])
    .map((file) => file.path)
    .filter((path) => /\.(?:tsx?|jsx?)$/.test(path))
    .some((path) => needsQuery.test(readFileSync(join(root, path), "utf8")))

const listsQuery = (item: Item | undefined) =>
  (item?.dependencies ?? []).filter((dependency) => dependency.startsWith("@tanstack/react-query"))

test("an item whose files import DataLayer or React Query lists React Query at the repository's pin", () => {
  const missing = items.filter((item) => importsQuery(item)).filter((item) => !listsQuery(item).includes(pin))
  expect(missing.map((item) => item.name)).toEqual([])
})

test("an item that reaches DataLayer through its registry dependencies installs React Query", () => {
  const missing = items.filter((item) => {
    const reached = [...closure(item.name)].map((name) => byName.get(name))
    return reached.some(importsQuery) && !reached.some((dependency) => listsQuery(dependency).includes(pin))
  })
  expect(missing.map((item) => item.name)).toEqual([])
})

test("every React Query pin is the repository's", () => {
  const pins = new Set(items.flatMap(listsQuery))
  expect([...pins]).toEqual([pin])
})

test("an item that installs App SDK beside React Query installs React Query's core at the same version", () => {
  const core = `@tanstack/query-core@${rootPackage.dependencies["@tanstack/query-core"]}`
  const missing = items.filter(
    (item) =>
      listsQuery(item).length > 0 &&
      (item.dependencies ?? []).some((dependency) => dependency.startsWith("@eskais/app-sdk@")) &&
      !(item.dependencies ?? []).includes(core),
  )
  expect(core).toBe(pin.replace("react-query", "query-core"))
  expect(missing.map((item) => item.name)).toEqual([])
})
