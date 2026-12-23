import { readFileSync } from "node:fs"
import { describe, expect, test } from "vitest"

import manifest from "../package.json" with { type: "json" }

const sourceOf = (target: string) => {
  const path = new URL(target.replace("./dist/", "../src/").replace(/\.js$/, ".ts"), import.meta.url)
  try {
    return readFileSync(path, "utf8")
  } catch {
    return readFileSync(new URL(path.href.replace(/\.ts$/, ".tsx")), "utf8")
  }
}

const namesOf = (source: string) => [
  ...[...source.matchAll(/export (?:type )?\{([^}]*)\}/gu)].flatMap((match) =>
    (match[1] ?? "")
      .split(",")
      .map(
        (part) =>
          part
            .trim()
            .replace(/^type /u, "")
            .split(" as ")
            .at(-1)
            ?.trim() ?? "",
      )
      .filter((name) => name !== ""),
  ),
  ...[...source.matchAll(/export (?:declare )?(?:async )?(?:function|const|class|type|enum) (\w+)/gu)].map(
    (match) => match[1] ?? "",
  ),
]

describe("each public name has one entry", () => {
  test("no two entries export the same name", () => {
    const entriesOf = new Map<string, string[]>()
    for (const [entry, target] of Object.entries(manifest.exports)) {
      if (typeof target === "string") continue
      for (const name of new Set(namesOf(sourceOf(target.default))))
        entriesOf.set(name, [...(entriesOf.get(name) ?? []), entry])
    }
    const twice = [...entriesOf]
      .filter(([, entries]) => entries.length > 1)
      .filter(([, entries]) => entries.join(" ") !== "./next ./next/server")
    expect(twice).toEqual([])
  })
})
