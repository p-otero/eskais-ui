import { expect, test } from "vitest"

import { blocksShipped as written } from "../../src/cli/blocks-shipped.ts"
import { blocksShipped } from "../blocks-012.ts"

test("migrate knows the lines of each block file 0.13 changed as public/r ships it; `node test/blocks-012.ts --write` updates them", () => {
  const joined = Object.fromEntries(Object.entries(written).map(([name, chunks]) => [name, chunks.join("")]))
  expect(joined).toEqual(Object.fromEntries(blocksShipped()))
})
