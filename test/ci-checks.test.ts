import { existsSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { checks } from "../tooling/ci/checks.mjs"
import { allShards, shard } from "../tooling/ci/shards.mjs"

const root = resolve(import.meta.dirname, "..")
const allChecks = (suite: "showcase" | "compiler") =>
  checks.filter((check) => check.suites.includes(suite)).map((check) => check.id)

describe("browser checks", () => {
  it("names scripts that exist, once each", () => {
    for (const check of checks) expect(existsSync(resolve(root, check.script)), check.script).toBe(true)
    expect(new Set(checks.map((check) => check.id)).size).toBe(checks.length)
  })

  it("puts every check of each suite in exactly one shard", () => {
    for (const suite of ["showcase", "compiler"] as const) {
      const sharded = allShards()
        .filter((entry) => entry.suite === suite)
        .flatMap((entry) => entry.checks.split(","))
      expect(sharded.toSorted()).toEqual(allChecks(suite).toSorted())
    }
  })

  it("packs shards of similar length", () => {
    const shards = shard(
      [6, 4, 3, 3, 2, 1, 1].map((minutes, index) => ({ id: String(index), minutes })),
      "showcase",
      6,
    )
    expect(shards.map((entry) => entry.minutes)).toEqual([6, 5, 5, 4])
  })
})
