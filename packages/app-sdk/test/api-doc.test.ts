import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { apiPath, compareReference, proseProblems, referenceBlocks, registryLookup, writeReference } from "./api-doc.ts"

const blocks = await referenceBlocks()
const markdown = readFileSync(apiPath, "utf8")

test("docs/api.md's reference blocks match the declarations of every entry; `node test/api-doc.ts --write` updates them", () => {
  expect(compareReference(markdown, blocks)).toEqual({
    missing: [],
    unknown: [],
    stale: [],
    duplicated: [],
    unplaced: false,
  })
})

test("docs/api.md's prose and samples name only what the entries and the registry export", () => {
  expect(proseProblems(markdown, blocks, registryLookup())).toEqual([])
  expect(proseProblems("Call `useNothing`.", blocks, () => false)).toEqual(["nothing exports useNothing"])
})

test("the reference covers every exported name once", () => {
  const names = blocks.flatMap((block) => block.names.map((name) => `${block.key.split(" ")[0]!} ${name}`))
  expect(new Set(names).size).toBe(names.length)
  expect(names).toContain(". defineResource")
  expect(names).toContain("/react useResourceList")
  expect(names).toContain("/next/server resourcePage")
})

test("a block written twice fails the check, and --write keeps the first and names the unplaced ones", () => {
  const fence = "```"
  const block = (code: string) => `<!-- reference . demo -->\n\n${fence}ts\n${code}\n${fence}\n\n<!-- /reference -->`
  const twice = `## 1. Demo\n\n${block("old")}\n\n## 2. Again\n\n${block("old")}\n`
  const demo = { key: ". demo", code: "new", names: ["demo"] }
  const other = { key: ". other", code: "other", names: ["other"] }
  expect(compareReference(twice, [demo])).toMatchObject({ duplicated: [". demo"], unplaced: false })
  const written = writeReference(twice, [demo, other])
  expect(written.match(/reference \. demo/gu)).toHaveLength(1)
  expect(compareReference(written, [demo, other])).toMatchObject({ duplicated: [], stale: [], unplaced: true })
  expect(writeReference(written, [demo, other]).match(/Unplaced reference/gu)).toHaveLength(1)
})
