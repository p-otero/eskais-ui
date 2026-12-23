import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { lineHash, textHash } from "../src/cli/block-text.ts"
import { blocks012 as blocks012Texts } from "../src/cli/blocks-012.ts"
import { blocks013 } from "../src/cli/blocks-013.ts"
import { main } from "../src/cli/cli.ts"
import { passesFor } from "../src/cli/migrate.ts"
import { blockFiles } from "./block-files.ts"
import { releases013 } from "./releases.ts"

const root = resolve(import.meta.dirname, "..", "..", "..")
export const blocks012Path = resolve(import.meta.dirname, "..", "src", "cli", "blocks-012.ts")
export const blocksShippedPath = resolve(import.meta.dirname, "..", "src", "cli", "blocks-shipped.ts")
export const migrated012Path = resolve(import.meta.dirname, "..", "src", "cli", "blocks-012-migrated.ts")

/** Spec: the commits whose registry shipped App SDK 0.12's blocks: the v0.5.0 release, then main until 0.13. */
const releases = [
  "v0.5.0",
  "86f484dab7b61da55c4e7b0deee00890258f39d8",
  "7e51525143ed8a14d51bf4cc85c8009622fdbcb1",
  "6c733086425a976e7e5b813623228ef1085d9171",
]

const refspec = (release: string) => (release.startsWith("v") ? `refs/tags/${release}:refs/tags/${release}` : release)

type Shipped = { path: string; content: string }

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

export function filesOf(json: string): Shipped[] {
  const item: unknown = JSON.parse(json)
  if (!isRecord(item) || !Array.isArray(item.files)) return []
  return item.files.flatMap((file: unknown) =>
    isRecord(file) && typeof file.path === "string" && typeof file.content === "string"
      ? [{ path: file.path, content: file.content }]
      : [],
  )
}

const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 })

const listed = (release: string) =>
  git("ls-tree", "--name-only", release, "public/r/")
    .split("\n")
    .filter((path) => path.endsWith(".json"))

/** A file as a release has it. */
export const shippedAt = (release: string, path: string) => git("show", `${release}:${path}`)

/** Perf: one git for a release's files, where a `git show` each took minutes on Windows. */
export function shippedIn(release: string): Shipped[] {
  const input = listed(release)
    .map((path) => `${release}:${path}\n`)
    .join("")
  const output = execFileSync("git", ["cat-file", "--batch"], { cwd: root, input, maxBuffer: 1 << 29 })
  const files: Shipped[] = []
  for (let start = 0; start < output.length;) {
    const lineEnd = output.indexOf("\n", start)
    const size = Number(output.toString("utf8", start, lineEnd).split(" ").at(-1))
    files.push(...filesOf(output.toString("utf8", lineEnd + 1, lineEnd + 1 + size)))
    start = lineEnd + 1 + size + 1
  }
  return files
}

export const sequenceOf = (content: string) =>
  content
    .split(/\r?\n/u)
    .map(lineHash)
    .filter((hash) => hash !== undefined)
    .join("")

const sorted = (found: Map<string, Set<string>>) =>
  new Map([...found].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([name, set]) => [name, [...set].toSorted()]))

const passed = (name: string, content: string) =>
  passesFor(/\.[cm]?tsx?$/u.test(name)).reduce((text, pass) => pass(text).source, content)

/**
 * Each block file's 0.12 texts that 0.13 changed, by hash, and each 0.12 version's lines, as their hashes in order:
 * as it shipped, and as migrate's passes leave it, which is all `migrate --check` rewrites.
 */
export function blocks012(): { texts: Map<string, string[]>; versions: Map<string, string[]> } {
  const names = blockFiles()
  const items = new Set(names.values())
  const current = new Map<string, string>()
  for (const item of items)
    for (const file of filesOf(readFileSync(resolve(root, "public", "r", `${item}.json`), "utf8")))
      current.set(file.path.split("/").at(-1) ?? "", textHash(file.content))
  const texts = new Map<string, Set<string>>()
  const versions = new Map<string, Set<string>>()
  for (const release of releases) {
    for (const file of shippedIn(release)) {
      const name = file.path.split("/").at(-1) ?? ""
      if (!names.has(name)) continue
      versions.set(name, (versions.get(name) ?? new Set()).add(sequenceOf(file.content)))
      versions.get(name)?.add(sequenceOf(passed(name, file.content)))
      const hash = textHash(file.content)
      if (hash === current.get(name)) continue
      texts.set(name, (texts.get(name) ?? new Set()).add(hash))
    }
  }
  return { texts: sorted(texts), versions: sorted(versions) }
}

const fixture = resolve(import.meta.dirname, "fixtures", "migrate-0.12")
const generated = "// eskais: a generated copy"

/**
 * Each 0.12 version of a block file as a whole migrate leaves it, the rewrites tsc points at included: every release's
 * block files in a project beside the migrate fixture, so its tsconfig reaches the package and the registry. Each copy
 * ends in a line of its own, so it isn't skipped as an untouched 0.12 copy.
 */
