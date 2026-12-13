import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

const root = join(import.meta.dirname, "..")
const sourceFile = /\.(?:tsx?|jsx?|mjs|css)$/

test.each(["registry", "packages/app-sdk/src"])(
  "nothing in %s is deprecated: a rename replaces the old name",
  (dir) => {
    const files = readdirSync(join(root, dir), { recursive: true, encoding: "utf8" }).filter((file) =>
      sourceFile.test(file),
    )
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter((file) => /@deprecated/i.test(readFileSync(join(root, dir, file), "utf8")))).toEqual([])
  },
)
