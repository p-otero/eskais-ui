import { expect, test } from "vitest"

import registry from "../registry.json"
import {
  findYoungDependencies,
  ownPackages,
  parseDependency,
  registryDependencies,
  youngDependencyExceptions,
} from "../tooling/check-dependency-age.mjs"

const now = Date.parse("2026-11-17T12:00:00Z")
const published = new Map([
  ["lucide-react@1.68.0", "2026-11-04T06:10:53.831Z"],
  ["lucide-react@1.73.0", "2026-11-14T06:15:14.805Z"],
  ["@ui-sdk/react@0.1.0-beta.5", "2026-11-15T09:55:59.850Z"],
])

test("reads scoped and unscoped pins", () => {
  expect(parseDependency("lucide-react@1.68.0")).toEqual({ name: "lucide-react", version: "1.68.0" })
  expect(parseDependency("@ui-sdk/react@0.1.0-beta.5")).toEqual({ name: "@ui-sdk/react", version: "0.1.0-beta.5" })
  expect(parseDependency("@scope/name")).toEqual({ name: "@scope/name", version: undefined })
})

test("a release younger than 7 days fails, an older one passes", () => {
  const { problems } = findYoungDependencies(["lucide-react@1.68.0", "lucide-react@1.73.0"], published, now, {
    exceptions: {},
  })
  expect(problems.map((problem) => problem.spec)).toEqual(["lucide-react@1.73.0"])
  expect(problems[0]?.reason).toMatch(/published 2026-11-14, 3\.2 days ago \(minimum 7\)/)
})

test("ranges, missing versions and stale exceptions fail; non-npm sources are skipped", () => {
  const { problems } = findYoungDependencies(
    ["@ui-sdk/react", "lucide-react@^1.68.0", "lucide-react@9.9.9", "tool@github:owner/tool#0123abc"],
    published,
    now,
    { exceptions: { "gone@1.0.0": "no longer used" }, unversioned: { "lucide-react": "1.68.0" } },
  )
  expect(problems.map((problem) => problem.spec)).toEqual([
    "gone@1.0.0",
    "@ui-sdk/react",
    "lucide-react@^1.68.0",
    "lucide-react@9.9.9",
  ])
})

test("an unversioned dependency is checked at its floor, which must be 7 days old", () => {
  const check = (floor: string) =>
    findYoungDependencies(["lucide-react"], published, now, { exceptions: {}, unversioned: { "lucide-react": floor } })
  expect(check("1.68.0").problems).toEqual([])
  expect(check("1.73.0").problems[0]?.reason).toMatch(/^its floor 1\.73\.0 was published 2026-11-14/)
  expect(check("^1.68.0").problems[0]?.reason).toMatch(/isn't an exact version/)
  expect(findYoungDependencies(["lucide-react"], published, now, { exceptions: {}, unversioned: {} }).problems).toEqual(
    [{ spec: "lucide-react", reason: "not pinned to an exact version, so its age can't be checked" }],
  )
})

test("an exception allows that exact young pin, and is reported once it is old enough", () => {
  const exceptions = { "@ui-sdk/react@0.1.0-beta.5": "no older release" }
  expect(findYoungDependencies(["@ui-sdk/react@0.1.0-beta.5"], published, now, { exceptions })).toEqual({
    problems: [],
    matured: [],
    unpublished: [],
  })
  const later = Date.parse("2026-11-23T00:00:00Z")
  expect(findYoungDependencies(["@ui-sdk/react@0.1.0-beta.5"], published, later, { exceptions }).matured).toEqual([
    "@ui-sdk/react@0.1.0-beta.5",
  ])
})

test("every npm dependency in registry.json is pinned to an exact version, or listed without one with a floor", () => {
  const { problems } = findYoungDependencies(registryDependencies(registry), new Map(), now, { exceptions: {} })
  expect(problems.filter((problem) => problem.reason.startsWith("not pinned"))).toEqual([])
})

test("every exception names a dependency the registry pins", () => {
  expect(
    Object.keys(youngDependencyExceptions).filter((spec) => !registryDependencies(registry).includes(spec)),
  ).toEqual([])
})

test("the repository's own packages pass at their workspace version until published, and fail at another", () => {
  const { problems, unpublished } = findYoungDependencies(
    ["@eskais/app-sdk@0.1.0", "@eskais/other@0.2.0"],
    published,
    now,
    {
      exceptions: {},
      own: { "@eskais/app-sdk": "0.1.0", "@eskais/other": "0.3.0" },
    },
  )
  expect(unpublished).toEqual(["@eskais/app-sdk@0.1.0"])
  expect(problems).toEqual([{ spec: "@eskais/other@0.2.0", reason: "pins 0.2.0, but the workspace package is 0.3.0" }])
})

test("every own package the registry pins is at its workspace version", () => {
  const pins = registryDependencies(registry).filter((spec) => Object.hasOwn(ownPackages, parseDependency(spec).name))
  expect(pins.length).toBeGreaterThan(0)
  for (const spec of pins) expect(parseDependency(spec).version).toBe(ownPackages[parseDependency(spec).name])
})
