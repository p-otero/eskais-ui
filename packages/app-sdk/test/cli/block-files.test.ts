import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { blockFiles, blockFilesPath, blockFilesSource } from "../block-files.ts"

test("migrate knows every file an App SDK block installs; `node test/block-files.ts --write` updates the list", () => {
  expect(readFileSync(blockFilesPath, "utf8")).toBe(blockFilesSource(blockFiles()))
})
