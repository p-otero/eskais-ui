import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { textHash } from "../src/cli/block-text.ts"
import { blockFiles } from "./block-files.ts"
import { chunked, filesOf, isRecord, sequenceOf, shippedAt, shippedIn } from "./blocks-012.ts"
import { releases013 } from "./releases.ts"

const root = resolve(import.meta.dirname, "..", "..", "..")
export const blocks013Path = resolve(import.meta.dirname, "..", "src", "cli", "blocks-013.ts")

type Version = { sdk: string; text: string; lines: string }

function sdkIn(release: string): string {
  const manifest: unknown = JSON.parse(shippedAt(release, "packages/app-sdk/package.json"))
  if (!isRecord(manifest) || typeof manifest.version !== "string") throw new Error(`${release}: no App SDK version`)
  return manifest.version
}

/** Each block file as this registry ships it. */
export function currentBlocks(): Map<string, string> {
  const names = blockFiles()
  const current = new Map<string, string>()
  for (const item of new Set(names.values()))
    for (const file of filesOf(readFileSync(resolve(root, "public", "r", `${item}.json`), "utf8"))) {
      const name = file.path.split("/").at(-1) ?? ""
      if (names.has(name)) current.set(name, file.content)
    }
  return new Map([...current].toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

/** The versions of each block file that a release with App SDK 0.13 shipped and this registry has changed since. */
export function blocks013(): Map<string, Version[]> {
  const current = currentBlocks()
  const found = new Map<string, Version[]>()
  for (const release of releases013()) {
    const sdk = sdkIn(release)
    for (const file of shippedIn(release)) {
      const name = file.path.split("/").at(-1) ?? ""
      const now = current.get(name)
      const text = textHash(file.content)
      if (now === undefined || text === textHash(now)) continue
      const versions = found.get(name) ?? []
      if (versions.some((version) => version.text === text)) continue
      found.set(name, [...versions, { sdk, text, lines: sequenceOf(file.content) }])
    }
  }
  return new Map([...found].toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

export function blocks013Source(versions: ReadonlyMap<string, readonly Version[]>): string {
  const entries = [...versions].flatMap(([name, found]) => [
    `  "${name}": [`,
    ...found.map(({ sdk, text, lines }) =>
      `{ sdk: "${sdk}", text: "${text}", lines: ${chunked(lines).join("\n").trim()} },`.replace(/,\s*\},$/u, " },"),
    ),
    "  ],",
  ])
  const texts = [...currentBlocks()].map(([name, content]) => `  "${name}": "${textHash(content)}",`)
  return [
    "// Spec: written by `node test/blocks-013.ts --write` from the releases in CHANGELOG.md with App SDK 0.13.",
    "export type BlockVersion = { sdk: string; text: string; lines: readonly string[] }",
    "",
    "/** The versions of each block file that a 0.13 release shipped and this one changed: App SDK's version, `textHash`, `lineHash`es. */",
    "export const blocks013: Readonly<Record<string, readonly BlockVersion[]>> = {",
    ...entries,
    "}",
    "",
    "/** Each block file as this release ships it, as `textHash` gives it. */",
    "export const blockTexts: Readonly<Record<string, string>> = {",
    ...texts,
    "}",
    "",
  ].join("\n")
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--write"))
  writeFileSync(blocks013Path, blocks013Source(blocks013()))
