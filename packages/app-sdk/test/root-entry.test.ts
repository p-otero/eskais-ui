import { describe, expect, test } from "vitest"
import * as root from "../src/index.ts"
import * as react from "../src/react/index.ts"
import * as auth from "../src/entry/auth.ts"
import * as blocks from "../src/entry/blocks.ts"
import * as i18n from "../src/entry/i18n.ts"
import * as spring from "../src/entry/spring.ts"

describe("the root entry keeps what an app imports", () => {
  test("internals and integrations leave it for their own entries", () => {
    const moved: [Record<string, unknown>, string[]][] = [
      [auth, ["firebaseErrors"]],
      [blocks, ["showsTo"]],
      [i18n, ["fromI18next", "fromIntl", "fromNextIntl"]],
      [spring, ["springErrors", "springFilter", "springParams", "springService"]],
    ]
    for (const [entry, names] of moved)
      for (const name of names) {
        expect(Object.keys(root)).not.toContain(name)
        expect(Object.keys(entry)).toContain(name)
      }
    for (const name of ["applyQuery", "matchesFilter", "matchesSearch", "fieldPathOf"])
      expect(Object.keys(root)).not.toContain(name)
  })

  test("a dialog host of an app's own comes from the public entries", () => {
    expect(Object.keys(react)).toContain("useDialogHost")
    expect(Object.keys(root)).toContain("DialogKind")
  })
})