export function migrated012(): Map<string, string[]> {
  const names = blockFiles()
  const found = new Map<string, Set<string>>()
  for (const release of releases) {
    const project = mkdtempSync(join(resolve(fixture, ".."), ".migrated-"))
    try {
      for (const file of ["tsconfig.json", "package.json"]) cpSync(join(fixture, file), join(project, file))
      mkdirSync(join(project, "components", "ui"), { recursive: true })
      const written = new Map<string, string>()
      for (const file of shippedIn(release)) {
        const name = file.path.split("/").at(-1) ?? ""
        if (!names.has(name) || written.has(name)) continue
        written.set(name, file.content)
        writeFileSync(join(project, "components", "ui", name), `${file.content}\n${generated}\n`)
      }
      void main(["migrate"], project, () => undefined)
      for (const [name, content] of written) {
        const after = readFileSync(join(project, "components", "ui", name), "utf8").replace(`\n${generated}\n`, "")
        if (after !== content) found.set(name, (found.get(name) ?? new Set()).add(sequenceOf(after)))
      }
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  }
  return sorted(found)
}

export const chunked = (text: string) => {
  const chunks: string[] = []
  for (let index = 0; index < text.length; index += 1000) chunks.push(`      "${text.slice(index, index + 1000)}",`)
  return ["    [", ...chunks, "    ],"]
}

export function blocks012Source({ texts, versions }: ReturnType<typeof blocks012>): string {
  const entries = [...texts].map(([name, hashes]) => `  "${name}": ${JSON.stringify(hashes)},`).join("\n")
  const sequences = [...versions].flatMap(([name, found]) => [`  "${name}": [`, ...found.flatMap(chunked), "  ],"])
  return [
    "// Spec: written by `node test/blocks-012.ts --write` from the registry of App SDK 0.12 (v0.5.0 to 0.13).",
    "/** Each block file's 0.12 texts that 0.13 changed, as `textHash` gives them. */",
    "export const blocks012: Readonly<Record<string, readonly string[]>> = {",
    entries,
    "}",
    "",
    "/** Each version of a 0.12 block file: its non-empty lines in order, as `lineHash` gives them, in chunks. */",
    "export const versions012: Readonly<Record<string, readonly (readonly string[])[]>> = {",
    ...sequences,
    "}",
    "",
  ].join("\n")
}

export function migrated012Source(migrated: ReturnType<typeof migrated012>): string {
  const sequences = [...migrated].flatMap(([name, found]) => [`  "${name}": [`, ...found.flatMap(chunked), "  ],"])
  return [
    "// Spec: written by `node test/blocks-012.ts --write-migrated` (a whole migrate of each 0.12 release, a few minutes).",
    "/** Each 0.12 version of a block file as migrate leaves it, tsc's rewrites included: its non-empty lines' hashes. */",
    "export const migrated012: Readonly<Record<string, readonly (readonly string[])[]>> = {",
    ...sequences,
    "}",
    "",
  ].join("\n")
}

/** The lines of each block file 0.13 or a release since changed, as this registry ships it, to tell a copy added again from a 0.12 one. */
export function blocksShipped(
  changedNames: Iterable<string> = [...Object.keys(blocks012Texts), ...Object.keys(blocks013)],
): Map<string, string> {
  const changed = new Set(changedNames)
  const shipped = new Map<string, string>()
  for (const item of new Set(blockFiles().values()))
    for (const file of filesOf(readFileSync(resolve(root, "public", "r", `${item}.json`), "utf8"))) {
      const name = file.path.split("/").at(-1) ?? ""
      if (changed.has(name)) shipped.set(name, sequenceOf(file.content))
    }
  return new Map([...shipped].toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

export function blocksShippedSource(shipped: ReturnType<typeof blocksShipped>): string {
  const entries = [...shipped].flatMap(([name, sequence]) => [
    `  "${name}": [`,
    ...chunked(sequence).slice(1, -1),
    "  ],",
  ])
  return [
    "// Spec: written by `node test/blocks-012.ts --write` from public/r: the release's own copy of each block file 0.13",
    "// changed, so migrate tells a copy added again from a 0.12 one.",
    "/** Each block file 0.13 changed, as this release ships it: its non-empty lines in order, as `lineHash` gives them. */",
    "export const blocksShipped: Readonly<Record<string, readonly string[]>> = {",
    ...entries,
    "}",
    "",
  ].join("\n")
}

// Spec: CI's checkout has one commit, so its unit job fetches these with what this prints.
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--refspecs")) {
  process.stdout.write(`${[...releases, ...releases013()].map(refspec).join("\n")}\n`)
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--write")) {
  const found = blocks012()
  writeFileSync(blocks012Path, blocks012Source(found))
  writeFileSync(
    blocksShippedPath,
    blocksShippedSource(blocksShipped([...found.texts.keys(), ...Object.keys(blocks013)])),
  )
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--write-migrated")) {
  writeFileSync(migrated012Path, migrated012Source(migrated012()))
}
