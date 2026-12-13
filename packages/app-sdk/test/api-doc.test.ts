import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { apiPath, compareReference, proseProblems, referenceBlocks, registryNames } from "./api-doc.ts"

const blocks = await referenceBlocks()
const markdown = readFileSync(apiPath, "utf8")

test("docs/api.md's reference blocks match the declarations of every entry; `node test/api-doc.ts --write` updates them", () => {
  expect(compareReference(markdown, blocks)).toEqual({ missing: [], unknown: [], stale: [] })
})

test("docs/api.md's prose and samples name only what the entries and the registry export", () => {
  expect(proseProblems(markdown, blocks, registryNames())).toEqual([])
})

test("the reference covers every exported name once", () => {
  const names = blocks.flatMap((block) => block.names.map((name) => `${block.key.split(" ")[0]!} ${name}`))
  expect(new Set(names).size).toBe(names.length)
  expect(names).toContain(". defineResource")
  expect(names).toContain("/react useResourceList")
  expect(names).toContain("/next/server resourcePage")
})
