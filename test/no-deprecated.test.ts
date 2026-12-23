import { expect, test } from "vitest"

import { matchesByFile } from "./git-grep.ts"

const folders = ["registry", "packages/app-sdk/src"]
const sourceFile = /\.(?:tsx?|jsx?|mjs|css)$/
// Perf: one search, before a test's clock starts.
const found = matchesByFile(["--ignore-case", "--extended-regexp"], "@deprecated|import", folders)

test.each(folders)("nothing in %s is deprecated: a rename replaces the old name", (folder) => {
  const sources = [...found].filter(([file]) => file.startsWith(`${folder}/`) && sourceFile.test(file))
  expect(sources.length).toBeGreaterThan(50)
  const deprecated = sources.filter(([, words]) => words.some((word) => word.toLowerCase() === "@deprecated"))
  expect(deprecated.map(([file]) => file)).toEqual([])
})
