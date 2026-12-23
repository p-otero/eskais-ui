import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { blocks013 as writtenVersions, blockTexts } from "../../src/cli/blocks-013.ts"
import { textHash } from "../../src/cli/block-text.ts"
import { main } from "../../src/cli/cli.ts"
import { filesOf, shippedAt } from "../blocks-012.ts"
import { blocks013, currentBlocks } from "../blocks-013.ts"
import { releases013, releasesIn } from "../releases.ts"

const projects: string[] = []
afterAll(() => {
  for (const project of projects) rmSync(project, { recursive: true, force: true })
})

function shipped(item: string, file: string): string {
  const found = filesOf(shippedAt("v0.5.2", `public/r/${item}.json`)).find(({ path }) => basename(path) === file)
  if (found === undefined) throw new Error(`v0.5.2's ${item} has no ${file}`)
  return found.content
}

function migrated(files: Readonly<Record<string, string>>) {
  const project = mkdtempSync(join(tmpdir(), "app-sdk-older-"))
  projects.push(project)
  const folder = join(project, "components", "ui")
  mkdirSync(folder, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
  const lines: string[] = []
  const code = main(["migrate"], project, (line) => {
    lines.push(line)
  })
  for (const [name, text] of Object.entries(files)) expect(readFileSync(join(folder, name), "utf8")).toBe(text)
  return { code, lines: lines.filter((line) => !line.startsWith("TypeScript isn't installed")) }
}

const nothingLeft = "0 files rewritten, 0 places to finish by hand."
const mine = "// my own line"
const withMine = (source: string, after: number) => source.split("\n").toSpliced(after, 0, mine).join("\n")

describe("app-sdk migrate on blocks of an earlier 0.13 release", () => {
  const page = shipped("resource-page", "resource-page.tsx")
  const filters = shipped("resource-table", "resource-filters.tsx")

  test("names the ones this release changed by item, writes none of them and leaves nothing to finish", async () => {
    const { code, lines } = migrated({ "resource-page.tsx": page, "resource-filters.tsx": filters })
    expect(lines).toEqual([
      nothingLeft,
      "2 block files are App SDK 0.13.0's and this release has newer ones. What you have still works; to update, commit and run `npx shadcn@4.23.0 add @eskais/resource-page @eskais/resource-table --overwrite`.",
    ])
    expect(await code).toBe(0)
  })

  test("knows a copy without the comment it opened with and with another formatting", () => {
    const formatted = page
      .replace(/^(?:\/\/[^\n]*\n)+/u, "")
      .replaceAll('"', "'")
      .replaceAll("\n", ";\n")
    expect(migrated({ "resource-page.tsx": formatted }).lines).toHaveLength(2)
  })

  test("says which lines of one are the person's, and which other edited blocks adding it can overwrite", () => {
    const { lines } = migrated({
      "resource-page.tsx": withMine(page, 40),
      "field-text.tsx": withMine(shipped("fields", "field-text.tsx"), 5),
      "field-tags.tsx": shipped("fields", "field-tags.tsx"),
    })
    expect(lines.slice(1)).toEqual([
      "1 block file is App SDK 0.13.0's and this release has a newer one. What you have still works; to update, commit and run `npx shadcn@4.23.0 add @eskais/resource-page --overwrite`.",
      "That can overwrite these files, which you edited: make your edits again on them.",
      "  components/ui/resource-page.tsx your line 41",
      "  components/ui/field-text.tsx",
    ])
  })

  test("says nothing of this release's own blocks, edited or not", () => {
    const current = currentBlocks()
    const now = (name: string) => current.get(name) ?? ""
    expect(
      migrated({
        "resource-page.tsx": withMine(now("resource-page.tsx"), 40),
        "resource-filters.tsx": now("resource-filters.tsx"),
      }).lines,
    ).toEqual([nothingLeft])
  })
})

const update = "run `node test/blocks-013.ts --write` in packages/app-sdk"

test(`migrate knows the blocks of every release out with App SDK 0.13: ${update}`, () => {
  const written = Object.entries(writtenVersions).map(([name, versions]) => [
    name,
    versions.map((version) => ({ ...version, lines: version.lines.join("") })),
  ])
  expect(Object.fromEntries(written), update).toEqual(Object.fromEntries(blocks013()))
  const texts = [...currentBlocks()].map(([name, content]) => [name, textHash(content)])
  expect(blockTexts, update).toEqual(Object.fromEntries(texts))
}, 120_000)

test("the releases out are the changelog's from 0.5.1, without the one being released", () => {
  const versions = "## 0.5.3 (2026-12-28)\n\n## 0.5.2 (2026-12-23)\n\n## 0.5.1 (2026-12-23)\n\n## 0.5.0 (2026-12-14)\n"
  expect(releasesIn(versions)).toEqual(["v0.5.1", "v0.5.2"])
  expect(releasesIn(`## Unreleased\n\n${versions}`)).toEqual(["v0.5.1", "v0.5.2", "v0.5.3"])
  expect(releasesIn("## Unreleased\n\n## 0.10.0\n\n## 0.5.0\n")).toEqual(["v0.10.0"])
  expect(releases013()).toEqual(expect.arrayContaining(["v0.5.1", "v0.5.2"]))
})
