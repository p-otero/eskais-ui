import { expect, test } from "vitest"

import { blocks012 as writtenTexts, versions012 as writtenVersions } from "../../src/cli/blocks-012.ts"
import { blocks012 } from "../blocks-012.ts"

test("migrate knows every 0.12 block file 0.13 changed, and each of its 0.12 versions; `node test/blocks-012.ts --write` updates them", () => {
  const { texts, versions } = blocks012()
  expect(writtenTexts).toEqual(Object.fromEntries(texts))
  const joined = Object.fromEntries(
    Object.entries(writtenVersions).map(([name, found]) => [name, found.map((chunks) => chunks.join(""))]),
  )
  expect(joined).toEqual(Object.fromEntries(versions))
}, 120_000)
