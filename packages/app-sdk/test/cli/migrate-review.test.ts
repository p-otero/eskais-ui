import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { main } from "../../src/cli/cli.ts"
import { projectTsc, typeErrors } from "../../src/cli/migrate-types.ts"

const fixture = resolve(import.meta.dirname, "..", "fixtures", "migrate-0.12", "review")
const copies: string[] = []
afterAll(() => {
  for (const copy of copies) rmSync(copy, { recursive: true, force: true })
})

// Spec: the copy sits as deep as the fixture, so its tsconfig's relative `paths` reach the package and the registry.
function copyOfFixture() {
  const copy = mkdtempSync(join(resolve(fixture, "..", ".."), ".migrate-"))
  copies.push(copy)
  const project = join(copy, "review")
  cpSync(fixture, project, { recursive: true })
  return project
}

const place = /^([\w./-]+):(\d+) (.+)$/u

describe("app-sdk migrate on a 0.12 app the reviewer wrote", () => {
  test("lists every line tsc fails on in the migrated copy with a note, and no line it doesn't", () => {
    const project = copyOfFixture()
    const page = readFileSync(join(project, "c-datalayer", "orders-page.tsx"), "utf8")
    const lines: string[] = []
    expect(main(["migrate"], project, (line) => lines.push(line))).toBe(1)
    expect(lines.at(-1)).toBe("3 files rewritten, 14 places to finish by hand.")
    expect(readFileSync(join(project, "c-datalayer", "orders-page.tsx"), "utf8")).toBe(
      page.replaceAll("onDone:", "onSuccess:"),
    )

    const places = lines.flatMap((line) => {
      const [, file = "", at = "", message = ""] = place.exec(line) ?? []
      return file === "" ? [] : [{ at: `${file}:${at}`, message }]
    })
    expect(places.filter(({ message }) => message.startsWith("still doesn't build"))).toEqual([])
    const tsc = projectTsc(project)
    expect(tsc).toBeDefined()
    // Spec: the app's own files: the package it imports by `paths` is checked by its own tests.
    const errors = typeErrors(tsc ?? "", project)
      .map((error) => ({ file: relative(project, error.file).replaceAll("\\", "/"), line: error.line }))
      .filter(({ file }) => !file.startsWith("../"))
      .map(({ file, line }) => `${file}:${String(line)}`)
    expect(new Set(errors)).toEqual(new Set(places.map(({ at }) => at)))

    const noted = (at: string) =>
      places
        .filter((entry) => entry.at === at)
        .map(({ message }) => message)
        .join("\n")
    for (const folder of ["b-stage1", "c-datalayer"]) {
      const actions = readFileSync(join(project, folder, "actions.ts"), "utf8").split("\n")
      const lineOf = (text: string) =>
        `${folder}/actions.ts:${String(actions.findIndex((line) => line.includes(text)) + 1)}`
      expect(noted(lineOf("defineAction<Order, undefined, Order>"))).toContain(
        "`defineAction<Order>()<undefined, Order>({ … })`",
      )
      expect(noted(lineOf("defineAction<undefined, undefined, Blob>"))).toContain(
        "`defineAction<undefined, Blob>({ … })`",
      )
      expect(noted(lineOf("can: (order)"))).toContain("`({ row, has, user })`")
      expect(noted(lineOf("run: (target)"))).toContain("get the row first")
      expect(noted(lineOf("permissions: (user: Me)"))).toContain("`as const` object")
    }
    expect(noted("b-stage1/orders-page.tsx:83")).toContain("`AppActor<Me>`")
  }, 120_000)
})
