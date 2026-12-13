import { rmSync } from "node:fs"
import { join, resolve } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { allowedForbiddenFailures, allowedViolations, misuseThrows } from "./api-conventions.allow.ts"
import { readDeclarations, thrownClasses, violations } from "./api-conventions.ts"
import { buildDeclarations } from "./api-doc.ts"

const packageRoot = resolve(import.meta.dirname, "..")
const dist = buildDeclarations()
const declarations = readDeclarations(dist)
afterAll(() => rmSync(dist, { recursive: true, force: true }))

describe("the public API keeps one way per convention (docs/api.md, API conventions)", () => {
  test("the guard reads the results' members", () => {
    const { types } = declarations
    const members = (name: string) => types.get(name)?.members.map((member) => member.name) ?? []
    expect(members("Resource")).toContain("check")
    expect(members("Workflow")).toContain("checkMove")
    expect(
      types
        .get("View")
        ?.nested.get("views")
        ?.members.map((member) => member.name),
    ).toContain("save")
  })

  test("checks and runs take their context as a trailing bag, checks answer Allowed; only allowlisted members don't", () => {
    const found = violations(declarations)
    expect(found.filter((entry) => !(entry in allowedViolations))).toEqual([])
    expect(Object.keys(allowedViolations).filter((entry) => !found.includes(entry))).toEqual([])
  })

  test("a refusal rejects with the tagged AppActionRefusedError, never a forbidden ServiceFailure", () => {
    const { forbidden } = thrownClasses(join(packageRoot, "src"))
    expect(forbidden.filter((file) => !(file in allowedForbiddenFailures))).toEqual([])
    expect(Object.keys(allowedForbiddenFailures).filter((file) => !forbidden.includes(file))).toEqual([])
  })

  test("Error and TypeError are for misuse only: a new throw is reviewed here", () => {
    expect(thrownClasses(join(packageRoot, "src")).misuse).toEqual(misuseThrows)
  })
})
